"use client";

import { Crown } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { saveTeamDirectionAction, saveTeamSkillsAction, type FormState } from "../actions";
import { field, primaryButton, StatusLine } from "../forms";

const initial: FormState = { status: "idle" };

/** Quién dirige las tareas del equipo, cuántas lleva a la vez y cuánto puede gastar cada una. */
export function DirectionForm({
  lang,
  teamId,
  presidentName,
  current,
  t,
  tm,
}: {
  lang: Locale;
  teamId: string;
  presidentName: string | null;
  current: { managed: boolean; maxActiveTasks: number; budgetUsd: number | null };
  t: Dictionary["direction"];
  tm: Dictionary["teams"];
}) {
  const [state, action, pending] = useActionState(saveTeamDirectionAction, initial);
  return (
    <form action={action} className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5">
      <h2 className="flex items-center gap-2 font-medium">
        <Crown aria-hidden className="h-4 w-4 text-accent" /> {t.title}
      </h2>
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="teamId" value={teamId} />
      <label className="flex items-start gap-3 text-sm">
        <input key={String(current.managed)} type="checkbox" name="managed" defaultChecked={current.managed} className="mt-1" />
        <span>
          <span className="font-medium">{t.managed}</span>
          <span className="block text-muted">{t.managedHint}</span>
        </span>
      </label>
      {presidentName ? (
        <p className="text-xs text-muted">{t.presidentIs.replace("{name}", presidentName)}</p>
      ) : (
        <p className="text-xs text-danger">
          {t.noPresident}{" "}
          <Link href={`/${lang}/office/meetings`} className="underline">
            {t.namePresident}
          </Link>
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          {t.maxActive}
          <input key={`m-${current.maxActiveTasks}`} name="maxActiveTasks" type="number" min={1} max={10} required defaultValue={current.maxActiveTasks} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t.taskBudget}
          <input key={`b-${current.budgetUsd}`} name="budgetUsd" type="number" inputMode="decimal" min={0.01} max={1000} step="0.01" defaultValue={current.budgetUsd ?? ""} placeholder={t.noBudget} className={field} />
        </label>
      </div>
      <p className="text-xs text-muted">{t.limitsHint}</p>
      <div>
        <button type="submit" disabled={pending} className={primaryButton}>
          {t.save}
        </button>
      </div>
      <StatusLine state={state} t={tm} />
    </form>
  );
}

export function TeamSkillsForm({
  lang,
  teamId,
  skills,
  t,
  tm,
}: {
  lang: Locale;
  teamId: string;
  skills: { id: string; name: string; description: string; checked: boolean }[];
  t: Dictionary["direction"];
  tm: Dictionary["teams"];
}) {
  const [state, action, pending] = useActionState(saveTeamSkillsAction, initial);
  return (
    <form action={action} className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5">
      <h2 className="font-medium">{t.skillsTitle}</h2>
      <p className="text-xs text-muted">{t.skillsHint}</p>
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="teamId" value={teamId} />
      {skills.length === 0 && <p className="text-sm text-muted">{t.noSkills}</p>}
      <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
        {skills.map((s) => (
          <label key={`${s.id}-${s.checked}`} className="flex items-start gap-3 text-sm">
            <input type="checkbox" name="skillIds" value={s.id} defaultChecked={s.checked} className="mt-1" />
            <span className="min-w-0">
              <span className="break-words font-mono font-medium">{s.name}</span>
              <span className="line-clamp-2 text-muted">{s.description}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {skills.length > 0 && (
          <button type="submit" disabled={pending} className={primaryButton}>
            {t.save}
          </button>
        )}
        <Link href={`/${lang}/office/settings/skills`} className="text-sm text-muted underline">
          {t.library}
        </Link>
      </div>
      <StatusLine state={state} t={tm} />
    </form>
  );
}
