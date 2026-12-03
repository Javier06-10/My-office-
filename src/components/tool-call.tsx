"use client";

import type { UIMessage } from "ai";
import { Check, ChevronDown, Eye, Loader2, PencilLine, ShieldCheck, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { classifyTool, type ToolKind } from "@/lib/mcp/policy";

type T = Dictionary["chat"]["tools"];

export type ToolPartView = {
  toolCallId: string;
  toolName: string;
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: { id: string; approved?: boolean; isAutomatic?: boolean; reason?: string };
};

export type DecideOptions = { reason?: string; remember?: boolean };

/** Normaliza partes `dynamic-tool` (MCP, load_skill) y `tool-<nombre>` a una vista común. */
export function asToolPart(part: UIMessage["parts"][number]): ToolPartView | null {
  if (part.type === "dynamic-tool") return part as unknown as ToolPartView;
  if (part.type.startsWith("tool-")) {
    return { ...(part as unknown as ToolPartView), toolName: part.type.slice("tool-".length) };
  }
  return null;
}

function pretty(v: unknown, max = 2000): string {
  try {
    const s = typeof v === "string" ? v : JSON.stringify(v, null, 2);
    return s.length > max ? `${s.slice(0, max)}…` : s;
  } catch {
    return String(v);
  }
}

/** `github__create_issue` → { source: "Github", action: "Create issue" }. */
export function humanizeTool(name: string): { source: string | null; action: string } {
  const [maybeSource, ...rest] = name.split("__");
  const raw = rest.length ? rest.join("__") : maybeSource;
  const words = raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  const source = rest.length ? maybeSource.replace(/_+/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : null;
  return { source, action: words.replace(/^\w/, (c) => c.toUpperCase()) };
}

const KIND_STYLE: Record<ToolKind, { icon: typeof Eye; cls: string }> = {
  read: { icon: Eye, cls: "bg-[#e0f2fe] text-[#075985]" },
  write: { icon: PencilLine, cls: "bg-[#fef3c7] text-[#92400e]" },
  destructive: { icon: Trash2, cls: "bg-[#fee2e2] text-[#991b1b]" },
};

/** Datos de la llamada como lista legible (los de primer nivel); el JSON completo, plegado. */
function InputTable({ input, t }: { input: unknown; t: T }) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-md bg-background p-2">{pretty(input)}</pre>;
  }
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length === 0) return <p className="mt-2 text-muted">{t.noInput}</p>;
  return (
    <dl className="mt-2 grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-3 gap-y-1 rounded-md bg-background p-2">
      {entries.slice(0, 12).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="font-mono text-muted">{k}</dt>
          <dd className="min-w-0 break-words whitespace-pre-wrap">{typeof v === "string" ? pretty(v, 400) : pretty(v, 300)}</dd>
        </div>
      ))}
      {entries.length > 12 && <dd className="col-span-2 text-muted">+{entries.length - 12}</dd>}
    </dl>
  );
}

