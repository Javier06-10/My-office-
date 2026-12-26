"use client";

import { detailText } from "@/lib/office/details";
import type { UIMessage } from "ai";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { asToolPart, BulkApprovals, ToolCall, type DecideOptions } from "@/components/tool-call";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { AgentState, OfficeEvent, OfficeEventPayloads } from "@/lib/office/events";
import { stepApprovalsAction } from "../../../actions";

/**
 * Se suscribe a los eventos de la tarea (SSE) y: 1) muestra la actividad en vivo; 2) refresca los Server
 * Components (plan, estados, resultado) cuando algo cambia. `EventSource` reconecta solo con Last-Event-ID.
 */
export function LiveActivity({
  taskId,
  active,
  agentNames,
  t,
  decisions,
}: {
  taskId: string;
  active: boolean;
  agentNames: Record<string, string>;
  t: Dictionary["task"];
  decisions: Dictionary["direction"]["actions"];
}) {
  const router = useRouter();
  const [events, setEvents] = useState<OfficeEvent[]>([]);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!active) return;
    const es = new EventSource(`/api/tasks/${taskId}/events`);
    es.onmessage = (msg) => {
      const e = JSON.parse(msg.data) as OfficeEvent;
      setEvents((prev) => (prev.some((p) => p.id === e.id) ? prev : [...prev.slice(-99), e]));
      if (e.type !== "step.output" && !refreshTimer.current) {
        refreshTimer.current = setTimeout(() => {
          refreshTimer.current = null;
          router.refresh();
        }, 400);
      }
    };
    return () => {
      es.close();
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    };
  }, [taskId, active, router]);

  const name = (id: string | null) => (id ? (agentNames[id] ?? "—") : "");
  const line = (e: OfficeEvent): string | null => {
    switch (e.type) {
      case "agent.state": {
        const p = e.payload as { state: AgentState; detail?: string };
        const d = detailText(p.detail, { reasoning: t.reasoning });
        return `${name(e.agentId)}: ${t.agentState[p.state]}${d ? ` (${d})` : ""}`;
      }
      case "handoff": {
        const p = e.payload as { toAgentId: string };
        return `${name(e.agentId)} ${t.events.handoff} ${name(p.toAgentId)}`;
      }
      case "tool.called":
        return `${name(e.agentId)} ${t.events.tool} ${(e.payload as { tool: string }).tool}`;
      case "step.output":
        return `${name(e.agentId)}: «${(e.payload as { preview: string }).preview}»`;
      case "president.decision": {
        const p = e.payload as OfficeEventPayloads["president.decision"];
        return `${name(e.agentId)}: ${decisions[p.action]}. ${p.reason}`;
      }
      case "task.status":
        return `— ${t.status[(e.payload as { status: keyof Dictionary["task"]["status"] }).status]}`;
      default:
        return null;
    }
  };

  if (events.length === 0) return null;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="mb-2 text-sm font-medium">{t.activity}</h2>
      <ol className="flex max-h-64 flex-col gap-1 overflow-y-auto text-xs text-muted" aria-live="polite">
        {events.map((e) => {
          const l = line(e);
          return l ? <li key={e.id}>{l}</li> : null;
        })}
      </ol>
    </section>
  );
}

/** Aprobaciones de herramientas de un paso: se envían todas juntas cuando el usuario decide cada una. */
export function StepApprovals({
  stepId,
  message,
  t,
}: {
  stepId: string;
  message: UIMessage;
  t: Dictionary["chat"]["tools"];
}) {
  const router = useRouter();
  const [decisions, setDecisions] = useState<Record<string, { approved: boolean; reason?: string }>>({});
  const [pending, start] = useTransition();
  const parts = message.parts.map(asToolPart).filter((p) => p !== null);
  const pendingIds = parts.filter((p) => p.state === "approval-requested" && p.approval).map((p) => p.approval!.id);

  const submit = (next: typeof decisions) => {
    setDecisions(next);
    if (pendingIds.every((pid) => pid in next)) {
      start(async () => {
        await stepApprovalsAction({ stepId, decisions: pendingIds.map((pid) => ({ id: pid, ...next[pid] })) });
        router.refresh();
      });
    }
  };
  const decide = (id: string, approved: boolean, opts?: DecideOptions) => submit({ ...decisions, [id]: { approved, ...(opts?.reason ? { reason: opts.reason } : {}) } });
  const undecided = pendingIds.filter((id) => !(id in decisions));

  return (
    <div>
      {parts.map((p) => {
        const decided = p.approval && p.approval.id in decisions;
        const view = decided
          ? { ...p, state: "approval-responded", approval: { ...p.approval!, ...decisions[p.approval!.id] } }
          : p;
        return <ToolCall key={p.toolCallId} part={view} t={t} busy={pending} onDecide={decide} />;
      })}
      <BulkApprovals
        count={undecided.length}
        busy={pending}
        t={t}
        onAll={(approved) => submit({ ...decisions, ...Object.fromEntries(undecided.map((id) => [id, { approved }])) })}
      />
    </div>
  );
}
