"use client";

import { ArrowRight, Terminal, Wrench, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { AgentState, OfficeEvent } from "@/lib/office/events";
import type { OfficeAgent } from "@/lib/office/snapshot";

type Live = {
  step: { id: string; title: string; status: string; text: string; startedAt: string | null; finishedAt: string | null } | null;
  task?: { id: string; title: string; teamId: string };
};

const WORKING: AgentState[] = ["thinking", "using_tool", "waiting_approval"];

/**
 * "Pantalla" del agente en vivo: el texto que va escribiendo en su paso (se consulta cada segundo y medio
 * mientras trabaja) y las herramientas que usa, con su comando. Al terminar se queda con lo último que hizo.
 */
export function AgentMonitor({
  lang,
  agent,
  state,
  events,
  onClose,
  t,
  states,
}: {
  lang: Locale;
  agent: OfficeAgent;
  state: AgentState;
  events: OfficeEvent[];
  onClose: () => void;
  t: Dictionary["monitor"];
  states: Dictionary["task"]["agentState"];
}) {
  const [live, setLive] = useState<Live | null>(null);
  const [failed, setFailed] = useState(false);
  const screen = useRef<HTMLPreElement>(null);
  const root = useRef<HTMLElement>(null);
  const stick = useRef(true);
  const working = WORKING.includes(state);
  const lastOutput = events.filter((e) => e.agentId === agent.id && e.type === "step.output").at(-1)?.id ?? 0;

  // Consulta al abrir, cada 1,5 s mientras trabaja y cuando llega salida nueva por el bus de eventos.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`/api/office/agents/${agent.id}/live`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as Live;
        if (!cancelled) {
          setLive(data);
          setFailed(false);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    void load();
    const id = working ? setInterval(load, 1500) : null;
    return () => {
      cancelled = true;
      if (id) clearInterval(id);
    };
  }, [agent.id, working, lastOutput]);

  // Al elegir un agente, la pantalla aparece debajo del plano: se trae a la vista.
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [agent.id]);

  // Desplaza al final mientras escribe, salvo que el usuario haya subido a leer.
  useEffect(() => {
    const el = screen.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [live?.step?.text]);

  const tools = events
    .filter((e) => e.agentId === agent.id && e.type === "tool.called")
    .slice(-6)
    .reverse()
    .map((e) => ({ id: e.id, ...(e.payload as { tool: string; summary?: string; needsApproval: boolean }), at: e.createdAt }));
  const clock = (iso: string) => new Date(iso).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const text = live?.step?.text ?? "";

  return (
    <section ref={root} aria-label={t.title.replace("{name}", agent.name)} className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white" style={{ backgroundColor: agent.appearance.color }} aria-hidden>
            {agent.name.slice(0, 2).toUpperCase()}
            {working && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-surface bg-[#22c55e] motion-safe:animate-pulse" />}
          </span>
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-medium">
              <Terminal aria-hidden className="h-4 w-4 text-muted" />
              {t.title.replace("{name}", agent.name)}
            </h2>
            <p className="truncate text-xs text-muted">
              {states[state]}
              {live?.step && ` · ${t.step}: ${live.step.title}`}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {live?.task && (
            <Link href={`/${lang}/office/teams/${live.task.teamId}/tasks/${live.task.id}`} className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-background">
              {t.openTask} <ArrowRight aria-hidden className="h-3.5 w-3.5" />
            </Link>
          )}
          <button onClick={onClose} aria-label={t.close} className="rounded p-1 text-muted hover:bg-background hover:text-foreground">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
      </div>

      {live?.task && <p className="-mt-1 text-sm">{live.task.title}</p>}

      <div className="grid gap-3 lg:grid-cols-[1fr_16rem]">
        <pre
          ref={screen}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          }}
          aria-live="off"
          className="h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-[#0f172a] p-4 font-mono text-xs leading-relaxed text-[#e2e8f0]"
        >
          {text ? text : <span className="text-[#64748b]">{failed ? t.error : live?.step === null ? t.idle : t.waiting}</span>}
          {working && <span className="ml-0.5 inline-block h-3.5 w-1.5 translate-y-0.5 bg-[#22c55e] motion-safe:animate-pulse" aria-hidden />}
        </pre>
        <div className="flex flex-col gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted">
            <Wrench aria-hidden className="h-3.5 w-3.5" /> {t.tools}
          </h3>
          {tools.length === 0 ? (
            <p className="text-xs text-muted">{t.noTools}</p>
          ) : (
            <ol className="flex flex-col gap-1.5">
              {tools.map((tl) => (
                <li key={tl.id} className="rounded-lg bg-background p-2">
                  <span className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-medium">{tl.tool}</span>
                    <span className="font-mono text-[10px] text-muted">{clock(tl.at)}</span>
                  </span>
                  {tl.summary && <code className="mt-0.5 block truncate font-mono text-[11px] text-muted" title={tl.summary}>{tl.summary}</code>}
                  {tl.needsApproval && <span className="mt-0.5 block text-[10px] text-[#92400e]">{t.needsApproval}</span>}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}
