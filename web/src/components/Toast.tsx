export type ToastKind = "ok" | "err" | "info";

export function Toast({ kind, msg }: { kind: ToastKind; msg: string }) {
  const cls = kind === "err" ? "toast err" : kind === "ok" ? "toast ok" : "toast";
  return <div className={cls}>{msg}</div>;
}
