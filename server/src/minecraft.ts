import crypto from "node:crypto";
import { config } from "./config.js";
import { exec, readFile, writeFile } from "./ssh.js";
import type { Flavor, VersionInfo } from "./versions.js";
import { resolveVersion } from "./versions.js";
import { sendRconCommand } from "./rcon.js";

const MC = config.mcDir;
const sh = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export type MinecraftState = "active" | "activating" | "inactive" | "failed" | "unknown";

export interface MinecraftStatus {
  state: MinecraftState;
  pid: number | null;
  version: string | null;
  flavor: Flavor | "unknown" | null;
  playersOnline: number | null;
  playersMax: number | null;
}

export async function getMinecraftStatus(): Promise<MinecraftStatus> {
  const sepMark = "===MCM_FIELD===";
  const res = await exec(
    [
      `systemctl is-active minecraft.service`,
      `echo ${sepMark}`,
      `systemctl show minecraft.service -p MainPID --value`,
      `echo ${sepMark}`,
      `cat ${MC}/version_history.json 2>/dev/null`,
      `echo ${sepMark}`,
      `tail -n 300 ${MC}/logs/latest.log 2>/dev/null`,
    ].join("; "),
  );
  const parts = res.stdout.split(sepMark).map((p) => p.trim());
  const stateLine = parts[0] ?? "";
  const pidLine = parts[1] ?? "";
  const versionJson = parts[2] ?? "";
  const tail = parts[3] ?? "";

  let version: string | null = null;
  let flavor: MinecraftStatus["flavor"] = "unknown";
  if (versionJson) {
    try {
      const v = JSON.parse(versionJson) as { currentVersion?: string };
      if (v.currentVersion) {
        version = v.currentVersion;
        // Paper writes e.g. "1.21.4-231-09e9afd (MC: 1.21.4)"; Vanilla writes "1.21.4"
        flavor =
          /\d+-[0-9a-f]{6,}/.test(v.currentVersion) ||
          /\(MC:/.test(v.currentVersion)
            ? "paper"
            : "vanilla";
      }
    } catch {
      /* ignore */
    }
  }
  if (!version || flavor === "unknown") {
    const paperLog = /This server is running Paper version/i.test(tail);
    if (paperLog) flavor = "paper";
  }

  let playersOnline: number | null = null;
  let playersMax: number | null = null;
  const playerMatches = [...tail.matchAll(/There are (\d+) of a max of (\d+)/g)];
  if (playerMatches.length) {
    const last = playerMatches[playerMatches.length - 1];
    playersOnline = Number(last[1]);
    playersMax = Number(last[2]);
  } else if (/Done \(.*\)! For help, type "help"/.test(tail)) {
    playersOnline = 0;
  }

  const knownStates = ["active", "activating", "inactive", "failed"] as const;
  type KnownState = (typeof knownStates)[number];
  const state: MinecraftState = (knownStates as readonly string[]).includes(stateLine)
    ? (stateLine as KnownState)
    : "unknown";

  return {
    state,
    pid: pidLine && pidLine !== "0" ? Number(pidLine) : null,
    version,
    flavor,
    playersOnline,
    playersMax,
  };
}

export async function startMinecraft() {
  await exec(`sudo systemctl start minecraft.service`);
}

export async function stopMinecraft() {
  await exec(`sudo systemctl stop minecraft.service`);
}

export async function restartMinecraft() {
  await exec(`sudo systemctl restart minecraft.service`);
}

export interface TailResult {
  content: string;
}

export async function tailLogs(lines = 500): Promise<TailResult> {
  const res = await exec(`tail -n ${Math.max(1, Math.min(5000, lines))} ${MC}/logs/latest.log 2>/dev/null || echo "(no log file)"`);
  return { content: res.stdout };
}

export async function readProperties(): Promise<Record<string, string>> {
  const raw = await readFile(`${MC}/server.properties`);
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx < 0) continue;
    const key = line.slice(0, idx);
    const val = line.slice(idx + 1);
    out[key] = val;
  }
  return out;
}

