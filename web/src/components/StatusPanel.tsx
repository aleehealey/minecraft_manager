import { useState } from "react";
import { api, type FullStatus } from "../api";
import type { ToastKind } from "./Toast";

interface Props {
  status: FullStatus | null;
  statusErr: string | null;
  onRefresh: () => void;
  notify: (kind: ToastKind, msg: string) => void;
}

function ec2Badge(state: string) {
  if (state === "running") return <span className="badge ok">running</span>;
  if (state === "stopped") return <span className="badge muted">stopped</span>;
  if (state === "absent")
    return <span className="badge muted">off (backed up)</span>;
  if (state === "pending" || state === "stopping")
    return <span className="badge warn">{state}</span>;
  return <span className="badge err">{state}</span>;
}

function mcBadge(state: string | undefined) {
  if (!state) return <span className="badge muted">—</span>;
  if (state === "active") return <span className="badge ok">running</span>;
  if (state === "activating")
    return <span className="badge warn">starting</span>;
  if (state === "inactive") return <span className="badge muted">stopped</span>;
  if (state === "failed") return <span className="badge err">failed</span>;
  return <span className="badge muted">{state}</span>;
}

export function StatusPanel({ status, statusErr, onRefresh, notify }: Props) {
  const [busy, setBusy] = useState<string | null>(null);

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    try {
      await fn();
      notify("ok", `${label} ok`);
      onRefresh();
    } catch (e) {
      notify("err", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const ec2State = status?.ec2.state ?? "unknown";
  const mc = status?.minecraft;

  return (
    <div className="panel">
      <h2>Status</h2>
      {statusErr && (
        <div className="small" style={{ color: "var(--danger)" }}>
          {statusErr}
        </div>
      )}
      <div className="kv" style={{ marginBottom: 14 }}>
        <div className="k">EC2</div>
        <div>
          {ec2Badge(ec2State)}{" "}
          <span className="muted small">
            {status?.ec2.publicDnsName ||
              status?.ec2.publicIpAddress ||
              "no address"}
          </span>
        </div>
        <div className="k">Minecraft</div>
        <div>
          {mcBadge(mc?.state)}{" "}
          {mc?.version && (
            <span className="muted small">{mc.version}</span>
          )}
        </div>
        <div className="k">Players</div>
        <div className="small muted">
          {mc?.playersOnline != null
            ? `${mc.playersOnline}${mc.playersMax != null ? ` / ${mc.playersMax}` : ""}`
            : "—"}
        </div>
      </div>

      <div className="row">
        <button
          className="primary"
          disabled={!!busy || ec2State === "running" || ec2State === "pending"}
          onClick={() => act("start EC2", api.startEc2)}
        >
          {busy === "start EC2" ? "Starting…" : "Start EC2"}
        </button>
        <button
          className="danger"
          disabled={
            !!busy ||
            ec2State === "stopped" ||
            ec2State === "stopping" ||
            ec2State === "absent"
          }
          onClick={() => act("stop EC2", api.stopEc2)}
        >
          {busy === "stop EC2"
            ? "Stopping…"
            : status?.ec2.usesBackups
              ? "Back up & shut down"
              : "Stop EC2"}
        </button>
        <div className="spacer" />
        <button
          disabled={!!busy || !status?.remoteReachable || mc?.state === "active"}
          onClick={() => act("start Minecraft", api.startMc)}
        >
          Start MC
        </button>
        <button
          disabled={
            !!busy || !status?.remoteReachable || mc?.state === "inactive"
          }
          onClick={() => act("stop Minecraft", api.stopMc)}
        >
          Stop MC
        </button>
        <button
          disabled={!!busy || !status?.remoteReachable}
          onClick={() => act("restart Minecraft", api.restartMc)}
        >
          Restart MC
        </button>
        <button className="ghost" onClick={onRefresh} disabled={!!busy}>
          Refresh
        </button>
      </div>
    </div>
  );
}
