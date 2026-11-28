import { useEffect, useState } from "react";
import { api } from "../api";
import type { ToastKind } from "./Toast";

interface Props {
  notify: (kind: ToastKind, msg: string) => void;
}

export function PropertiesPanel({ notify }: Props) {
  const [props, setProps] = useState<Record<string, string> | null>(null);
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    api
      .getProps()
      .then((r) => {
        setProps(r.properties);
        setDirty(false);
      })
      .catch((e) =>
        notify("err", e instanceof Error ? e.message : String(e)),
      )
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!props) {
    return (
      <div className="panel">
        <h2>server.properties</h2>
        <p className="muted small">
          {loading ? "Loading…" : "No properties loaded."}
        </p>
      </div>
    );
  }

  const entries = Object.entries(props)
    .filter(([k]) => (filter ? k.toLowerCase().includes(filter.toLowerCase()) : true))
    .sort(([a], [b]) => a.localeCompare(b));

  const save = async () => {
    setSaving(true);
    try {
      const r = await api.putProps(props);
      setProps(r.properties);
      setDirty(false);
      notify(
        "ok",
        "server.properties saved. Restart Minecraft for most changes to take effect.",
      );
    } catch (e) {
      notify("err", e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="panel">
      <h2>server.properties</h2>
      <div className="row" style={{ marginBottom: 10 }}>
        <input
          placeholder="Filter keys…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ flex: 1 }}
        />
        <button onClick={load} disabled={saving} className="ghost">
          Reload
        </button>
        <button
          className="primary"
          disabled={!dirty || saving}
          onClick={save}
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
      <div style={{ maxHeight: 420, overflow: "auto" }}>
        <table className="props">
          <thead>
            <tr>
              <th style={{ width: "42%" }}>Key</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([k, v]) => (
              <tr key={k}>
                <td className="muted small">{k}</td>
                <td>
                  <input
                    value={v}
                    onChange={(e) => {
                      setProps({ ...props, [k]: e.target.value });
                      setDirty(true);
                    }}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
