import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { listAgents } from "@/lib/agents";
import { auth } from "@/lib/auth";
import { canManage } from "@/lib/org-context";
import { PROVIDER_LABELS, type ProviderId } from "@/lib/providers/catalog";
import { availableProviders } from "@/lib/providers";
import { requireOrg } from "@/lib/session";

export default async function OfficePage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10">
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
  const [org, agents, providers] = await Promise.all([
    auth.api.getFullOrganization({ headers: await headers() }),
    listAgents(ctx.organizationId),
    availableProviders(ctx.organizationId),
  ]);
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
        {manager && providers.length > 0 && (
          <Link
            href={`/${lang}/office/agents/new`}
            className="rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground"
          >
            {dict.office.newAgent}
          </Link>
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
        <div>
          <h2 className="mb-3 text-sm font-medium text-muted">{dict.office.agents}</h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {agents.map((a) => (
              <li key={a.id}>
                <Link
                  href={`/${lang}/office/agents/${a.id}`}
                  className="flex h-full flex-col gap-1 rounded-xl border border-border bg-surface p-4 hover:border-accent"
                >
                  <span className="font-medium">{a.name}</span>
                  {a.description && <span className="text-sm text-muted">{a.description}</span>}
                  <span className="mt-auto pt-2 text-xs text-muted">
                    {PROVIDER_LABELS[a.provider as ProviderId] ?? a.provider} · {a.model}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
