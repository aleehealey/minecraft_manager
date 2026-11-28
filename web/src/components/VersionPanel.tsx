import { useEffect, useMemo, useState } from "react";
import { api, type Flavor, type FullStatus, type VersionListItem } from "../api";
import type { ToastKind } from "./Toast";

interface Props {
  status: FullStatus | null;
  minecraftActive: boolean;
  notify: (kind: ToastKind, msg: string) => void;
  onDone: () => void;
}

export function VersionPanel({ status, notify, onDone }: Props) {
  const [flavor, setFlavor] = useState<Flavor>("paper");
  const [versions, setVersions] = useState<VersionListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [selected, setSelected] = useState<string>("");
  const [backupWorld, setBackupWorld] = useState(true);
  const [keepWorld, setKeepWorld] = useState(true);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    setLoading(true);
    api
      .listVersions(flavor)
      .then((r) => {
        setVersions(r.versions);
        setSelected(r.versions[0]?.version ?? "");
      })
      .catch((e) =>
        notify("err", e instanceof Error ? e.message : String(e)),
      )
      .finally(() => setLoading(false));
  }, [flavor, notify]);

  const filtered = useMemo(
    () =>
      versions.filter((v) =>
        showSnapshots ? true : v.releaseType === "release" || v.releaseType === undefined,
      ),
    [versions, showSnapshots],
  );

  const install = async () => {
    if (!selected) return;
    const confirmMsg =
      `Install ${flavor} ${selected}?\n\n` +
      `• Minecraft will stop, swap jar, and restart.\n` +
      `• World will be ${keepWorld ? "kept" : "DELETED"}` +
      `${keepWorld && backupWorld ? " (backup first)" : ""}.`;
    if (!window.confirm(confirmMsg)) return;
    setInstalling(true);
    try {
      const r = await api.install(flavor, selected, { backupWorld, keepWorld });
      notify(
        "ok",
        `Installed ${r.installed.flavor} ${r.installed.version} (build ${r.installed.buildOrId})`,
      );
      onDone();
    } catch (e) {
      notify("err", e instanceof Error ? e.message : String(e));
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div className="panel">
      <h2>Install Version</h2>
      <div className="row">
        <div style={{ flex: 1 }}>
          <label>Flavor</label>
          <select
            value={flavor}
            onChange={(e) => setFlavor(e.target.value as Flavor)}
          >
            <option value="paper">Paper (Spigot-compatible, fast)</option>
            <option value="vanilla">Vanilla</option>
          </select>
        </div>
        <div style={{ flex: 2 }}>
          <label>
            Version{" "}
            {loading && <span className="muted small">loading…</span>}
          </label>
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            disabled={loading || !filtered.length}
          >
            {filtered.map((v) => (
              <option key={v.version} value={v.version}>
                {v.version}
                {v.releaseType && v.releaseType !== "release"
                  ? ` (${v.releaseType})`
                  : ""}
              </option>
            ))}
          </select>
        </div>
      </div>

      {flavor === "vanilla" && (
        <div className="row">
          <label className="small muted">
            <input
              type="checkbox"
              checked={showSnapshots}
              onChange={(e) => setShowSnapshots(e.target.checked)}
              style={{ width: "auto", marginRight: 6 }}
            />
            Show snapshots &amp; old versions
          </label>
        </div>
      )}

      <div className="row">
        <label className="small muted">
          <input
            type="checkbox"
            checked={keepWorld}
            onChange={(e) => setKeepWorld(e.target.checked)}
            style={{ width: "auto", marginRight: 6 }}
          />
          Keep existing world
        </label>
        <label
          className="small muted"
          style={{ opacity: keepWorld ? 1 : 0.5 }}
        >
          <input
            type="checkbox"
            checked={backupWorld}
            disabled={!keepWorld}
            onChange={(e) => setBackupWorld(e.target.checked)}
            style={{ width: "auto", marginRight: 6 }}
          />
          Back up world before swap
        </label>
      </div>

      <div className="row">
        <button
          className="primary"
          disabled={installing || !selected}
          onClick={install}
        >
          {installing ? "Installing…" : "Install & restart"}
        </button>
        <span className="muted small">
          Current:{" "}
          {status?.minecraft?.version ?? "—"}
        </span>
      </div>
    </div>
  );
}
