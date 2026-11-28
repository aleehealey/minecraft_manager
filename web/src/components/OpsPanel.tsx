import { useEffect, useState } from "react";
import { api, type OpEntry } from "../api";
import type { ToastKind } from "./Toast";

interface Props {
  notify: (kind: ToastKind, msg: string) => void;
}

export function OpsPanel({ notify }: Props) {
  const [ops, setOps] = useState<OpEntry[]>([]);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const load = () => {
    api
      .getOps()
      .then((r) => {
        setOps(r.ops);
        setDirty(false);
      })
      .catch((e) =>
        notify("err", e instanceof Error ? e.message : String(e)),
      );
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addOp = async () => {
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    try {
      const profile = await api.resolveMojang(name);
      if (ops.some((o) => o.uuid === profile.uuid)) {
        notify("err", `${profile.name} is already an op`);
        return;
      }
      setOps([
        ...ops,
        { uuid: profile.uuid, name: profile.name, level: 4, bypassesPlayerLimit: false },
      ]);
      setNewName("");
      setDirty(true);
    } catch (e) {
      notify("err", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = (uuid: string) => {
    setOps(ops.filter((o) => o.uuid !== uuid));
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const r = await api.putOps(ops);
      setOps(r.ops);
      setDirty(false);
      notify("ok", "ops.json saved.");
    } catch (e) {
      notify("err", e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="panel">
      <h2>Operators (ops.json)</h2>
      <div className="row" style={{ marginBottom: 10 }}>
        <input
          placeholder="Minecraft username to add…"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") addOp();
          }}
          disabled={busy}
          style={{ flex: 1 }}
        />
        <button onClick={addOp} disabled={busy || !newName.trim()}>
          {busy ? "Resolving…" : "Add op"}
        </button>
        <button
          className="primary"
          onClick={save}
          disabled={!dirty || saving}
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </div>

      {ops.length === 0 ? (
        <p className="muted small">No operators configured.</p>
      ) : (
        <table className="props">
          <thead>
            <tr>
              <th>Name</th>
              <th style={{ width: 90 }}>Level</th>
              <th style={{ width: 90 }}>Bypass&nbsp;limit</th>
              <th style={{ width: 70 }} />
            </tr>
          </thead>
          <tbody>
            {ops.map((o) => (
              <tr key={o.uuid}>
                <td>
                  <div>{o.name}</div>
                  <div className="muted small">{o.uuid}</div>
                </td>
                <td>
                  <select
                    value={o.level}
                    onChange={(e) => {
                      setOps(
                        ops.map((x) =>
                          x.uuid === o.uuid
                            ? { ...x, level: Number(e.target.value) }
                            : x,
                        ),
                      );
                      setDirty(true);
                    }}
                  >
                    {[1, 2, 3, 4].map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="checkbox"
                    checked={o.bypassesPlayerLimit}
                    onChange={(e) => {
                      setOps(
                        ops.map((x) =>
                          x.uuid === o.uuid
                            ? { ...x, bypassesPlayerLimit: e.target.checked }
                            : x,
                        ),
                      );
                      setDirty(true);
                    }}
                    style={{ width: "auto" }}
                  />
                </td>
                <td>
                  <button
                    className="ghost"
                    onClick={() => remove(o.uuid)}
                    title="Remove"
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
