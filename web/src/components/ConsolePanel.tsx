import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { ToastKind } from "./Toast";

interface Props {
  notify: (kind: ToastKind, msg: string) => void;
}

interface LogEntry {
  kind: "cmd" | "out" | "err" | "info";
  text: string;
  ts: number;
}

export function ConsolePanel({ notify }: Props) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [live, setLive] = useState<boolean>(false);
  const [enabling, setEnabling] = useState(false);
  const [command, setCommand] = useState("");
  const [sending, setSending] = useState(false);
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const s = await api.consoleStatus();
      setEnabled(s.enabled && s.hasPassword);
      setLive(s.liveInProcess);
    } catch (e) {
      setEnabled(false);
      notify("err", e instanceof Error ? e.message : String(e));
    }
  }, [notify]);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries]);

  const push = (e: Omit<LogEntry, "ts">) =>
    setEntries((prev) => [...prev, { ...e, ts: Date.now() }]);

  const enable = async () => {
    if (
      !window.confirm(
        "Enabling console will restart Minecraft so RCON can bind. Continue?",
      )
    )
      return;
    setEnabling(true);
    try {
      await api.enableConsole();
      push({ kind: "info", text: "Console enabled. Minecraft restarted." });
      notify("ok", "Console enabled.");
      await refreshStatus();
    } catch (e) {
      notify("err", e instanceof Error ? e.message : String(e));
    } finally {
      setEnabling(false);
    }
  };

  const send = async () => {
    const cmd = command.trim();
    if (!cmd) return;
    setSending(true);
    push({ kind: "cmd", text: cmd });
    setHistory((h) => (h[h.length - 1] === cmd ? h : [...h, cmd]).slice(-100));
    setHistIdx(null);
    setCommand("");
    try {
      const r = await api.runConsole(cmd);
      push({
        kind: "out",
        text: r.response.trim() || "(no response)",
      });
    } catch (e) {
      push({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSending(false);
    }
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      send();
      return;
    }
    if (e.key === "ArrowUp" && history.length) {
      e.preventDefault();
      const idx = histIdx == null ? history.length - 1 : Math.max(0, histIdx - 1);
      setHistIdx(idx);
      setCommand(history[idx] ?? "");
    } else if (e.key === "ArrowDown" && histIdx != null) {
      e.preventDefault();
      const idx = histIdx + 1;
      if (idx >= history.length) {
        setHistIdx(null);
        setCommand("");
      } else {
        setHistIdx(idx);
        setCommand(history[idx] ?? "");
      }
    }
  };

  const clear = () => setEntries([]);

  return (
    <div className="panel">
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Console</h2>
        <span
          className={enabled ? "badge ok" : "badge muted"}
          style={{ marginLeft: 6 }}
        >
          {enabled ? (live ? "ready" : "restart needed") : "disabled"}
        </span>
        <div className="spacer" />
        <button className="ghost" onClick={clear} disabled={!entries.length}>
          Clear
        </button>
        {!enabled && (
          <button className="primary" onClick={enable} disabled={enabling}>
            {enabling ? "Enabling…" : "Enable console"}
          </button>
        )}
      </div>

      {enabled === false && entries.length === 0 && (
        <p className="muted small">
          RCON isn't set up on the server yet. Click <b>Enable console</b> to
          generate a password, write it into <code>server.properties</code>,
          and restart Minecraft. The password is only kept server-side.
        </p>
      )}

      <div
        ref={scrollRef}
        className="logs"
        style={{ maxHeight: 280, marginBottom: 10 }}
      >
        {entries.length === 0 ? (
          <span className="muted">
            {enabled
              ? "Type a command below. Examples: say hi · time set day · list · gamemode creative Steenbok13"
              : "(console not enabled)"}
          </span>
        ) : (
          entries.map((e, i) => (
            <div
              key={i}
              style={{
                color:
                  e.kind === "cmd"
                    ? "var(--accent)"
                    : e.kind === "err"
                      ? "var(--danger)"
                      : e.kind === "info"
                        ? "var(--muted)"
                        : "#c9d1da",
              }}
            >
              {e.kind === "cmd" ? "> " : e.kind === "err" ? "! " : ""}
              {e.text}
            </div>
          ))
        )}
      </div>

      <div className="row">
        <input
          placeholder={
            enabled
              ? "Minecraft command (no leading slash needed)…"
              : "Enable the console first"
          }
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={onKey}
          disabled={!enabled || sending}
          style={{ flex: 1 }}
        />
        <button
          className="primary"
          onClick={send}
          disabled={!enabled || sending || !command.trim()}
        >
          {sending ? "Sending…" : "Send"}
        </button>
      </div>
      <div className="small muted" style={{ marginTop: 6 }}>
        ↑/↓ navigate command history
      </div>
    </div>
  );
}
