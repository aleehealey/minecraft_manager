import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type FullStatus } from "./api";
import { StatusPanel } from "./components/StatusPanel";
import { VersionPanel } from "./components/VersionPanel";
import { PropertiesPanel } from "./components/PropertiesPanel";
import { OpsPanel } from "./components/OpsPanel";
import { WorldPanel } from "./components/WorldPanel";
import { WorldsPanel } from "./components/WorldsPanel";
import { LogsPanel } from "./components/LogsPanel";
import { ConsolePanel } from "./components/ConsolePanel";
import { Toast, type ToastKind } from "./components/Toast";

export default function App() {
  const [status, setStatus] = useState<FullStatus | null>(null);
  const [statusErr, setStatusErr] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: ToastKind; msg: string } | null>(
    null,
  );

  const notify = useCallback((kind: ToastKind, msg: string) => {
    setToast({ kind, msg });
    window.setTimeout(() => setToast(null), 4500);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const s = await api.status();
      setStatus(s);
      setStatusErr(null);
    } catch (e) {
      setStatusErr(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    refresh();
    const id = window.setInterval(refresh, 7000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const ec2Running = status?.ec2.state === "running";
  const remoteReachable = !!status?.remoteReachable;
  const minecraftActive = status?.minecraft?.state === "active";

  const subtitle = useMemo(() => {
    if (!status) return "Loading…";
    const host =
      status.ec2.publicDnsName || status.ec2.publicIpAddress || "—";
    if (status.ec2.state === "absent") {
      return "Server is off · only its backup is kept";
    }
    return `EC2 ${status.ec2.instanceId} · ${host}`;
  }, [status]);

  return (
    <div className="app">
      <h1>Minecraft Manager</h1>
      <div className="sub">{subtitle}</div>

      <StatusPanel
        status={status}
        statusErr={statusErr}
        onRefresh={refresh}
        notify={notify}
      />

      {ec2Running && remoteReachable ? (
        <>
          <div className="grid">
            <VersionPanel
              status={status}
              minecraftActive={minecraftActive}
              notify={notify}
              onDone={refresh}
            />
            <WorldPanel
              minecraftActive={minecraftActive}
              notify={notify}
              onDone={refresh}
            />
          </div>
          <ConsolePanel notify={notify} />
          <WorldsPanel notify={notify} onDone={refresh} />
          <div className="grid">
            <PropertiesPanel notify={notify} />
            <OpsPanel notify={notify} />
          </div>
          <LogsPanel />
        </>
      ) : (
        <div className="panel">
          <h2>Server offline</h2>
          <p className="muted small">
            Start the EC2 instance to see version, properties, ops, world, and
            log controls.
          </p>
        </div>
      )}

      {toast && <Toast kind={toast.kind} msg={toast.msg} />}
    </div>
  );
}
