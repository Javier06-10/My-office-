import type { UIMessage } from "ai";

/**
 * Aprobaciones de herramientas. El cliente solo manda decisiones `{ id, approved }`; se aplican sobre la
 * copia del mensaje guardada en la BD, nunca sobre un mensaje que venga del navegador. Funciones puras.
 */
/** `reason`: por qué se deniega (o datos corregidos); el modelo lo recibe y puede reintentar. */
export type ApprovalDecision = { id: string; approved: boolean; reason?: string };

type Part = UIMessage["parts"][number];
type PendingPart = Part & { state: "approval-requested"; approval: { id: string } };

function isPending(p: Part): p is PendingPart {
  return (
    typeof p === "object" &&
    p !== null &&
    "state" in p &&
    p.state === "approval-requested" &&
    "approval" in p &&
    typeof (p as { approval?: { id?: unknown } }).approval?.id === "string"
  );
}

export function pendingApprovalIds(message: UIMessage | undefined): string[] {
  if (!message || message.role !== "assistant") return [];
  return message.parts.filter(isPending).map((p) => p.approval.id);
}

/**
 * Aplica las decisiones. Exige que cada decisión corresponda a una aprobación pendiente del mensaje y que
 * se respondan TODAS las pendientes (si no, el modelo recibiría llamadas sin resolver).
 */
export function applyApprovals(
  message: UIMessage,
  decisions: ApprovalDecision[],
): { ok: true; message: UIMessage } | { ok: false; error: "no_pending" | "unknown_approval" | "incomplete" } {
  const pending = pendingApprovalIds(message);
  if (pending.length === 0) return { ok: false, error: "no_pending" };
  const byId = new Map(decisions.map((d) => [d.id, d]));
  if ([...byId.keys()].some((id) => !pending.includes(id))) return { ok: false, error: "unknown_approval" };
  if (pending.some((id) => !byId.has(id))) return { ok: false, error: "incomplete" };

  const parts = message.parts.map((p) => {
    if (!isPending(p)) return p;
    const d = byId.get(p.approval.id)!;
    const reason = d.reason?.trim().slice(0, 2000);
    return { ...p, state: "approval-responded", approval: { ...p.approval, approved: d.approved, ...(reason ? { reason } : {}) } } as Part;
  });
  return { ok: true, message: { ...message, parts } };
}

/** Si el usuario escribe sin responder, las aprobaciones pendientes cuentan como denegadas. */
export function denyPending(message: UIMessage): UIMessage {
  const ids = pendingApprovalIds(message);
  if (ids.length === 0) return message;
  const r = applyApprovals(
    message,
    ids.map((id) => ({ id, approved: false })),
  );
  return r.ok ? r.message : message;
}

/** Nombre de la herramienta de cada aprobación pendiente (para "permitir siempre"). */
export function pendingToolNames(message: UIMessage | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!message || message.role !== "assistant") return out;
  for (const p of message.parts) {
    if (!isPending(p)) continue;
    const name = p.type === "dynamic-tool" ? (p as { toolName?: string }).toolName : p.type.startsWith("tool-") ? p.type.slice(5) : undefined;
    if (name) out.set(p.approval.id, name);
  }
  return out;
}
