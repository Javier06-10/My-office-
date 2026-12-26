/** Etiqueta de estado de una tarea o paso. */
export function StatusBadge({ status, label }: { status: string; label: string }) {
  const tone =
    status === "completed"
      ? "border-accent text-accent"
      : status === "failed" || status === "needs_attention" || status === "cancelled"
        ? "border-danger text-danger"
        : status.startsWith("awaiting")
          ? "border-foreground text-foreground"
          : "border-border text-muted";
  return <span className={`rounded-full border px-2 py-0.5 text-xs ${tone}`}>{label}</span>;
}
