"use client";

import type { UIMessage } from "ai";
import type { Dictionary } from "@/i18n/dictionaries/es";

type T = Dictionary["chat"]["tools"];

export type ToolPartView = {
  toolCallId: string;
  toolName: string;
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: { id: string; approved?: boolean; isAutomatic?: boolean };
};

/** Normaliza partes `dynamic-tool` (MCP, load_skill) y `tool-<nombre>` a una vista común. */
export function asToolPart(part: UIMessage["parts"][number]): ToolPartView | null {
  if (part.type === "dynamic-tool") return part as unknown as ToolPartView;
  if (part.type.startsWith("tool-")) {
    return { ...(part as unknown as ToolPartView), toolName: part.type.slice("tool-".length) };
  }
  return null;
}

function pretty(v: unknown): string {
  try {
    const s = typeof v === "string" ? v : JSON.stringify(v, null, 2);
    return s.length > 2000 ? `${s.slice(0, 2000)}…` : s;
  } catch {
    return String(v);
  }
}

export function ToolCall({
  part,
  t,
  busy,
  onDecide,
}: {
  part: ToolPartView;
  t: T;
  busy: boolean;
  onDecide: (approvalId: string, approved: boolean) => void;
}) {
  const isSkill = part.toolName === "load_skill";
  const status =
    part.state === "approval-requested"
      ? t.approvalNeeded
      : part.state === "output-available"
        ? isSkill
          ? t.skill
          : t.done
        : part.state === "output-error"
          ? t.failed
          : part.state === "output-denied" || (part.state === "approval-responded" && part.approval?.approved === false)
            ? t.denied
            : part.state === "approval-responded"
              ? t.approved
              : t.running;

  return (
    <div className="my-2 rounded-lg border border-border bg-surface p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <code className="font-mono font-medium">{part.toolName}</code>
        <span className={part.state === "output-error" ? "text-danger" : "text-muted"}>{status}</span>
      </div>

      {part.input !== undefined && !isSkill && (
        <details className="mt-2">
          <summary className="cursor-pointer text-muted">{t.input}</summary>
          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap">{pretty(part.input)}</pre>
        </details>
      )}
      {part.state === "output-available" && (
        <details className="mt-2">
          <summary className="cursor-pointer text-muted">{t.output}</summary>
          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap">{pretty(part.output)}</pre>
        </details>
      )}
      {part.state === "output-error" && part.errorText && <p className="mt-2 text-danger">{part.errorText}</p>}

      {part.state === "approval-requested" && part.approval && !part.approval.isAutomatic && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecide(part.approval!.id, true)}
            className="rounded-md bg-accent px-3 py-1.5 font-medium text-accent-foreground disabled:opacity-60"
          >
            {t.approve}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onDecide(part.approval!.id, false)}
            className="rounded-md border border-border px-3 py-1.5 font-medium disabled:opacity-60"
          >
            {t.deny}
          </button>
        </div>
      )}
    </div>
  );
}