export async function writeProperties(props: Record<string, string>): Promise<void> {
  const current = await readFile(`${MC}/server.properties`);
  const lines = current.split(/\r?\n/);
  const seen = new Set<string>();
  const out = lines.map((line) => {
    if (!line || line.startsWith("#")) return line;
    const idx = line.indexOf("=");
    if (idx < 0) return line;
    const key = line.slice(0, idx);
    if (key in props) {
      seen.add(key);
      return `${key}=${props[key]}`;
    }
    return line;
  });
  for (const [k, v] of Object.entries(props)) {
    if (!seen.has(k)) out.push(`${k}=${v}`);
  }
  await writeFile(`${MC}/server.properties`, out.join("\n"));
}

export interface OpEntry {
  uuid: string;
  name: string;
  level: number;
  bypassesPlayerLimit: boolean;
}

export async function readOps(): Promise<OpEntry[]> {
  try {
    const raw = await readFile(`${MC}/ops.json`);
    const parsed = raw.trim() ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as OpEntry[]) : [];
  } catch {
    return [];
  }
}

export async function writeOps(ops: OpEntry[]): Promise<void> {
  await writeFile(`${MC}/ops.json`, JSON.stringify(ops, null, 2));
}

export async function resolveMojangProfile(
  username: string,
): Promise<{ uuid: string; name: string }> {
  const res = await fetch(
    `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(username)}`,
  );
  if (res.status === 204 || res.status === 404) {
    throw new Error(`Minecraft user not found: ${username}`);
  }
  if (!res.ok) throw new Error(`Mojang API error: ${res.status}`);
  const data = (await res.json()) as { id: string; name: string };
  const uuid = `${data.id.slice(0, 8)}-${data.id.slice(8, 12)}-${data.id.slice(
    12,
    16,
  )}-${data.id.slice(16, 20)}-${data.id.slice(20)}`;
  return { uuid, name: data.name };
}

