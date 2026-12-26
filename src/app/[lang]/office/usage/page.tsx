import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { requireOrg } from "@/lib/session";
import { canManage } from "@/lib/org-context";
import { usageSummary } from "@/lib/usage";
import { budgetStatus, type BudgetStatus } from "@/lib/usage/budget";
import { formatUsdFromMicros, USAGE_SOURCES } from "@/lib/usage/pricing";
import { BudgetForm } from "./budget-form";

export default async function UsagePage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  const u = dict.usage;
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 py-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{u.title}</h1>
          <p className="mt-1 text-sm text-muted">{u.subtitle.replace("{days}", "30")}</p>
        </div>
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Content lang={lang} dict={dict} />
        </Suspense>
      </main>
    </>
  );
}

async function Content({ lang, dict }: { lang: Locale; dict: Dictionary }) {
  const ctx = await requireOrg(lang);
  const [data, budget] = await Promise.all([usageSummary(ctx.organizationId, 30), budgetStatus(ctx.organizationId)]);
  const u = dict.usage;
  const num = new Intl.NumberFormat(lang === "en" ? "en-US" : "es-ES");
  const dateFmt = new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es-ES", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const budgetCard = <BudgetCard lang={lang} budget={budget} manager={canManage(ctx)} t={u.budget} num={num} />;

  if (data.totals.calls === 0) {
    return (
      <div className="flex flex-col gap-6">
        {budgetCard}
        <section className="rounded-xl border border-border bg-surface p-6 text-sm text-muted">
          <p>{u.empty}</p>
        </section>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {budgetCard}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-medium text-muted">{u.totalCost}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatUsdFromMicros(data.totals.estimatedCostMicros)}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-medium text-muted">{u.totalTokens}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.totals.totalTokens)}</p>
          <p className="mt-1 text-xs text-muted tabular-nums">
            {u.input}: {num.format(data.totals.inputTokens)} · {u.output}: {num.format(data.totals.outputTokens)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-medium text-muted">{u.totalCalls}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{num.format(data.totals.calls)}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs font-medium text-muted">{u.cachedAndReasoning}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {num.format(data.totals.cachedInputTokens)} / {num.format(data.totals.reasoningTokens)}
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-5">
        <h2 className="text-sm font-semibold">{u.bySource}</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {USAGE_SOURCES.map((src) => {
            const s = data.bySource[src];
            return (
              <div key={src} className="rounded-lg border border-border/70 bg-background p-3">
                <p className="text-xs text-muted">{u.sources[src]}</p>
                <p className="mt-1 text-base font-semibold tabular-nums">{formatUsdFromMicros(s.estimatedCostMicros)}</p>
                <p className="text-xs text-muted tabular-nums">
                  {num.format(s.totalTokens)} tok · {num.format(s.calls)}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold">{u.byAgent}</h2>
          {data.byAgent.length === 0 ? (
            <p className="mt-3 text-sm text-muted">{u.noData}</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs text-muted">
                  <tr>
                    <th className="py-2 pr-3 font-medium">{u.colName}</th>
                    <th className="py-2 px-3 text-right font-medium">{u.colCalls}</th>
                    <th className="py-2 px-3 text-right font-medium">{u.colTokens}</th>
                    <th className="py-2 pl-3 text-right font-medium">{u.colCost}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {data.byAgent.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 pr-3 font-medium">{a.name}</td>
                      <td className="py-2 px-3 text-right tabular-nums text-muted">{num.format(a.calls)}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{num.format(a.totalTokens)}</td>
                      <td className="py-2 pl-3 text-right tabular-nums font-medium">{formatUsdFromMicros(a.estimatedCostMicros)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold">{u.byTeam}</h2>
          {data.byTeam.length === 0 ? (
            <p className="mt-3 text-sm text-muted">{u.noData}</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs text-muted">
                  <tr>
                    <th className="py-2 pr-3 font-medium">{u.colName}</th>
                    <th className="py-2 px-3 text-right font-medium">{u.colCalls}</th>
                    <th className="py-2 px-3 text-right font-medium">{u.colTokens}</th>
                    <th className="py-2 pl-3 text-right font-medium">{u.colCost}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {data.byTeam.map((tm) => (
                    <tr key={tm.id}>
                      <td className="py-2 pr-3 font-medium">{tm.name}</td>
                      <td className="py-2 px-3 text-right tabular-nums text-muted">{num.format(tm.calls)}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{num.format(tm.totalTokens)}</td>
                      <td className="py-2 pl-3 text-right tabular-nums font-medium">{formatUsdFromMicros(tm.estimatedCostMicros)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-border bg-surface p-5">
        <h2 className="text-sm font-semibold">{u.recent}</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs text-muted">
              <tr>
                <th className="py-2 pr-3 font-medium">{u.colDate}</th>
                <th className="py-2 px-3 font-medium">{u.colSource}</th>
                <th className="py-2 px-3 font-medium">{u.colAgent}</th>
                <th className="py-2 px-3 font-medium">{u.colModel}</th>
                <th className="py-2 px-3 text-right font-medium">{u.colTokens}</th>
                <th className="py-2 pl-3 text-right font-medium">{u.colCost}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {data.recent.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-3 whitespace-nowrap text-xs text-muted">{dateFmt.format(r.createdAt)}</td>
                  <td className="py-2 px-3 whitespace-nowrap">{u.sources[r.source]}</td>
                  <td className="py-2 px-3">{r.agentName ?? r.teamName ?? "—"}</td>
                  <td className="py-2 px-3 font-mono text-xs text-muted">
                    {r.provider}/{r.model}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums">{num.format(r.totalTokens)}</td>
                  <td className="py-2 pl-3 text-right tabular-nums font-medium">{formatUsdFromMicros(r.estimatedCostMicros)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-xs text-muted">{u.note}</p>
      </section>
    </div>
  );
}

/** Tope mensual: cuánto se ha gastado, cuánto queda y, para dueño/admin, el formulario para cambiarlo. */
function BudgetCard({
  lang,
  budget,
  manager,
  t,
  num,
}: {
  lang: Locale;
  budget: BudgetStatus;
  manager: boolean;
  t: Dictionary["usage"]["budget"];
  num: Intl.NumberFormat;
}) {
  const { state, percent } = budget;
  const resets = new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es-ES", { day: "numeric", month: "long", timeZone: "UTC" }).format(budget.resetsAt);
  const bar = state === "reached" ? "bg-danger" : state === "warning" ? "bg-[#f59e0b]" : "bg-accent";
  return (
    <section aria-labelledby="budget-title" className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="budget-title" className="text-sm font-semibold">
          {t.title}
        </h2>
        <p className="text-xs text-muted">{t.resets.replace("{date}", resets)}</p>
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm">
          <span className="text-xl font-semibold tabular-nums">{formatUsdFromMicros(budget.spentMicros)}</span>{" "}
          <span className="text-muted">
            {budget.limitMicros === null ? t.spentNoLimit : t.of.replace("{limit}", formatUsdFromMicros(budget.limitMicros))}
          </span>
          <span className="ml-3 text-muted tabular-nums">
            {num.format(budget.spentTokens)} {budget.tokenLimit === null ? "tokens" : t.tokensOf.replace("{limit}", num.format(budget.tokenLimit))}
          </span>
        </p>
        {state !== "off" && (
          <>
            <div
              role="progressbar"
              aria-label={t.title}
              aria-valuenow={Math.min(percent, 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2 overflow-hidden rounded-full bg-background"
            >
              <div className={`h-full ${bar}`} style={{ width: `${Math.min(percent, 100)}%` }} />
            </div>
            <p className={`text-sm ${state === "reached" ? "font-medium text-danger" : "text-muted"}`}>
              {(state === "reached" ? t.stateReached : state === "warning" ? t.stateWarning : t.stateOk).replace("{percent}", String(percent))}
            </p>
          </>
        )}
        {state === "off" && <p className="text-sm text-muted">{t.stateOff}</p>}
        {budget.unpricedModels.length > 0 && (
          <p className="rounded-lg bg-[#f59e0b]/15 px-3 py-2 text-xs">{t.unpriced.replace("{models}", budget.unpricedModels.slice(0, 5).join(", "))}</p>
        )}
      </div>
      {manager ? (
        <BudgetForm
          lang={lang}
          limitUsd={budget.limitMicros === null ? null : budget.limitMicros / 1_000_000}
          tokenLimit={budget.tokenLimit}
          alertPercent={budget.alertPercent}
          t={t}
        />
      ) : (
        <p className="text-xs text-muted">{t.readOnly}</p>
      )}
    </section>
  );
}
