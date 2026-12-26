import { Check, Crown, RotateCcw } from "lucide-react";
import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { PresidentAction, TaskStatus } from "@/lib/office/events";
import type { TaskDirection } from "@/lib/office/teams";
import { formatUsdFromMicros } from "@/lib/usage/pricing";
import { acceptDeliveryAction, retryTaskAction } from "../../../actions";

/** Lo que decidió la Presidencia, el gasto de la tarea y las subtareas repartidas entre equipos. */
export function DirectionPanel({ lang, data, t, statusLabels }: { lang: Locale; data: TaskDirection; t: Dictionary["direction"]; statusLabels: Record<TaskStatus, string> }) {
  const { budget, decisions, acceptance, skills, children } = data;
  if (!data.managed && !children.length && !budget?.spentMicros) return null;
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Crown aria-hidden className="h-4 w-4 text-accent" /> {data.managed ? t.panelTitle : t.spendTitle}
        </h2>
        {budget && (
          <span className="text-xs text-muted">
            {t.spent}: {formatUsdFromMicros(budget.spentMicros)}
            {budget.limitMicros !== null && ` / ${formatUsdFromMicros(budget.limitMicros)}`}
          </span>
        )}
      </div>
      {decisions.length > 0 && (
        <ol className="flex flex-col gap-2 text-sm">
          {decisions.map((d) => (
            <li key={d.id}>
              <span className="font-medium">{t.actions[d.action as PresidentAction] ?? d.action}.</span> <span className="text-muted">{d.reason}</span>
            </li>
          ))}
        </ol>
      )}
      {acceptance.length > 0 && (
        <div className="text-sm">
          <h3 className="mb-1 text-xs font-medium text-muted">{t.acceptance}</h3>
          <ul className="list-disc pl-5">
            {acceptance.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      )}
      {skills.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {t.lent}:
          {skills.map((s) => (
            <code key={s} className="rounded border border-border px-1.5 py-0.5 font-mono">
              {s}
            </code>
          ))}
        </p>
      )}
      {children.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-medium text-muted">{t.subtasks}</h3>
          <ul className="flex flex-col gap-2">
            {children.map((c) => (
              <li key={c.id}>
                <Link href={`/${lang}/office/teams/${c.teamId}/tasks/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:border-accent">
                  <span>
                    {c.title} <span className="text-muted">· {c.teamName}</span>
                  </span>
                  <StatusBadge status={c.status} label={statusLabels[c.status as TaskStatus] ?? c.status} />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Tarea parada a la espera del usuario: por qué y qué puede hacer. */
export function AttentionPanel({
  lang,
  teamId,
  task,
  canRaiseBudget,
  t,
}: {
  lang: Locale;
  teamId: string;
  task: { id: string; error: string | null; pauseReason: string | null; budgetMicros: number | null };
  canRaiseBudget: boolean;
  t: Dictionary["direction"];
}) {
  const hidden = (
    <>
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="teamId" value={teamId} />
      <input type="hidden" name="taskId" value={task.id} />
    </>
  );
  const budget = task.pauseReason === "budget";
  const delivery = task.pauseReason === "delivery";
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-danger/40 bg-surface p-4">
      <h2 className="font-medium">{budget ? t.pausedBudget : delivery ? t.pausedDelivery : t.pausedStuck}</h2>
      {task.error && (
        <p role="alert" className="text-sm">
          {task.error}
        </p>
      )}
      {delivery && (
        <form action={acceptDeliveryAction}>
          {hidden}
          <button type="submit" className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground">
            <Check aria-hidden className="h-4 w-4" /> {t.accept}
          </button>
        </form>
      )}
      {budget && !canRaiseBudget ? (
        <p className="text-sm text-muted">{t.askAdmin}</p>
      ) : (
        <form action={retryTaskAction} className="flex flex-col gap-2">
          {hidden}
          {budget && (
            <label className="flex max-w-48 flex-col gap-1 text-sm">
              {t.addBudget}
              <input name="extraUsd" type="number" inputMode="decimal" min={0.01} max={1000} step="0.01" defaultValue={2} required className="rounded-md border border-border bg-background px-3 py-2" />
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm">
            {t.note}
            <textarea name="note" rows={2} maxLength={1500} placeholder={t.notePlaceholder} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm" />
          </label>
          <div>
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-md border border-border px-4 py-2 text-sm font-medium">
              <RotateCcw aria-hidden className="h-4 w-4" /> {delivery ? t.requestFix : t.resume}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
