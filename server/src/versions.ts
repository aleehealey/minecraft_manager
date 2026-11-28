export type Flavor = "paper" | "vanilla";

export interface VersionInfo {
  flavor: Flavor;
  version: string;
  buildOrId: string;
  downloadUrl: string;
  releaseType?: "release" | "snapshot" | "old_beta" | "old_alpha";
}

export interface VersionListItem {
  version: string;
  releaseType?: VersionInfo["releaseType"];
}

const PAPER_API = "https://fill.papermc.io/v3";
const VANILLA_MANIFEST = "https://launchermeta.mojang.com/mc/game/version_manifest.json";

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return (await res.json()) as T;
}

export async function listVersions(flavor: Flavor): Promise<VersionListItem[]> {
  if (flavor === "paper") {
    const data = await fetchJson<{ versions: Record<string, string[]> }>(
      `${PAPER_API}/projects/paper`,
    );
    // versions is { "1.21": ["1.21.11", ...], "1.20": [...], ... }. Flatten in given order.
    const all: string[] = [];
    for (const list of Object.values(data.versions)) {
      for (const v of list) all.push(v);
    }
    return all.map((v) => ({ version: v, releaseType: "release" as const }));
  }
  const data = await fetchJson<{
    versions: { id: string; type: VersionInfo["releaseType"] }[];
  }>(VANILLA_MANIFEST);
  return data.versions.map((v) => ({ version: v.id, releaseType: v.type }));
}

interface PaperBuild {
  id: number;
  channel: "STABLE" | "ALPHA" | "BETA" | string;
  downloads: Record<string, { name: string; url: string }>;
}

export async function resolveVersion(
  flavor: Flavor,
  version: string,
): Promise<VersionInfo> {
  if (flavor === "paper") {
    const builds = await fetchJson<PaperBuild[]>(
      `${PAPER_API}/projects/paper/versions/${encodeURIComponent(version)}/builds`,
    );
    const stable = builds.find((b) => b.channel === "STABLE");
    const picked = stable ?? builds[0];
    if (!picked) throw new Error(`No Paper builds found for ${version}`);
    const serverDl =
      picked.downloads["server:default"] ?? Object.values(picked.downloads)[0];
    if (!serverDl) throw new Error(`No server download for Paper build ${picked.id}`);
    return {
      flavor,
      version,
      buildOrId: String(picked.id),
      downloadUrl: serverDl.url,
      releaseType: "release",
    };
  }
  const manifest = await fetchJson<{
    versions: { id: string; type: VersionInfo["releaseType"]; url: string }[];
  }>(VANILLA_MANIFEST);
  const entry = manifest.versions.find((v) => v.id === version);
  if (!entry) throw new Error(`Vanilla version not found: ${version}`);
  const meta = await fetchJson<{ downloads?: { server?: { url: string } } }>(entry.url);
  const serverUrl = meta.downloads?.server?.url;
  if (!serverUrl) throw new Error(`No server jar available for vanilla ${version}`);
  return {
    flavor,
    version,
    buildOrId: version,
    downloadUrl: serverUrl,
    releaseType: entry.type,
  };
}
