"use client";

import { ArrowRight, Focus, MessageSquare, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { detailText } from "@/lib/office/details";
import type { AgentState, OfficeEvent } from "@/lib/office/events";
import type { LiveMap } from "@/lib/office/live-state";
import type { OfficeAgent, OfficeSnapshot } from "@/lib/office/snapshot";
import { PROVIDER_LABELS, type ProviderId } from "@/lib/providers/catalog";

type Props = {
  lang: Locale;
  agent: OfficeAgent;
  snapshot: OfficeSnapshot;
  live: LiveMap;
  state: AgentState;
  inMeeting: boolean;
  /** Eventos que han llegado en vivo desde que se abrió la página (de todos los agentes). */
  events: OfficeEvent[];
  now: number;
  t: Dictionary["officeView"];
  states: Dictionary["task"]["agentState"];
  taskEvents: Dictionary["task"]["events"];
  reasoningLabel: string;
  onClose: () => void;
  onToggleFocus: () => void;
  focusError: boolean;
};

type Tone = "green" | "amber" | "blue" | "red" | "gray";
const TONES: Record<Tone, string> = {
  green: "border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]",
  amber: "border-[#fde68a] bg-[#fffbeb] text-[#92400e]",
  blue: "border-[#bfdbfe] bg-[#eff6ff] text-[#1e40af]",
  red: "border-[#fecaca] bg-[#fef2f2] text-[#991b1b]",
  gray: "border-border bg-background text-muted",
};
const DOTS: Record<Tone, string> = {
  green: "bg-[#22c55e]",
  amber: "bg-[#f59e0b]",
  blue: "bg-[#3b82f6]",
  red: "bg-[#ef4444]",
  gray: "bg-muted",
};

function initials(name: string) {
  const parts = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? parts[0]?.[1] ?? "")).toUpperCase();
}

/**
 * Ficha del agente seleccionado en la oficina: quién es y dónde está, su estado, la tarea actual, modelo,
 * proveedor, rama, último pulso, skills y MCP, registro reciente y acciones (enfoque, configurar, chat, tarea).
 */
