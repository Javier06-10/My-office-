"use client";

import { ArrowRight, ArrowUp, CheckCircle2, Crown, Gavel, Loader2, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/markdown";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { MeetingView } from "@/lib/board";
import { cancelMeetingAction, decideMeetingAction, sendMeetingMessageAction } from "../actions";

type View = NonNullable<MeetingView>;
type DraftTask = { teamId: string; title: string; brief: string; include: boolean };

const initials = (n: string) => n.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

/**
 * Sala de la junta: la conversación en vivo (se consulta cada segundo y medio mientras está en curso), quién
 * tiene la palabra, intervenir en cualquier momento y, al final, decidir: acta y tareas para los equipos.
 */
export function MeetingRoom({ lang, initial, t, md }: { lang: Locale; initial: View; t: Dictionary["meetings"]; md: Dictionary["chat"] }) {
  const [view, setView] = useState<View>(initial);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const m = view.meeting;
  const live = m.status === "running";

  async function refresh() {
    const res = await fetch(`/api/meetings/${m.id}`, { cache: "no-store" });
    if (res.ok) setView((await res.json()) as View);
  }

  // Mientras la junta está en curso, se consulta su estado; al esperar la decisión o cerrarse, se para.
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => void refresh(), 1500);
    return () => clearInterval(id);
    // refresh solo depende del id de la junta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, m.id]);

  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [view.messages]);

  const person = (id: string | null) => (id ? view.people[id] : undefined) ?? { name: "—", color: "#94a3b8" };
  const teamName = (id: string | null) => view.teams.find((x) => x.id === id)?.name;
  const speaking = view.messages.find((x) => x.status === "streaming");
  const attendees = [...new Set(view.teams.flatMap((x) => x.members))];
  const mdLabels = { copy: md.copy, copied: md.copied, preview: md.preview, hidePreview: md.hidePreview };

  async function send() {
    const clean = text.trim();
    if (!clean || sending) return;
    setSending(true);
    stick.current = true;
    const ok = await sendMeetingMessageAction({ meetingId: m.id, text: clean });
    setSending(false);
    if (ok) {
      setText("");
      await refresh();
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Cabecera: tema, estado y asistentes */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-3xl">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Gavel aria-hidden className="h-6 w-6 shrink-0 text-accent" />
            {m.title}
          </h1>
          <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm text-muted">{m.brief}</p>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill status={m.status} t={t} />
          {(m.status === "running" || m.status === "awaiting_decision") && (
            <button
              type="button"
              onClick={async () => {
                if (!window.confirm(t.cancelConfirm)) return;
                await cancelMeetingAction(m.id);
                await refresh();
              }}
              className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs text-muted hover:text-danger"
            >
              <X aria-hidden className="h-3.5 w-3.5" /> {t.cancel}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-4 py-2.5">
        <span className="text-xs font-medium text-muted">{t.attendees}</span>
        {m.presidentAgentId && (
          <span className="flex items-center gap-1.5 rounded-full bg-[#fef3c7] py-0.5 pl-0.5 pr-2.5 text-xs text-[#92400e]">
            <Avatar name={person(m.presidentAgentId).name} color={person(m.presidentAgentId).color} />
            <Crown aria-hidden className="h-3 w-3" /> {person(m.presidentAgentId).name}
          </span>
        )}
        {attendees.map((id) => (
          <span key={id} className={`flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5 text-xs ${speaking?.agentId === id ? "bg-accent/10 ring-1 ring-accent" : "bg-background"}`}>
            <Avatar name={person(id).name} color={person(id).color} />
            {person(id).name}
          </span>
        ))}
      </div>

      {/* Conversación */}
      <div className="flex flex-col overflow-hidden rounded-2xl border border-border bg-surface">
        {live && (
          <p className="flex items-center gap-2 border-b border-border bg-background/60 px-5 py-2 text-xs text-muted" aria-live="polite">
            <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin text-accent" />
            {speaking ? t.speaking.replace("{name}", person(speaking.agentId).name) : t.waitingTurn}
          </p>
        )}
        <div
          ref={listRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          className="flex max-h-[60vh] min-h-72 flex-col gap-4 overflow-y-auto p-5"
        >
          {view.messages.map((x) => {
            const mine = x.role === "user";
            const p = person(x.agentId);
            const president = x.role === "president";
            return (
              <div key={x.id} className={`flex gap-3 ${mine ? "flex-row-reverse" : ""}`}>
                {!mine && <Avatar name={p.name} color={p.color} size="md" />}
                <div className={`flex min-w-0 max-w-[85%] flex-col gap-1 ${mine ? "items-end" : "items-start"}`}>
                  <span className="flex items-center gap-1.5 text-[11px] text-muted">
                    {president && <Crown aria-hidden className="h-3 w-3 text-[#d97706]" />}
                    <span className="font-medium text-foreground">{mine ? t.you : p.name}</span>
                    {teamName(x.teamId) && <span>· {teamName(x.teamId)}</span>}
                    <span>· {t.phase[x.phase as keyof Dictionary["meetings"]["phase"]] ?? x.phase}</span>
                  </span>
                  <div
                    className={`rounded-2xl px-4 py-2.5 text-sm ${
                      mine
                        ? "rounded-tr-sm bg-accent text-accent-foreground"
                        : president
                          ? "rounded-tl-sm border border-[#fde68a] bg-[#fffbeb]"
                          : x.status === "failed"
                            ? "rounded-tl-sm border border-[#fecaca] bg-[#fef2f2]"
                            : "rounded-tl-sm bg-background"
                    }`}
                  >
                    {mine ? <p className="whitespace-pre-wrap">{x.content}</p> : x.content ? <Markdown text={x.content} labels={mdLabels} /> : null}
                    {x.status === "streaming" && <span className="ml-0.5 inline-block h-3.5 w-1.5 translate-y-0.5 bg-accent motion-safe:animate-pulse" aria-hidden />}
                    {x.status === "failed" && <p className="text-xs text-[#991b1b]">{t.failedMessage}</p>}
                  </div>
                </div>
              </div>
            );
          })}
          {m.status === "failed" && <p className="text-sm text-danger">{m.error ?? t.failed}</p>}
        </div>

        {(m.status === "running" || m.status === "awaiting_decision") && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            className="border-t border-border p-3"
          >
            <div className="flex items-end gap-2 rounded-xl border border-border bg-background p-2 focus-within:ring-2 focus-within:ring-accent">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={1}
                maxLength={4000}
                aria-label={t.writePlaceholder}
                placeholder={t.writePlaceholder}
                className="max-h-40 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none"
              />
              <button type="submit" disabled={!text.trim() || sending} aria-label={t.send} className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-accent-foreground disabled:opacity-40">
                {sending ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <ArrowUp aria-hidden className="h-4 w-4" />}
              </button>
            </div>
            {live && <p className="mt-1.5 px-1 text-[11px] text-muted">{t.runningHint}</p>}
          </form>
        )}
      </div>

      {m.status === "awaiting_decision" && <DecisionPanel lang={lang} view={view} t={t} onDone={refresh} />}
      {m.status === "closed" && <Minutes lang={lang} view={view} t={t} />}
    </div>
  );
}

function Avatar({ name, color, size = "sm" }: { name: string; color: string; size?: "sm" | "md" }) {
  const box = size === "md" ? "h-8 w-8 text-[11px]" : "h-6 w-6 text-[9px]";
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${box}`} style={{ backgroundColor: color }} aria-hidden>
      {initials(name)}
    </span>
  );
}

function StatusPill({ status, t }: { status: string; t: Dictionary["meetings"] }) {
  const tone: Record<string, string> = {
    running: "border-[#bfdbfe] bg-[#eff6ff] text-[#1e40af]",
    awaiting_decision: "border-[#fde68a] bg-[#fffbeb] text-[#92400e]",
    closed: "border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]",
    failed: "border-[#fecaca] bg-[#fef2f2] text-[#991b1b]",
  };
  return (
    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${tone[status] ?? "border-border bg-background text-muted"}`}>
      {t.status[status as keyof Dictionary["meetings"]["status"]] ?? status}
    </span>
  );
}

