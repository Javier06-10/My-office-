"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { setFocusAction } from "@/app/[lang]/office/actions";
import { useMemo, useState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { computeLayout } from "@/lib/office/layout";
import type { OfficeSnapshot } from "@/lib/office/snapshot";
import { COMMON_ROOM_ID } from "@/lib/office/layout";
import { OfficeMap } from "./office-map";
import { useOfficeLive } from "./use-office-live";

type Props = {
  lang: Locale;
  snapshot: OfficeSnapshot;
  t: Dictionary["officeView"];
  states: Dictionary["task"]["agentState"];
};

/**
 * Oficina visual: plano animado (PixiJS) + panel del agente seleccionado + vista de lista equivalente
 * (teclado y lectores de pantalla). Se mantiene viva con los eventos de /api/office/events.
 */
export function OfficeView({ lang, snapshot, t, states }: Props) {
  const [view, setView] = useState<"map" | "list">("map");
  const [selected, setSelected] = useState<string | null>(null);
  const router = useRouter();
  const [focusError, setFocusError] = useState(false);
  const { live, visible, meetings, inMeeting, handoff, celebrate, announcement } = useOfficeLive(snapshot, {
    announce: t.announce,
    states,
  });

  const layout = useMemo(
    () =>
      computeLayout({
        departments: snapshot.departments,
        allAgentIds: snapshot.agents.map((a) => a.id),
        commonRoomName: t.commonRoom,
        commonRoomColor: "#ece9e2",
      }),
    [snapshot.departments, snapshot.agents, t.commonRoom],
  );

  const roomOf = (id: string) => {
    const desk = layout.desks.find((d) => d.agentId === id);
    return layout.rooms.find((r) => r.id === desk?.roomId)?.name ?? "";
  };
  const taskOf = (id: string) => {
    const taskId = live[id]?.taskId;
    return taskId ? snapshot.tasks.find((tk) => tk.id === taskId) : undefined;
  };

  if (snapshot.agents.length === 0) return <p className="text-sm text-muted">{t.noAgents}</p>;

  const sel = selected ? snapshot.agents.find((a) => a.id === selected) : undefined;
  const selTask = sel ? taskOf(sel.id) : undefined;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div role="tablist" aria-label={t.map} className="flex gap-1 rounded-lg border border-border bg-surface p-1 text-sm">
          {(["map", "list"] as const).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`rounded-md px-3 py-1 ${view === v ? "bg-foreground text-background" : "text-muted"}`}
            >
              {v === "map" ? t.map : t.list}
            </button>
          ))}
        </div>
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <span className="inline-block h-2 w-2 rounded-full bg-accent" aria-hidden /> {t.live}
        </span>
      </div>

      {view === "map" && <p className="text-xs text-muted">{t.enterHint}</p>}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        {view === "map" ? (
          <div className="h-[70vh] min-h-96 overflow-hidden rounded-xl border border-border bg-surface">
            <OfficeMap
              layout={layout}
              agents={snapshot.agents}
              meetings={meetings}
              states={visible}
              selected={selected}
              onSelect={setSelected}
              handoff={handoff}
              celebrate={celebrate}
              onRoomSelect={(roomId) => {
                if (roomId !== COMMON_ROOM_ID) router.push(`/${lang}/office/rooms/${roomId}`);
              }}
              label={t.mapLabel}
              labels={{ yourTurn: t.yourTurn, planning: t.planning, closing: t.closing }}
            />
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="p-3 font-medium">{t.agent}</th>
                  <th className="p-3 font-medium">{t.room}</th>
                  <th className="p-3 font-medium">{t.state}</th>
                  <th className="p-3 font-medium">{t.task}</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.agents.map((a) => (
                  <tr key={a.id} className="border-t border-border">
                    <td className="p-3">
                      <button onClick={() => setSelected(a.id)} className="font-medium underline-offset-2 hover:underline">
                        {a.name}
                      </button>
                    </td>
                    <td className="p-3 text-muted">{roomOf(a.id)}</td>
                    <td className="p-3">{inMeeting(a.id) ? t.inMeeting : states[visible[a.id]]}</td>
                    <td className="p-3 text-muted">{taskOf(a.id)?.title ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <aside className="rounded-xl border border-border bg-surface p-4 text-sm" aria-live="polite">
          {sel ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold">{sel.name}</h2>
                  <p className="text-xs text-muted">{roomOf(sel.id)}</p>
                </div>
                <button onClick={() => setSelected(null)} className="text-xs text-muted hover:text-foreground">
                  {t.close}
                </button>
              </div>
              <p>
                <span className="text-muted">{t.state}: </span>
                {inMeeting(sel.id) ? t.inMeeting : states[visible[sel.id]]}
                {live[sel.id]?.detail && <span className="text-muted"> ({live[sel.id]?.detail})</span>}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-background p-2">
                <span className="text-xs">
                  <span className="font-medium">{t.focus}:</span> {sel.focus ? t.focusOn : t.focusOff}
                </span>
                <button
                  onClick={async () => {
                    setFocusError(false);
                    const ok = await setFocusAction({ lang, agentId: sel.id, focus: !sel.focus });
                    if (ok) router.refresh();
                    else setFocusError(true);
                  }}
                  className="rounded-md border border-border px-2 py-1 text-xs"
                >
                  {sel.focus ? t.focusDisable : t.focusEnable}
                </button>
                {focusError && (
                  <p role="alert" className="w-full text-xs text-danger">
                    {t.focusError}
                  </p>
                )}
              </div>
              {sel.roles.length > 0 && (
                <p>
                  <span className="text-muted">{t.roles}: </span>
                  {sel.roles.join(", ")}
                </p>
              )}
              <p className="text-xs text-muted">
                {t.model}: {sel.provider} · {sel.model}
              </p>
              {live[sel.id]?.preview && (
                <div>
                  <p className="text-xs text-muted">{t.lastOutput}</p>
                  <p className="mt-1 rounded-md bg-background p-2 text-xs">{live[sel.id]?.preview}</p>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Link href={`/${lang}/office/agents/${sel.id}`} className="rounded-md border border-border px-3 py-1.5">
                  {t.openChat}
                </Link>
                {selTask && (
                  <Link
                    href={`/${lang}/office/teams/${selTask.teamId}/tasks/${selTask.id}`}
                    className="rounded-md bg-accent px-3 py-1.5 text-accent-foreground"
                  >
                    {t.openTask}
                  </Link>
                )}
              </div>
            </div>
          ) : (
            <p className="text-muted">{t.selectHint}</p>
          )}
        </aside>
      </div>
    </div>
  );
}
