"use client";

import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { MAX_LIMIT_TOKENS, MAX_LIMIT_USD } from "@/lib/usage/budget-rules";
import { saveBudgetAction, type BudgetFormState } from "./actions";

const field =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent";

/** Límites mensuales de la organización. Vacío = sin límite. */
export function BudgetForm({
  lang,
  limitUsd,
  tokenLimit,
  alertPercent,
  t,
}: {
  lang: Locale;
  limitUsd: number | null;
  tokenLimit: number | null;
  alertPercent: number;
  t: Dictionary["usage"]["budget"];
}) {
  const [state, action, pending] = useActionState(saveBudgetAction, { status: "idle" } as BudgetFormState);
  const bad = state.status === "error" || state.status === "forbidden";
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="lang" value={lang} />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t.limitUsd}
          <input key={`usd-${limitUsd}`} name="limitUsd" type="number" inputMode="decimal" min={0} max={MAX_LIMIT_USD} step="0.01" defaultValue={limitUsd ?? ""} placeholder={t.noLimit} className={field} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t.tokenLimit}
          <input key={`tok-${tokenLimit}`} name="tokenLimit" type="number" inputMode="numeric" min={0} max={MAX_LIMIT_TOKENS} step={1} defaultValue={tokenLimit ?? ""} placeholder={t.noLimit} className={field} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t.alertPercent}
          <input key={`pct-${alertPercent}`} name="alertPercent" type="number" inputMode="numeric" required min={1} max={99} step={1} defaultValue={alertPercent} className={field} />
        </label>
      </div>
      <p className="text-xs text-muted">{t.formHint}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60">
          {t.save}
        </button>
        {state.status !== "idle" && (
          <p role={bad ? "alert" : "status"} className={`text-sm ${bad ? "text-danger" : "text-muted"}`}>
            {t.states[state.status]}
          </p>
        )}
      </div>
    </form>
  );
}