export async function deleteWorld(): Promise<{ wasRunning: boolean }> {
  const statusBefore = await getMinecraftStatus();
  const wasRunning = statusBefore.state === "active" || statusBefore.state === "activating";
  if (wasRunning) {
    await stopMinecraft();
    for (let i = 0; i < 30; i++) {
      const s = await getMinecraftStatus();
      if (s.state === "inactive" || s.state === "failed") break;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  await exec(
    `cd ${sh(MC)} && rm -rf world world_nether world_the_end && echo deleted`,
  );
  if (wasRunning) await startMinecraft();
  return { wasRunning };
}

export interface InstallResult {
  installed: VersionInfo;
  backupPath: string | null;
}

export interface WorldInfo {
  levelName: string;
  sizeBytes: number;
  modified: string | null;
  exists: boolean;
}

export interface WorldBackup {
  file: string;
  displayName: string;
  sizeBytes: number;
  created: string;
}

export interface WorldsOverview {
  active: WorldInfo;
  backups: WorldBackup[];
}

function sanitizeBackupName(input: string): string {
  const cleaned = input.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-");
  return cleaned.slice(0, 40);
}

function isSafeBackupFile(file: string): boolean {
  return /^[a-zA-Z0-9._-]+\.tar\.gz$/.test(file);
}

export async function getWorldsOverview(): Promise<WorldsOverview> {
  const props = await readProperties().catch(() => ({ "level-name": "world" }));
  const levelName = props["level-name"] || "world";
  const result = await exec(
    [
      `test -d ${sh(MC + "/" + levelName)} && stat -c '%s|%Y' ${sh(MC + "/" + levelName)} || echo 'missing'`,
      `echo ===SEP===`,
      `test -d ${sh(MC + "/" + levelName)} && du -sb ${sh(MC + "/" + levelName)} ${sh(MC)}/${levelName}_nether ${sh(MC)}/${levelName}_the_end 2>/dev/null | awk '{s+=$1} END {print s}' || echo 0`,
      `echo ===SEP===`,
      `for f in ${sh(MC + "/backups")}/*.tar.gz; do [ -e "$f" ] && stat -c '%n|%s|%Y' "$f"; done`,
    ].join("; "),
  );
  const parts = result.stdout.split("===SEP===").map((s) => s.trim());
  const existsLine = parts[0] ?? "";
  const totalSize = Number((parts[1] ?? "0").trim()) || 0;
  const backupLines = (parts[2] ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  let modified: string | null = null;
  const exists = existsLine !== "missing" && existsLine.length > 0;
  if (exists) {
    const [, mtime] = existsLine.split("|");
    if (mtime) modified = new Date(Number(mtime) * 1000).toISOString();
  }

  const backups: WorldBackup[] = backupLines.map((line) => {
    const [path, size, mtime] = line.split("|");
    const base = (path ?? "").split("/").pop() ?? "";
    const displayName =
      base
        .replace(/^world-/, "")
        .replace(/\.tar\.gz$/, "")
        .replace(/_/g, " ") || base;
    return {
      file: base,
      displayName,
      sizeBytes: Number(size) || 0,
      created: new Date(Number(mtime) * 1000).toISOString(),
    };
  });
  backups.sort((a, b) => (a.created < b.created ? 1 : -1));

  return {
    active: { levelName, sizeBytes: totalSize, modified, exists },
    backups,
  };
}

export async function snapshotWorld(name?: string): Promise<{ file: string }> {
  const props = await readProperties();
  const levelName = props["level-name"] || "world";
  const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
  const slug = name ? sanitizeBackupName(name) : "";
  const file = `world-${slug ? slug + "-" : ""}${stamp}.tar.gz`;
  const nether = `${levelName}_nether`;
  const end = `${levelName}_the_end`;
  const result = await exec(
    `cd ${sh(MC)} && tar -czf ${sh(MC + "/backups/" + file)} ${sh(levelName)} ${sh(nether)} ${sh(end)} 2>/dev/null && echo ok`,
  );
  if (!/ok/.test(result.stdout)) {
    throw new Error(`Snapshot failed: ${result.stderr || result.stdout}`);
  }
  return { file };
}

export async function restoreWorld(
  file: string,
): Promise<{ restoredFrom: string; safetyBackup: string | null; restarted: boolean }> {
  if (!isSafeBackupFile(file)) {
    throw new Error(`Invalid backup filename: ${file}`);
  }
  const check = await exec(`test -f ${sh(MC + "/backups/" + file)} && echo ok`);
  if (!/ok/.test(check.stdout)) {
    throw new Error(`Backup not found: ${file}`);
  }
  const props = await readProperties();
  const levelName = props["level-name"] || "world";

  const statusBefore = await getMinecraftStatus();
  const wasRunning =
    statusBefore.state === "active" || statusBefore.state === "activating";

  if (wasRunning) {
    await stopMinecraft();
    await waitForMcState("inactive", 60000);
  }

  // Safety snapshot of current world before overwriting
  let safetyBackup: string | null = null;
  try {
    const safety = await snapshotWorld("pre-restore");
    safetyBackup = safety.file;
  } catch {
    safetyBackup = null;
  }

  // Wipe current world dirs and extract backup
  const nether = `${levelName}_nether`;
  const end = `${levelName}_the_end`;
  await exec(
    `cd ${sh(MC)} && rm -rf ${sh(levelName)} ${sh(nether)} ${sh(end)} && tar -xzf ${sh(MC + "/backups/" + file)} -C ${sh(MC)} && echo ok`,
  );

  if (wasRunning) await startMinecraft();
  return { restoredFrom: file, safetyBackup, restarted: wasRunning };
}

export async function deleteBackup(file: string): Promise<void> {
  if (!isSafeBackupFile(file)) {
    throw new Error(`Invalid backup filename: ${file}`);
  }
  await exec(`rm -f ${sh(MC + "/backups/" + file)}`);
}

export interface RconStatus {
  enabled: boolean;
  port: number;
  hasPassword: boolean;
  liveInProcess: boolean;
}

async function waitForMcState(
  target: "active" | "inactive",
  timeoutMs = 60000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const s = await getMinecraftStatus();
    if (s.state === target) return;
    if (target === "inactive" && s.state === "failed") return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Timed out waiting for Minecraft to become ${target}`);
}

export async function getRconStatus(): Promise<RconStatus> {
  const props = await readProperties();
  const enabled = props["enable-rcon"] === "true";
  const portStr = props["rcon.port"] ?? "25575";
  const port = Number(portStr) || 25575;
  const hasPassword = Boolean(props["rcon.password"]);
  // Is RCON actually bound inside the running process?
  const check = await exec(
    `ss -tlnH 'sport = :${port}' 2>/dev/null | head -1 || true`,
  );
  const liveInProcess = /LISTEN/.test(check.stdout);
  return { enabled, port, hasPassword, liveInProcess };
}

export interface EnableRconResult {
  password: string;
  port: number;
  restarted: boolean;
}

export async function enableRcon(): Promise<EnableRconResult> {
  const props = await readProperties();
  const port = Number(props["rcon.port"]) || 25575;
  let password = props["rcon.password"] ?? "";
  if (!password) {
    password = crypto.randomBytes(18).toString("base64url");
  }
  const changes: Record<string, string> = {};
  if (props["enable-rcon"] !== "true") changes["enable-rcon"] = "true";
  if (props["rcon.port"] !== String(port)) changes["rcon.port"] = String(port);
  if (props["rcon.password"] !== password) changes["rcon.password"] = password;
  if (props["broadcast-rcon-to-ops"] !== "true")
    changes["broadcast-rcon-to-ops"] = "true";
  await writeProperties(changes);

  // Restart Minecraft so rcon actually binds
  const before = await getMinecraftStatus();
  const wasRunning =
    before.state === "active" || before.state === "activating";
  if (wasRunning) {
    await restartMinecraft();
  } else {
    await startMinecraft();
  }
  await waitForMcState("active", 90000);
  return { password, port, restarted: true };
}

export async function runConsole(command: string): Promise<{ response: string }> {
  const trimmed = command.trim();
  if (!trimmed) throw new Error("Empty command");
  const props = await readProperties();
  if (props["enable-rcon"] !== "true") {
    throw new Error(
      "RCON is not enabled. Click 'Enable console' to turn it on.",
    );
  }
  const password = props["rcon.password"];
  if (!password) throw new Error("RCON password is not set.");
  const port = Number(props["rcon.port"]) || 25575;
  // Minecraft expects commands WITHOUT a leading slash
  const cmd = trimmed.startsWith("/") ? trimmed.slice(1) : trimmed;
  return sendRconCommand(cmd, { port, password });
}

export async function installVersion(
  flavor: Flavor,
  version: string,
  opts: { backupWorld: boolean; keepWorld: boolean },
): Promise<InstallResult> {
  const info = await resolveVersion(flavor, version);

  const statusBefore = await getMinecraftStatus();
  const wasRunning =
    statusBefore.state === "active" || statusBefore.state === "activating";
  if (wasRunning) {
    await stopMinecraft();
    for (let i = 0; i < 60; i++) {
      const s = await getMinecraftStatus();
      if (s.state === "inactive" || s.state === "failed") break;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
  let backupPath: string | null = null;
  if (opts.backupWorld) {
    backupPath = `${MC}/backups/world-${stamp}.tar.gz`;
    const tarRes = await exec(
      `cd ${sh(MC)} && tar -czf ${sh(backupPath)} world world_nether world_the_end 2>/dev/null && echo done || echo "no-world"`,
    );
    if (/no-world/.test(tarRes.stdout)) backupPath = null;
  }

  if (!opts.keepWorld) {
    await exec(`cd ${sh(MC)} && rm -rf world world_nether world_the_end`);
  }

  const jarTmp = `${MC}/downloads/${info.flavor}-${info.version}-${info.buildOrId}.jar`;
  const dl = await exec(
    `set -e; curl -fsSL -o ${sh(jarTmp)} ${sh(info.downloadUrl)} && mv ${sh(jarTmp)} ${sh(MC + "/server.jar")} && echo ok`,
  );
  if (!/ok/.test(dl.stdout)) {
    throw new Error(`Download failed: ${dl.stderr || dl.stdout}`);
  }

  await exec(
    `printf 'eula=true\\n' > ${sh(MC + "/eula.txt")}`,
  );

  await startMinecraft();
  return { installed: info, backupPath };
}