export function ToolCall({
  part,
  t,
  busy,
  onDecide,
  canRemember = false,
}: {
  part: ToolPartView;
  t: T;
  busy: boolean;
  onDecide: (approvalId: string, approved: boolean, opts?: DecideOptions) => void;
  /** Ofrece "Permitir siempre" (chat con un agente concreto). */
  canRemember?: boolean;
}) {
  const [mode, setMode] = useState<"idle" | "deny" | "edit">("idle");
  const [reason, setReason] = useState("");
  const [edited, setEdited] = useState(() => pretty(part.input, 20_000));
  const [editError, setEditError] = useState(false);

  const isSkill = part.toolName === "load_skill";
  const isMemory = part.toolName === "remember" || part.toolName === "forget";
  const kind = classifyTool(part.toolName);
  const { source, action } = humanizeTool(part.toolName);
  const Kind = KIND_STYLE[kind].icon;
  const asking = part.state === "approval-requested" && part.approval && !part.approval.isAutomatic;
  const denied = part.state === "output-denied" || (part.state === "approval-responded" && part.approval?.approved === false);
  const status = asking
    ? t.approvalNeeded
    : part.state === "output-available"
      ? isSkill
        ? t.skill
        : isMemory
          ? t.memory
          : t.done
      : part.state === "output-error"
        ? t.failed
        : denied
          ? t.denied
          : part.state === "approval-responded"
            ? t.approved
            : t.running;

  // Herramientas internas (skills, memoria): una línea discreta, sin tarjeta.
  if (isSkill || isMemory) {
    return (
      <p className="my-1 flex items-center gap-1.5 text-xs text-muted">
        {part.state === "output-available" ? <Check aria-hidden className="h-3.5 w-3.5 text-accent" /> : <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />}
        {status}
        {part.toolName === "remember" && typeof (part.input as { content?: unknown })?.content === "string" && (
          <span className="truncate italic">«{(part.input as { content: string }).content}»</span>
        )}
      </p>
    );
  }

  const decide = (approved: boolean, opts?: DecideOptions) => {
    if (!part.approval) return;
    onDecide(part.approval.id, approved, opts);
    setMode("idle");
  };

  function sendCorrection() {
    try {
      const parsed = JSON.parse(edited);
      setEditError(false);
      decide(false, { reason: t.correctionReason.replace("{tool}", part.toolName).replace("{json}", JSON.stringify(parsed)) });
    } catch {
      setEditError(true);
    }
  }

  return (
    <div className={`my-2 rounded-xl border bg-surface p-3 text-xs ${asking ? "border-accent/60 shadow-sm" : "border-border"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${KIND_STYLE[kind].cls}`}>
            <Kind aria-hidden className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{action}</p>
            <p className="truncate text-muted">
              {source && <>{source} · </>}
              <span className={`rounded px-1 ${KIND_STYLE[kind].cls}`}>{t.kind[kind]}</span>
            </p>
          </div>
        </div>
        <span className={`flex items-center gap-1 ${part.state === "output-error" || denied ? "text-danger" : asking ? "font-medium text-accent" : "text-muted"}`}>
          {part.state === "input-streaming" || part.state === "input-available" ? <Loader2 aria-hidden className="h-3 w-3 animate-spin" /> : null}
          {status}
        </span>
      </div>

      {asking ? (
        <>
          <p className="mt-2 text-sm">{t.explain[kind]}</p>
          <InputTable input={part.input} t={t} />
        </>
      ) : (
        part.input !== undefined && (
          <details className="mt-2">
            <summary className="flex cursor-pointer list-none items-center gap-1 text-muted">
              <ChevronDown aria-hidden className="h-3 w-3" /> {t.input}
            </summary>
            <InputTable input={part.input} t={t} />
          </details>
        )
      )}
      {part.state === "output-available" && (
        <details className="mt-2">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-muted">
            <ChevronDown aria-hidden className="h-3 w-3" /> {t.output}
          </summary>
          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded-md bg-background p-2">{pretty(part.output)}</pre>
        </details>
      )}
      {part.state === "output-error" && part.errorText && <p className="mt-2 text-danger">{part.errorText}</p>}
      {denied && part.approval?.reason && (
        <p className="mt-2 text-muted">
          {t.reasonLabel}: <span className="italic">{part.approval.reason.length > 300 ? `${part.approval.reason.slice(0, 300)}…` : part.approval.reason}</span>
        </p>
      )}

      {asking && mode === "idle" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => decide(true)} className="inline-flex items-center gap-1 rounded-md bg-accent px-3 py-1.5 font-medium text-accent-foreground disabled:opacity-60">
            <Check aria-hidden className="h-3.5 w-3.5" /> {t.approve}
          </button>
          {canRemember && (
            <button
              type="button"
              disabled={busy}
              onClick={() => decide(true, { remember: true })}
              title={t.alwaysHint}
              className="inline-flex items-center gap-1 rounded-md border border-accent/50 px-3 py-1.5 font-medium text-accent disabled:opacity-60"
            >
              <ShieldCheck aria-hidden className="h-3.5 w-3.5" /> {t.always}
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => setMode("edit")} className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 font-medium disabled:opacity-60">
            <PencilLine aria-hidden className="h-3.5 w-3.5" /> {t.correct}
          </button>
          <button type="button" disabled={busy} onClick={() => setMode("deny")} className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 font-medium text-danger disabled:opacity-60">
            <X aria-hidden className="h-3.5 w-3.5" /> {t.deny}
          </button>
        </div>
      )}
      {asking && mode === "deny" && (
        <div className="mt-3 flex flex-col gap-2">
          <label className="flex flex-col gap-1">
            {t.reasonPrompt}
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={2000} placeholder={t.reasonPlaceholder} className="rounded-md border border-border bg-background px-2 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent" />
          </label>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => decide(false, reason.trim() ? { reason: reason.trim() } : undefined)} className="rounded-md bg-danger px-3 py-1.5 font-medium text-white disabled:opacity-60">
              {t.denyConfirm}
            </button>
            <button type="button" onClick={() => setMode("idle")} className="rounded-md border border-border px-3 py-1.5">
              {t.cancel}
            </button>
          </div>
        </div>
      )}
      {asking && mode === "edit" && (
        <div className="mt-3 flex flex-col gap-2">
          <p className="text-muted">{t.correctHint}</p>
          <textarea value={edited} onChange={(e) => setEdited(e.target.value)} rows={8} spellCheck={false} className="rounded-md border border-border bg-background px-2 py-1.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent" />
          {editError && <p className="text-danger">{t.invalidJson}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={sendCorrection} className="rounded-md bg-accent px-3 py-1.5 font-medium text-accent-foreground disabled:opacity-60">
              {t.sendCorrection}
            </button>
            <button type="button" onClick={() => setMode("idle")} className="rounded-md border border-border px-3 py-1.5">
              {t.cancel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Barra para responder a la vez todas las aprobaciones pendientes. */
export function BulkApprovals({ count, busy, t, onAll }: { count: number; busy: boolean; t: T; onAll: (approved: boolean) => void }) {
  if (count < 2) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/40 bg-accent/5 px-3 py-2 text-xs">
      <span className="font-medium">{t.pendingMany.replace("{n}", String(count))}</span>
      <span className="flex gap-2">
        <button type="button" disabled={busy} onClick={() => onAll(true)} className="rounded-md bg-accent px-3 py-1.5 font-medium text-accent-foreground disabled:opacity-60">
          {t.approveAll}
        </button>
        <button type="button" disabled={busy} onClick={() => onAll(false)} className="rounded-md border border-border px-3 py-1.5 font-medium text-danger disabled:opacity-60">
          {t.denyAll}
        </button>
      </span>
    </div>
  );
}
