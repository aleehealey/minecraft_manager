import { useCallback, useEffect, useState } from "react";
import { api, type WorldsOverview } from "../api";
import type { ToastKind } from "./Toast";

interface Props {
  notify: (kind: ToastKind, msg: string) => void;
  onDone: () => void;
}

function fmtBytes(n: number): string {
  if (!n) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let x = n;
  while (x >= 1024 && i < u.length - 1) {
    x /= 1024;
    i++;
  }
  return `${x.toFixed(x >= 10 ? 0 : 1)} ${u[i]}`;
}

function fmtWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString();
}

export function WorldsPanel({ notify, onDone }: Props) {
  const [data, setData] = useState<WorldsOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [snapshotName, setSnapshotName] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await api.getWorlds();
      setData(d);
    } catch (e) {
      notify("err", e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const snapshot = async () => {
    setBusyAction("snapshot");
    try {
      const r = await api.snapshotWorld(snapshotName.trim() || undefined);
      notify("ok", `Snapshotted to ${r.file}`);
      setSnapshotName("");
      load();
    } catch (e) {
      notify("err", e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const restore = async (file: string, label: string) => {
    if (
      !window.confirm(
        `Restore "${label}"?\n\n` +
          `• Minecraft will stop\n` +
          `• Current world will be snapshotted as "pre-restore"\n` +
          `• Backup will be extracted over the current world\n` +
          `• Minecraft will restart`,
      )
    )
      return;
    setBusyAction(`restore:${file}`);
    try {
      const r = await api.restoreWorld(file);
      notify(
        "ok",
        `Restored ${r.restoredFrom}${
          r.safetyBackup ? ` (previous world saved as ${r.safetyBackup})` : ""
        }.`,
      );
      load();
      onDone();
    } catch (e) {
      notify("err", e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  const del = async (file: string, label: string) => {
    if (!window.confirm(`Delete backup "${label}"? This cannot be undone.`))
      return;
    setBusyAction(`delete:${file}`);
    try {
      await api.deleteBackup(file);
      notify("ok", "Backup deleted.");
      load();
    } catch (e) {
      notify("err", e instanceof Error ? e.message : String(e));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="panel">
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Worlds</h2>
        <div className="spacer" />
        <button className="ghost" onClick={load} disabled={loading}>
          {loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      {data?.active && (
        <div
          style={{
            background: "var(--panel-2)",
            border: "1px solid var(--border)",
            borderRadius: 6,
            padding: "10px 12px",
            marginBottom: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="badge ok">active</span>
            <b>{data.active.levelName}</b>
            {!data.active.exists && (
              <span className="badge warn">no files</span>
            )}
          </div>
          <div className="small muted" style={{ marginTop: 4 }}>
            {fmtBytes(data.active.sizeBytes)} · modified{" "}
            {fmtWhen(data.active.modified)}
          </div>
        </div>
      )}

      <div className="row" style={{ marginBottom: 12 }}>
        <input
          placeholder="Optional snapshot name (e.g. before-nether-raid)"
          value={snapshotName}
          onChange={(e) => setSnapshotName(e.target.value)}
          style={{ flex: 1 }}
        />
        <button
          className="primary"
          onClick={snapshot}
          disabled={busyAction === "snapshot"}
        >
          {busyAction === "snapshot" ? "Saving…" : "Snapshot current world"}
        </button>
      </div>

      {data?.backups.length === 0 ? (
        <p className="muted small">
          No backups yet. Snapshots and auto-backups (from version installs)
          will appear here.
        </p>
      ) : (
        <div style={{ maxHeight: 320, overflow: "auto" }}>
          <table className="props">
            <thead>
              <tr>
                <th>Name</th>
                <th style={{ width: 100 }}>Size</th>
                <th style={{ width: 180 }}>Created</th>
                <th style={{ width: 180 }} />
              </tr>
            </thead>
            <tbody>
              {data?.backups.map((b) => (
                <tr key={b.file}>
                  <td>
                    <div style={{ wordBreak: "break-all" }}>{b.displayName}</div>
                    <div className="muted small">{b.file}</div>
                  </td>
                  <td className="small muted">{fmtBytes(b.sizeBytes)}</td>
                  <td className="small muted">{fmtWhen(b.created)}</td>
                  <td>
                    <div className="row" style={{ gap: 6 }}>
                      <button
                        onClick={() => restore(b.file, b.displayName)}
                        disabled={busyAction === `restore:${b.file}`}
                      >
                        {busyAction === `restore:${b.file}`
                          ? "Restoring…"
                          : "Restore"}
                      </button>
                      <button
                        className="ghost"
                        onClick={() => del(b.file, b.displayName)}
                        disabled={busyAction === `delete:${b.file}`}
                        title="Delete backup"
                      >
                        {busyAction === `delete:${b.file}` ? "…" : "✕"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
