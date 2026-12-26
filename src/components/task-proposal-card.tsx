"use client";

import { ArrowRight, ClipboardList, Loader2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { chatTeamsAction, createTaskFromChatAction } from "@/app/[lang]/office/actions";
import type { Dictionary } from "@/i18n/dictionaries/es";

export type ProposalView = { title: string; brief: string; teamId: string | null; teamName: string | null; reason: string };
type Team = { id: string; name: string; category: string };

// Los equipos se piden una vez por página y se comparten entre tarjetas.
let teamsPromise: Promise<Team[]> | null = null;
function loadTeams() {
  teamsPromise ??= chatTeamsAction().catch(() => {
    teamsPromise = null;
    return [];
  });
  return teamsPromise;
}

/**
 * Propuesta de convertir una conversación en tarea para un equipo: título, encargo y equipo editables; al
 * confirmar se crea la tarea y queda el enlace. Si viene del agente (`storageKey`), se recuerda que ya se creó
 * para no duplicarla al volver a la conversación.
 */
export function TaskProposalCard({
  proposal,
  lang,
  t,
  storageKey,
  onClose,
}: {
  proposal: ProposalView;
  lang: string;
  t: Dictionary["taskProposal"];
  storageKey?: string;
  onClose?: () => void;
}) {
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [title, setTitle] = useState(proposal.title);
  const [brief, setBrief] = useState(proposal.brief);
  const [teamId, setTeamId] = useState(proposal.teamId ?? "");
  const [state, setState] = useState<"idle" | "creating" | "error" | "no_members" | "budget">("idle");
  const [created, setCreated] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    // Tras montar (no en el render: evitaría un desajuste con el HTML del servidor) se recuerda si ya se creó.
    void loadTeams().then((list) => {
      if (!alive) return;
      setTeams(list);
      if (storageKey) setCreated(window.localStorage.getItem(`myoficina:proposal:${storageKey}`));
    });
    return () => {
      alive = false;
    };
  }, [storageKey]);

  const team = teams?.find((x) => x.id === teamId);
  const field = "w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent";

  async function create() {
    if (!teamId || !title.trim() || !brief.trim()) return;
    setState("creating");
    const res = await createTaskFromChatAction({ lang, teamId, title, brief });
    if (res.ok) {
      setCreated(res.url);
      if (storageKey) window.localStorage.setItem(`myoficina:proposal:${storageKey}`, res.url);
      setState("idle");
    } else setState(res.error === "no_members" || res.error === "budget" ? res.error : "error");
  }

  return (
    <div className="my-1 flex w-full min-w-0 flex-col gap-2.5 rounded-xl border border-accent/40 bg-surface p-3 text-sm text-foreground shadow-sm sm:min-w-[22rem]">
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-2 font-medium">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent/10 text-accent">
            <ClipboardList aria-hidden className="h-4 w-4" />
          </span>
          {t.title}
        </p>
        {onClose && (
          <button type="button" onClick={onClose} aria-label={t.close} className="rounded p-1 text-muted hover:bg-background">
            <X aria-hidden className="h-4 w-4" />
          </button>
        )}
      </div>
      {proposal.reason && <p className="text-xs text-muted">{proposal.reason}</p>}

      {created ? (
        <p className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f0fdf4] px-3 py-2 text-xs text-[#166534]">
          {t.created}
          <Link href={created} className="inline-flex items-center gap-1 font-medium underline">
            {t.viewTask} <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </Link>
        </p>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            {t.taskTitle}
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className={`${field} text-foreground`} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            <span className="flex items-center justify-between">
              {t.brief}
              <button type="button" onClick={() => setOpen((o) => !o)} className="font-normal underline">
                {open ? t.collapse : t.expand}
              </button>
            </span>
            <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={open ? 12 : 4} maxLength={20_000} className={`${field} text-foreground`} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            {t.team}
            <select value={teamId} onChange={(e) => setTeamId(e.target.value)} className={`${field} text-foreground`}>
              <option value="">{teams === null ? t.loadingTeams : t.pickTeam}</option>
              {teams?.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                  {x.id === proposal.teamId ? ` · ${t.recommended}` : ""}
                </option>
              ))}
            </select>
          </label>
          {teams?.length === 0 && <p className="text-xs text-muted">{t.noTeams}</p>}
          {(state === "error" || state === "no_members" || state === "budget") && (
            <p role="alert" className="text-xs text-danger">
              {state === "no_members" ? t.noMembers : state === "budget" ? t.budget : t.error}
            </p>
          )}
          <button
            type="button"
            onClick={create}
            disabled={!teamId || state === "creating" || !title.trim() || !brief.trim()}
            className="inline-flex items-center justify-center gap-1.5 self-start rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground disabled:opacity-50"
          >
            {state === "creating" && <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />}
            {team ? t.createIn.replace("{team}", team.name) : t.create}
          </button>
        </>
      )}
    </div>
  );
}
