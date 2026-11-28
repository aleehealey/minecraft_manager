import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";

export function LogsPanel() {
  const [content, setContent] = useState<string>("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLPreElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.logs(500);
      setContent(r.content);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(load, 5000);
    return () => window.clearInterval(id);
  }, [autoRefresh, load]);

  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [content]);

  return (
    <div className="panel">
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Logs (last 500)</h2>
        <div className="spacer" />
        <label className="small muted">
          <input
            type="checkbox"
            checked={autoRefresh}
            onChange={(e) => setAutoRefresh(e.target.checked)}
            style={{ width: "auto", marginRight: 6 }}
          />
          Auto-refresh
        </label>
        <button className="ghost" onClick={load} disabled={loading}>
          {loading ? "Loading…" : "Reload"}
        </button>
      </div>
      {err && (
        <div className="small" style={{ color: "var(--danger)" }}>
          {err}
        </div>
      )}
      <pre className="logs" ref={ref}>
        {content || "(no log output yet)"}
      </pre>
    </div>
  );
}
