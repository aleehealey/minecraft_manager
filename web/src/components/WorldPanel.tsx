import { useState } from "react";
import { api } from "../api";
import type { ToastKind } from "./Toast";

interface Props {
  minecraftActive: boolean;
  notify: (kind: ToastKind, msg: string) => void;
  onDone: () => void;
}

export function WorldPanel({ notify, onDone }: Props) {
  const [busy, setBusy] = useState(false);

  const del = async () => {
    const typed = window.prompt(
      "This permanently deletes world/, world_nether/, world_the_end/.\n\nType DELETE to confirm.",
    );
    if (typed !== "DELETE") return;
    setBusy(true);
    try {
      const r = await api.deleteWorld();
      notify(
        "ok",
        `World deleted. ${r.wasRunning ? "Minecraft restarted." : ""}`,
      );
      onDone();
    } catch (e) {
      notify("err", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <h2>World</h2>
      <p className="muted small">
        Delete the current world and let Minecraft generate a new one on next
        start. Use with care.
      </p>
      <div className="row">
        <button className="danger" disabled={busy} onClick={del}>
          {busy ? "Deleting…" : "Delete world"}
        </button>
      </div>
    </div>
  );
}