export function AgentPanel(p: Props) {
  const { agent: a, snapshot, t } = p;
  const entry = p.live[a.id];
  const task = entry?.taskId ? snapshot.tasks.find((tk) => tk.id === entry.taskId) : undefined;
  const teams = snapshot.teams.filter((tm) => tm.agentIds.includes(a.id));
  const team = (task && teams.find((tm) => tm.id === task.teamId)) ?? teams[0];
  const department = snapshot.departments.find((d) => d.id === team?.departmentId);
  const subtitle = [department?.name, team?.name].filter(Boolean).join(" — ") || t.commonRoom;

  // Estado con color: reunión y estados de trabajo primero; libre en enfoque se marca aparte.
  const [label, tone]: [string, Tone] = p.inMeeting
    ? [t.inMeeting, "amber"]
    : p.state === "thinking" || p.state === "using_tool"
      ? [t.status.running, "green"]
      : p.state === "waiting_approval"
        ? [t.status.waiting, "amber"]
        : p.state === "handing_off"
          ? [t.status.handingOff, "blue"]
          : p.state === "done"
            ? [t.status.done, "green"]
            : p.state === "error"
              ? [t.status.error, "red"]
              : a.focus
                ? [t.focus, "red"]
                : [t.status.idle, "gray"];

  // Registro: lo que llegó en vivo + lo que ya traía la página, sin repetir, lo más nuevo arriba.
  const seen = new Set<number>();
  const log = [...p.events.filter((e) => e.agentId === a.id).reverse(), ...a.recent]
    .filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)))
    .filter((e) => !(e.type === "agent.state" && (e.payload as { state: AgentState }).state === "idle"))
    .sort((x, y) => y.id - x.id);
  const lastAt = log[0]?.createdAt;

  const name = (id: string) => snapshot.agents.find((x) => x.id === id)?.name ?? "—";
  const describe = (e: OfficeEvent): { text: string; source: string } | null => {
    if (e.type === "step.output") return { text: (e.payload as { preview: string }).preview, source: t.sourceOutput };
    if (e.type === "tool.called") {
      const tool = (e.payload as { tool: string }).tool;
      return { text: `${p.taskEvents.tool} ${tool}`, source: tool.includes("__") ? `mcp:${tool.split("__")[0]}` : t.sourceTool };
    }
    if (e.type === "handoff") return { text: `${p.taskEvents.handoff} ${name((e.payload as { toAgentId: string }).toAgentId)}`, source: t.sourceHandoff };
    if (e.type === "agent.state") {
      const s = e.payload as { state: AgentState; detail?: string };
      const d = detailText(s.detail, { reasoning: p.reasoningLabel });
      return { text: p.states[s.state] + (d ? ` · ${d}` : ""), source: t.sourceState };
    }
    return null;
  };
  // Sin repetir líneas idénticas seguidas (p. ej. la misma salida emitida dos veces) y con mayúscula inicial.
  const lines = log
    .map((e) => ({ e, d: describe(e) }))
    .filter((x): x is { e: OfficeEvent; d: { text: string; source: string } } => x.d !== null)
    .filter((x, i, all) => i === 0 || x.d.text !== all[i - 1].d.text)
    .map((x) => ({ ...x, d: { ...x.d, text: x.d.text.charAt(0).toUpperCase() + x.d.text.slice(1) } }))
    .slice(0, 4);

  const rtf = new Intl.RelativeTimeFormat(p.lang, { numeric: "auto" });
  const ago = (iso: string) => {
    const s = Math.round((new Date(iso).getTime() - p.now) / 1000);
    if (Math.abs(s) < 60) return rtf.format(Math.min(s, 0), "second");
    const m = Math.round(s / 60);
    if (Math.abs(m) < 60) return rtf.format(m, "minute");
    const h = Math.round(m / 60);
    if (Math.abs(h) < 24) return rtf.format(h, "hour");
    return rtf.format(Math.round(h / 24), "day");
  };
  const clock = (iso: string) => new Date(iso).toLocaleTimeString(p.lang, { hour: "2-digit", minute: "2-digit" });

  const sectionTitle = "text-xs font-medium text-muted";

  return (
    <div className="flex flex-col gap-4">
      {/* Cabecera: avatar, nombre, dónde trabaja y estado */}
      <div className="flex items-start gap-3">
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
          style={{ backgroundColor: a.appearance.color }}
          aria-hidden
        >
          {initials(a.name)}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold leading-tight">{a.name}</h2>
          <p className="line-clamp-2 text-xs text-muted">{subtitle}</p>
        </div>
        <div className="flex shrink-0 items-start gap-1">
          <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${DOTS[tone]}`} aria-hidden />
            {label}
          </span>
          <button onClick={p.onClose} aria-label={t.close} className="rounded p-0.5 text-muted hover:bg-background hover:text-foreground">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
      </div>

      <hr className="border-border" />

      {/* Tarea actual */}
      <section className="flex flex-col gap-1">
        <h3 className={sectionTitle}>{t.currentTask}</h3>
        {task ? (
          <p className="text-sm leading-snug">{task.title}</p>
        ) : entry?.taskId ? (
          <p className="text-sm text-muted">{t.newTask}</p>
        ) : (
          <p className="text-sm text-muted">{t.noTask}</p>
        )}
        {entry?.detail && task && <p className="text-xs text-muted">{detailText(entry.detail, { reasoning: p.reasoningLabel })}</p>}
      </section>

      {/* Ficha técnica */}
      <dl className="grid grid-cols-2 gap-x-3 gap-y-3 rounded-xl bg-background p-3 text-sm">
        <div className="min-w-0">
          <dt className="text-[11px] text-muted">{t.model}</dt>
          <dd className="truncate font-mono text-xs font-medium" title={a.model}>
            {a.model}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-muted">{t.provider}</dt>
          <dd className="truncate text-sm">{PROVIDER_LABELS[a.provider as ProviderId] ?? a.provider}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-muted">{t.branch}</dt>
          <dd className="truncate font-mono text-xs font-medium" title={team?.repo ?? undefined}>
            {team?.branch ?? "—"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-muted">{t.lastPulse}</dt>
          <dd className="truncate font-mono text-xs font-medium">{lastAt ? ago(lastAt) : t.never}</dd>
        </div>
      </dl>

      {/* Skills y MCP */}
      <section className="flex flex-col gap-1.5">
        <h3 className={sectionTitle}>{t.skillsMcp}</h3>
        {a.skills.length + a.mcps.length === 0 ? (
          <p className="text-xs text-muted">{t.noSkills}</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {a.skills.map((s) => (
              <li key={`s:${s}`} className="rounded-md bg-[#ede9fe] px-2 py-0.5 font-mono text-[11px] text-[#5b21b6]">
                {s}
              </li>
            ))}
            {a.mcps.map((m) => (
              <li key={`m:${m}`} className="rounded-md bg-background px-2 py-0.5 font-mono text-[11px] text-muted">
                mcp:{m}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Registro reciente */}
      <section className="flex flex-col gap-1.5">
        <h3 className={sectionTitle}>{t.recentLog}</h3>
        {lines.length === 0 ? (
          <p className="text-xs text-muted">{t.noRecent}</p>
        ) : (
          <ol className="flex flex-col gap-2 border-l-2 border-border pl-3">
            {lines.map(({ e, d }) => (
              <li key={e.id} className="flex flex-col">
                <span className="line-clamp-2 text-sm leading-snug">{d.text}</span>
                <span className="font-mono text-[11px] text-muted">
                  {clock(e.createdAt)} · {d.source}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* Acciones */}
      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={p.onToggleFocus}
            aria-pressed={a.focus}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-2 py-2 text-xs font-medium hover:bg-background"
          >
            <Focus aria-hidden className="h-3.5 w-3.5" />
            {a.focus ? t.focusDisable : t.focusEnable}
          </button>
          <Link
            href={`/${p.lang}/office/agents/${a.id}/settings`}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-2 py-2 text-xs font-medium hover:bg-background"
          >
            <SlidersHorizontal aria-hidden className="h-3.5 w-3.5" />
            {t.configure}
          </Link>
        </div>
        <div className={`grid gap-2 ${task ? "grid-cols-2" : "grid-cols-1"}`}>
          <Link
            href={`/${p.lang}/office/agents/${a.id}`}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-2 py-2 text-xs hover:bg-background"
          >
            <MessageSquare aria-hidden className="h-3.5 w-3.5" />
            {t.openChat}
          </Link>
          {task && (
            <Link
              href={`/${p.lang}/office/teams/${task.teamId}/tasks/${task.id}`}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent px-2 py-2 text-xs font-medium text-accent-foreground"
            >
              {t.openTask}
              <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
        {p.focusError && (
          <p role="alert" className="text-xs text-danger">
            {t.focusError}
          </p>
        )}
      </div>
    </div>
  );
}
