import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { listSchedules } from "@/lib/automation/schedules";
import { listWebhooks } from "@/lib/automation/webhooks";
import { listTeams } from "@/lib/office/teams";
import { canManage } from "@/lib/org-context";
import { requireOrg } from "@/lib/session";
import { AutomationsView } from "./automations-view";

export default async function AutomationsPage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  const a = dict.automations;
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 py-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{a.title}</h1>
          <p className="mt-1 text-sm text-muted">{a.subtitle}</p>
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
  const [teams, schedules, webhooks] = await Promise.all([
    listTeams(ctx.organizationId),
    listSchedules(ctx.organizationId),
    listWebhooks(ctx.organizationId),
  ]);

  return (
    <AutomationsView
      lang={lang}
      canEdit={canManage(ctx)}
      teams={teams.map((t) => ({ id: t.id, name: t.name }))}
      schedules={schedules.map((s) => ({
        id: s.id,
        teamId: s.teamId,
        teamName: s.teamName,
        title: s.title,
        brief: s.brief,
        cron: s.cron,
        enabled: s.enabled,
        lastRunAt: s.lastRunAt?.toISOString() ?? null,
        nextRunAt: s.nextRunAt.toISOString(),
        lastTaskId: s.lastTaskId,
      }))}
      webhooks={webhooks.map((w) => ({
        id: w.id,
        name: w.name,
        url: w.url,
        kind: w.kind,
        events: Array.isArray(w.events) ? w.events : [],
        enabled: w.enabled,
        lastError: w.lastError,
        lastSentAt: w.lastSentAt?.toISOString() ?? null,
      }))}
      t={dict.automations}
    />
  );
}
