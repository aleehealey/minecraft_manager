export type Ec2State =
  | "pending"
  | "running"
  | "shutting-down"
  | "terminated"
  | "stopping"
  | "stopped"
  | "absent"
  | "unknown";

export interface Ec2Status {
  instanceId: string;
  state: Ec2State;
  publicDnsName: string | null;
  publicIpAddress: string | null;
  usesBackups: boolean;
}

export type MinecraftState =
  | "active"
  | "activating"
  | "inactive"
  | "failed"
  | "unknown";

export interface MinecraftStatus {
  state: MinecraftState;
  pid: number | null;
  version: string | null;
  flavor: "paper" | "vanilla" | "unknown" | null;
  playersOnline: number | null;
  playersMax: number | null;
}

export interface FullStatus {
  ec2: Ec2Status;
  minecraft: MinecraftStatus | null;
  remoteReachable: boolean;
  remoteError?: string;
}

export interface OpEntry {
  uuid: string;
  name: string;
  level: number;
  bypassesPlayerLimit: boolean;
}

export type Flavor = "paper" | "vanilla";

export interface VersionListItem {
  version: string;
  releaseType?: "release" | "snapshot" | "old_beta" | "old_alpha";
}

export interface InstallResult {
  installed: {
    flavor: Flavor;
    version: string;
    buildOrId: string;
    downloadUrl: string;
  };
  backupPath: string | null;
}

async function req<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  if (!res.ok) {
    const msg =
      (parsed && typeof parsed === "object" && "error" in parsed
        ? (parsed as { error: string }).error
        : null) ?? `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return parsed as T;
}

export const api = {
  status: () => req<FullStatus>("GET", "/api/status"),
  startEc2: () => req<{ ok: true }>("POST", "/api/ec2/start"),
  stopEc2: () => req<{ ok: true }>("POST", "/api/ec2/stop"),
  startMc: () => req<{ ok: true }>("POST", "/api/minecraft/start"),
  stopMc: () => req<{ ok: true }>("POST", "/api/minecraft/stop"),
  restartMc: () => req<{ ok: true }>("POST", "/api/minecraft/restart"),
  listVersions: (flavor: Flavor) =>
    req<{ flavor: Flavor; versions: VersionListItem[] }>(
      "GET",
      `/api/versions?flavor=${flavor}`,
    ),
  install: (
    flavor: Flavor,
    version: string,
    opts: { backupWorld: boolean; keepWorld: boolean },
  ) =>
    req<InstallResult>("POST", "/api/install", {
      flavor,
      version,
      ...opts,
    }),
  getProps: () =>
    req<{ properties: Record<string, string> }>("GET", "/api/properties"),
  putProps: (properties: Record<string, string>) =>
    req<{ properties: Record<string, string> }>("PUT", "/api/properties", {
      properties,
    }),
  getOps: () => req<{ ops: OpEntry[] }>("GET", "/api/ops"),
  putOps: (ops: OpEntry[]) =>
    req<{ ops: OpEntry[] }>("PUT", "/api/ops", { ops }),
  resolveMojang: (username: string) =>
    req<{ uuid: string; name: string }>("POST", "/api/ops/resolve", {
      username,
    }),
  deleteWorld: () =>
    req<{ wasRunning: boolean }>("DELETE", "/api/world"),
  logs: (lines = 500) =>
    req<{ content: string }>("GET", `/api/logs?lines=${lines}`),
  consoleStatus: () =>
    req<{
      enabled: boolean;
      port: number;
      hasPassword: boolean;
      liveInProcess: boolean;
    }>("GET", "/api/console/status"),
  enableConsole: () =>
    req<{ ok: true; port: number; restarted: boolean }>(
      "POST",
      "/api/console/enable",
    ),
  runConsole: (command: string) =>
    req<{ response: string }>("POST", "/api/console", { command }),
  getWorlds: () => req<WorldsOverview>("GET", "/api/worlds"),
  snapshotWorld: (name?: string) =>
    req<{ file: string }>("POST", "/api/worlds/snapshot", { name }),
  restoreWorld: (file: string) =>
    req<{ restoredFrom: string; safetyBackup: string | null; restarted: boolean }>(
      "POST",
      "/api/worlds/restore",
      { file },
    ),
  deleteBackup: (file: string) =>
    req<{ ok: true }>(
      "DELETE",
      `/api/worlds/backup?file=${encodeURIComponent(file)}`,
    ),
};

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
