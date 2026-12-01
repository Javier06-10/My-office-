"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { approvePlanAction, setTeamAutonomyAction } from "@/app/[lang]/office/teams/actions";
import { StepApprovals } from "@/app/[lang]/office/teams/[teamId]/tasks/[taskId]/live";
import { StatusBadge } from "@/components/status-badge";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { AgentState, OfficeEvent, TaskStatus } from "@/lib/office/events";
import { computeLayout } from "@/lib/office/layout";
import type { RoomData } from "@/lib/office/room";
import type { OfficeSnapshot } from "@/lib/office/snapshot";
import { AgentMonitor } from "./agent-monitor";
import { detailText } from "@/lib/office/details";
import { OfficeMap } from "./office-map";
import { useOfficeLive } from "./use-office-live";

type Props = {
  lang: Locale;
  snapshot: OfficeSnapshot;
  room: RoomData;
  dict: Dictionary;
};

/**
 * "Dentro" de una sala: plano grande y detallado, qué hace cada agente, aprobaciones pendientes con sus
 * botones, actividad en vivo y el modo autónomo de cada equipo. Los datos del servidor se refrescan solos
 * cuando cambia un paso o una tarea (sin reconstruir el plano).
 */
export function RoomView({ lang, snapshot, room, dict }: Props) {
  const t = dict.room;
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null);
  const [autonomyError, setAutonomyError] = useState(false);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const roomAgentIds = useMemo(
    () => snapshot.departments.find((d) => d.id === room.department.id)?.agentIds ?? [],
    [snapshot.departments, room.department.id],
  );
  const agents = useMemo(() => snapshot.agents.filter((a) => roomAgentIds.includes(a.id)), [snapshot.agents, roomAgentIds]);

  const { live, visible, meetings, inMeeting, handoff, celebrate, announcement, events } = useOfficeLive(snapshot, {
    announce: dict.officeView.announce,
    states: dict.task.agentState,
    onEvent: (e: OfficeEvent) => {
      // Cambios de paso o tarea: refresca aprobaciones y "en qué trabaja" (agrupando ráfagas).
      if ((e.type === "step.status" || e.type === "task.status") && !refreshTimer.current) {
        refreshTimer.current = setTimeout(() => {
          refreshTimer.current = null;
          router.refresh();
        }, 600);
      }
    },
  });

  const layout = useMemo(() => {
    const dep = snapshot.departments.find((d) => d.id === room.department.id);
    return computeLayout({
      departments: dep ? [dep] : [],
      allAgentIds: roomAgentIds,
      commonRoomName: dict.officeView.commonRoom,
      commonRoomColor: "#ece9e2",
    });
  }, [snapshot.departments, room.department.id, roomAgentIds, dict.officeView.commonRoom]);

  const name = (id: string | null) => snapshot.agents.find((a) => a.id === id)?.name ?? "—";
  const roomEvents = events.filter((e) => e.agentId && roomAgentIds.includes(e.agentId)).slice(-25).reverse();
  const describe = (e: OfficeEvent): string | null => {
    const T = dict.task;
    if (e.type === "agent.state") {
      const p = e.payload as { state: AgentState; detail?: string };
      const d = detailText(p.detail, { reasoning: T.reasoning });
      return `${name(e.agentId)}: ${T.agentState[p.state]}${d ? ` (${d})` : ""}`;
    }
    if (e.type === "handoff") return `${name(e.agentId)} ${T.events.handoff} ${name((e.payload as { toAgentId: string }).toAgentId)}`;
    if (e.type === "tool.called") return `${name(e.agentId)} ${T.events.tool} ${(e.payload as { tool: string }).tool}`;
    if (e.type === "step.output") return `${name(e.agentId)}: «${(e.payload as { preview: string }).preview}»`;
    return null;
  };
  const pending = room.planApprovals.length + room.toolApprovals.length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={`/${lang}/office`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
            <ArrowLeft aria-hidden className="h-4 w-4" /> {t.back}
          </Link>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">{room.department.name}</h1>
        </div>
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <span className="inline-block h-2 w-2 rounded-full bg-accent" aria-hidden /> {dict.officeView.live}
        </span>
      </div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-4">
          <div className="h-[62vh] min-h-96 overflow-hidden rounded-xl border border-border bg-surface">
            {agents.length > 0 ? (
              <OfficeMap
                layout={layout}
                agents={agents}
                meetings={meetings}
                states={visible}
                selected={selected}
                onSelect={setSelected}
                handoff={handoff}
                celebrate={celebrate}
                label={dict.officeView.mapLabel}
                labels={{ yourTurn: dict.officeView.yourTurn, planning: dict.officeView.planning, closing: dict.officeView.closing }}
                detailed
                maxScale={2.2}
              />
            ) : (
              <p className="p-6 text-sm text-muted">{dict.officeView.noAgents}</p>
            )}
          </div>

          {/* Pantalla en vivo del agente seleccionado */}
          {selected && agents.some((a) => a.id === selected) && (
            <AgentMonitor
              key={selected}
              lang={lang}
              agent={agents.find((a) => a.id === selected)!}
              state={visible[selected]}
              detail={live[selected]?.detail}
              events={events}
              onClose={() => setSelected(null)}
              t={dict.monitor}
              states={dict.task.agentState}
              reasoningLabel={dict.task.reasoning}
              filesT={dict.files}
              chatT={dict.chat}
              proposalT={dict.taskProposal}
            />
          )}

          {/* Quién hace qué */}
          <section aria-label={t.agents} className="flex flex-col gap-2">
            <h2 className="flex flex-wrap items-baseline justify-between gap-2 text-sm font-medium uppercase tracking-wide text-muted">
              {t.agents}
              {!selected && <span className="text-xs font-normal normal-case tracking-normal">{dict.monitor.hint}</span>}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {agents.map((a) => {
                const work = room.work.find((w) => w.agentId === a.id);
                const st = visible[a.id];
                return (
                  <li key={a.id}>
                    <button
                      onClick={() => setSelected(a.id)}
                      aria-pressed={selected === a.id}
                      className={`flex h-full w-full flex-col gap-1 rounded-xl border bg-surface p-3 text-left text-sm ${
                        selected === a.id ? "border-accent" : "border-border"
                      }`}
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: a.appearance.color }} aria-hidden />
                        {a.name}
                        {a.focus && <span className="rounded bg-[#fee2e2] px-1.5 text-[10px] text-[#991b1b]">{dict.officeView.focus}</span>}
                      </span>
                      <span className="text-xs text-muted">
                        {inMeeting(a.id) ? dict.officeView.inMeeting : st === "idle" ? t.idle : dict.task.agentState[st]}
                      </span>
                      {work && (
                        <span className="text-xs">
                          {t.workingOn} <strong>{work.taskTitle}</strong> · {t.step}: {work.stepTitle}
                        </span>
                      )}
                      {live[a.id]?.preview && (
                        <span className="line-clamp-2 rounded-md bg-background p-1.5 text-xs text-muted">{live[a.id]?.preview}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        <aside className="flex flex-col gap-4">
          {/* Modo autónomo por equipo */}
          {room.teams.length === 0 && <p className="text-sm text-muted">{t.noTeams}</p>}
          {room.teams.map((tm) => (
            <section key={tm.id} className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4 text-sm">
              <Link href={`/${lang}/office/teams/${tm.id}`} className="font-medium hover:underline">
                {tm.name}
              </Link>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={tm.autonomous}
                  onChange={async (e) => {
                    setAutonomyError(false);
                    const ok = await setTeamAutonomyAction({ lang, teamId: tm.id, autonomous: e.target.checked, autoApproveTools: false });
                    if (ok) router.refresh();
                    else setAutonomyError(true);
                  }}
                />
                <span>
                  <span className="font-medium">{t.autonomous}</span>
                  <span className="block text-xs text-muted">{t.autonomousHint}</span>
                </span>
              </label>
              {tm.autonomous && (
                <label className="flex items-start gap-2 rounded-md bg-[#fff7ed] p-2 text-xs">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={tm.autoApproveTools}
                    onChange={async (e) => {
                      setAutonomyError(false);
                      const ok = await setTeamAutonomyAction({ lang, teamId: tm.id, autonomous: true, autoApproveTools: e.target.checked });
                      if (ok) router.refresh();
                      else setAutonomyError(true);
                    }}
                  />
                  <span>
                    {t.autoTools}
                    <span className="block text-[#9a3412]">{t.autoToolsWarning}</span>
                  </span>
                </label>
              )}
            </section>
          ))}
          {autonomyError && (
            <p role="alert" className="text-sm text-danger">
              {t.autonomyError}
            </p>
          )}

          {/* Aprobaciones pendientes */}
          <section className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4 text-sm" aria-live="polite">
            <h2 className="flex items-center justify-between font-medium">
              {t.approvals}
              {pending > 0 && <span className="rounded-full bg-[#f59e0b] px-2 text-xs text-white">{pending}</span>}
            </h2>
            {pending === 0 && <p className="text-xs text-muted">{t.noApprovals}</p>}
            {room.planApprovals.map((p) => (
              <form key={p.id} action={approvePlanAction} className="flex flex-col gap-1 rounded-md bg-background p-2">
                <input type="hidden" name="lang" value={lang} />
                <input type="hidden" name="teamId" value={p.teamId} />
                <input type="hidden" name="taskId" value={p.id} />
                <span className="text-xs text-muted">{t.planApproval}</span>
                <Link href={`/${lang}/office/teams/${p.teamId}/tasks/${p.id}`} className="font-medium hover:underline">
                  {p.title}
                </Link>
                <button type="submit" className="mt-1 self-start rounded-md bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
                  {t.approvePlan}
                </button>
              </form>
            ))}
            {room.toolApprovals.map((a) => (
              <div key={a.stepId} className="rounded-md bg-background p-2">
                <span className="text-xs text-muted">
                  {name(a.agentId)} · {t.toolApproval}
                </span>
                <Link href={`/${lang}/office/teams/${a.teamId}/tasks/${a.taskId}`} className="block font-medium hover:underline">
                  {a.taskTitle} — {a.stepTitle}
                </Link>
                <StepApprovals stepId={a.stepId} message={a.message} t={dict.chat.tools} />
              </div>
            ))}
          </section>

          {/* Tareas recientes */}
          {room.recentTasks.length > 0 && (
            <section className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4 text-sm">
              <h2 className="font-medium">{t.recent}</h2>
              <ul className="flex flex-col gap-1">
                {room.recentTasks.map((tk) => (
                  <li key={tk.id} className="flex items-center justify-between gap-2">
                    <Link href={`/${lang}/office/teams/${tk.teamId}/tasks/${tk.id}`} className="truncate hover:underline">
                      {tk.title}
                    </Link>
                    <StatusBadge status={tk.status} label={dict.task.status[tk.status as TaskStatus] ?? tk.status} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Actividad en vivo */}
          <section className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4 text-sm">
            <h2 className="font-medium">{t.activity}</h2>
            {roomEvents.length === 0 && <p className="text-xs text-muted">{t.noActivity}</p>}
            <ol className="flex max-h-64 flex-col gap-1 overflow-y-auto text-xs text-muted">
              {roomEvents.map((e) => {
                const line = describe(e);
                return line ? <li key={e.id}>{line}</li> : null;
              })}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
