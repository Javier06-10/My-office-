import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CreateMenu } from "@/components/create-menu";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { OfficeView } from "@/components/office-map/office-view";
import { officeSnapshot } from "@/lib/office/snapshot";
import { auth } from "@/lib/auth";
import { canManage } from "@/lib/org-context";
import { availableProviders } from "@/lib/providers";
import { requireOrg } from "@/lib/session";

export default async function OfficePage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto w-full max-w-[100rem] flex-1 px-6 py-8">
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Office lang={lang} dict={dict} />
        </Suspense>
      </main>
    </>
  );
}

/** Lee la sesión (petición), por eso va dentro del Suspense. */
async function Office({ lang, dict }: { lang: Locale; dict: Dictionary }) {
  const ctx = await requireOrg(lang);
  // getFullOrganization también comprueba la membresía en la organización activa.
  const [org, snapshot, providers] = await Promise.all([
    auth.api.getFullOrganization({ headers: await headers() }),
    officeSnapshot(ctx.organizationId),
    availableProviders(ctx.organizationId),
  ]);
  const agents = snapshot.agents;
  if (!org) redirect(`/${lang}/onboarding`);
  const manager = canManage(ctx);

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">
            {dict.office.organization}: {org.name}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">{dict.office.title}</h1>
        </div>
        {manager && (
          <CreateMenu
            label={dict.office.create}
            options={[
              { href: `/${lang}/office/teams?new=team`, label: dict.office.createTeam, hint: dict.office.createTeamHint, icon: "team" },
              { href: `/${lang}/office/teams?new=department`, label: dict.office.createDepartment, hint: dict.office.createDepartmentHint, icon: "department" },
            ]}
          />
        )}
      </div>

      {providers.length === 0 && (
        <p className="rounded-md border border-border bg-surface p-4 text-sm">
          {dict.office.noProviderHint}{" "}
          <Link href={`/${lang}/office/settings/providers`} className="underline">
            {dict.office.providers}
          </Link>
        </p>
      )}

      {agents.length === 0 ? (
        <div className="flex min-h-64 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-surface p-10 text-center">
          <h2 className="text-lg font-medium">{dict.office.emptyTitle}</h2>
          <p className="max-w-md text-sm text-muted">{dict.office.emptyBody}</p>
        </div>
      ) : (
        <OfficeView lang={lang} snapshot={snapshot} t={dict.officeView} states={dict.task.agentState} taskEvents={dict.task.events} reasoningLabel={dict.task.reasoning} />
      )}
    </section>
  );
}
