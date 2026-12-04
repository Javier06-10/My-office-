import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { listAgents } from "@/lib/agents";
import { getPresident, listMeetings } from "@/lib/board";
import { resolveAppearance } from "@/lib/office/appearance";
import { teamsOverview } from "@/lib/office/teams-overview";
import { canManage } from "@/lib/org-context";
import { availableProviders } from "@/lib/providers";
import { requireOrg } from "@/lib/session";
import { ConveneForm, PresidentCard } from "./forms";

export default async function MeetingsPage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 py-8">
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Meetings lang={lang} dict={dict} />
        </Suspense>
      </main>
    </>
  );
}

const STATUS_TONE: Record<string, string> = {
  running: "border-[#bfdbfe] bg-[#eff6ff] text-[#1e40af]",
  awaiting_decision: "border-[#fde68a] bg-[#fffbeb] text-[#92400e]",
  closed: "border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]",
  failed: "border-[#fecaca] bg-[#fef2f2] text-[#991b1b]",
  cancelled: "border-border bg-background text-muted",
};

async function Meetings({ lang, dict }: { lang: Locale; dict: Dictionary }) {
  const t = dict.meetings;
  const ctx = await requireOrg(lang);
  const [president, meetings, teams, agents, providers] = await Promise.all([
    getPresident(ctx.organizationId),
    listMeetings(ctx.organizationId),
    teamsOverview(ctx.organizationId),
    listAgents(ctx.organizationId),
    availableProviders(ctx.organizationId),
  ]);
  const dateFmt = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" });

  return (
    <>
      <div className="max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight">{t.title}</h1>
        <p className="mt-1 text-sm text-muted">{t.subtitle}</p>
      </div>

      <PresidentCard
        lang={lang}
        president={president ? { id: president.id, name: president.name, color: resolveAppearance(president.id, president.appearance).color, model: president.model } : null}
        agents={agents.map((a) => ({ id: a.id, name: a.name }))}
        providers={providers}
        canManage={canManage(ctx)}
        t={t}
        providerLabels={{ provider: dict.agentConfig.provider, model: dict.agentConfig.model }}
      />

      <ConveneForm
        lang={lang}
        disabled={!president}
        teams={teams.filter((x) => x.members.length > 0).map((x) => ({ id: x.id, name: x.name, category: x.category, members: x.members.length }))}
        t={t}
        categories={dict.teamCategories}
      />

      <section className="flex flex-col gap-3">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted">{t.list}</h2>
        {meetings.length === 0 ? (
          <p className="text-sm text-muted">{t.noMeetings}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {meetings.map((m) => (
              <li key={m.id}>
                <Link
                  href={`/${lang}/office/meetings/${m.id}`}
                  className="group flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3 hover:border-accent"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{m.title}</span>
                    <span className="block text-xs text-muted">
                      {dateFmt.format(m.createdAt)} · {m.teamNames.join(", ")}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_TONE[m.status] ?? STATUS_TONE.cancelled}`}>
                      {t.status[m.status as keyof Dictionary["meetings"]["status"]] ?? m.status}
                    </span>
                    <ArrowRight aria-hidden className="h-4 w-4 text-muted transition-transform group-hover:translate-x-0.5" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