/** Tu decisión: la recomendación, el texto del acta y las tareas para los equipos (editables). */
function DecisionPanel({ lang, view, t, onDone }: { lang: Locale; view: View; t: Dictionary["meetings"]; onDone: () => Promise<void> }) {
  const m = view.meeting;
  const [decision, setDecision] = useState(m.recommendation ?? "");
  const [tasks, setTasks] = useState<DraftTask[]>(m.proposals.map((p) => ({ ...p, include: true })));
  const [state, setState] = useState<"idle" | "saving" | "error" | "budget">("idle");
  const field = "w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent";
  const included = tasks.filter((x) => x.include && x.title.trim() && x.brief.trim());
  const update = (i: number, patch: Partial<DraftTask>) => setTasks((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function approve() {
    setState("saving");
    const res = await decideMeetingAction({
      lang,
      meetingId: m.id,
      decision: decision.trim() || t.decided,
      tasks: included.map(({ teamId, title, brief }) => ({ teamId, title, brief })),
    });
    if (res.ok) await onDone();
    else setState(res.budget ? "budget" : "error");
  }

  return (
    <section className="flex flex-col gap-4 rounded-2xl border-2 border-[#fde68a] bg-surface p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <CheckCircle2 aria-hidden className="h-5 w-5 text-[#d97706]" /> {t.decisionTitle}
      </h2>
      {m.recommendation && (
        <p className="rounded-lg bg-[#fffbeb] px-3 py-2 text-sm">
          <span className="font-medium">{t.recommendation}:</span> {m.recommendation}
        </p>
      )}
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t.decisionLabel}
        <textarea value={decision} onChange={(e) => setDecision(e.target.value)} rows={3} maxLength={4000} className={`${field} font-normal`} />
      </label>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t.proposedTasks}</h3>
        {tasks.length === 0 && <p className="text-xs text-muted">{t.noProposals}</p>}
        {tasks.map((x, i) => (
          <div key={i} className={`flex flex-col gap-2 rounded-xl border p-3 ${x.include ? "border-border" : "border-dashed border-border opacity-60"}`}>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs font-medium">
                <input type="checkbox" checked={x.include} onChange={(e) => update(i, { include: e.target.checked })} /> {t.include}
              </label>
              <select value={x.teamId} onChange={(e) => update(i, { teamId: e.target.value })} aria-label={t.taskTeam} className={`${field} w-auto`}>
                {view.teams.map((tm) => (
                  <option key={tm.id} value={tm.id}>
                    {tm.name}
                  </option>
                ))}
              </select>
              <input value={x.title} onChange={(e) => update(i, { title: e.target.value })} maxLength={120} aria-label={t.taskTitle} placeholder={t.taskTitle} className={`${field} min-w-48 flex-1`} />
              <button type="button" onClick={() => setTasks((all) => all.filter((_, j) => j !== i))} aria-label="✕" className="rounded p-1 text-muted hover:text-danger">
                <Trash2 aria-hidden className="h-4 w-4" />
              </button>
            </div>
            <textarea value={x.brief} onChange={(e) => update(i, { brief: e.target.value })} rows={3} maxLength={20_000} aria-label={t.taskBrief} placeholder={t.taskBrief} className={field} />
          </div>
        ))}
        {view.teams.length > 0 && (
          <button
            type="button"
            onClick={() => setTasks((all) => [...all, { teamId: view.teams[0].id, title: "", brief: "", include: true }])}
            className="inline-flex items-center gap-1.5 self-start rounded-md border border-dashed border-border px-3 py-1.5 text-xs hover:border-accent hover:text-accent"
          >
            <Plus aria-hidden className="h-3.5 w-3.5" /> {t.addTask}
          </button>
        )}
      </div>

      {(state === "error" || state === "budget") && (
        <p role="alert" className="text-sm text-danger">
          {state === "budget" ? t.decideBudget : t.decideError}
        </p>
      )}
      <button
        type="button"
        onClick={approve}
        disabled={state === "saving"}
        className="inline-flex items-center gap-2 self-start rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground disabled:opacity-50"
      >
        {state === "saving" && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
        {state === "saving"
          ? t.deciding
          : included.length === 0
            ? t.approveNoTasks
            : included.length === 1
              ? t.approveOne
              : t.approve.replace("{n}", String(included.length))}
      </button>
    </section>
  );
}

/** Acta de una junta cerrada: decisión y tareas creadas. */
function Minutes({ lang, view, t }: { lang: Locale; view: View; t: Dictionary["meetings"] }) {
  const m = view.meeting;
  return (
    <section className="flex flex-col gap-3 rounded-2xl border-2 border-[#bbf7d0] bg-surface p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <CheckCircle2 aria-hidden className="h-5 w-5 text-[#16a34a]" /> {t.minutes}
      </h2>
      <div>
        <p className="text-xs font-medium text-muted">{t.decided}</p>
        <p className="whitespace-pre-wrap text-sm">{m.decision}</p>
      </div>
      {m.createdTasks.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-muted">{t.tasksCreated}</p>
          {m.createdTasks.map((x) => (
            <Link
              key={x.taskId}
              href={`/${lang}/office/teams/${x.teamId}/tasks/${x.taskId}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:border-accent"
            >
              <span className="min-w-0 truncate">
                <span className="font-medium">{x.title}</span>
                <span className="text-muted"> · {view.teams.find((tm) => tm.id === x.teamId)?.name}</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs text-accent">
                {t.viewTask} <ArrowRight aria-hidden className="h-3.5 w-3.5" />
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
