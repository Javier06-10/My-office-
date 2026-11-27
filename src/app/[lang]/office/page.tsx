import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import { SiteHeader } from "@/components/site-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { auth } from "@/lib/auth";
import { requireSession } from "@/lib/session";

export default async function OfficePage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <SiteHeader>
        <SignOutButton lang={lang} label={dict.common.signOut} />
      </SiteHeader>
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
  const session = await requireSession(lang);
  if (!session.session.activeOrganizationId) redirect(`/${lang}/onboarding`);

  // getFullOrganization comprueba que el usuario es miembro de la organización activa.
  const org = await auth.api.getFullOrganization({ headers: await headers() });
  if (!org) redirect(`/${lang}/onboarding`);

  return (
    <section className="flex flex-col gap-6">
      <div>
        <p className="text-sm text-muted">
          {dict.office.organization}: {org.name}
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{dict.office.title}</h1>
      </div>
      <div className="flex min-h-80 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-surface p-10 text-center">
        <h2 className="text-lg font-medium">{dict.office.emptyTitle}</h2>
        <p className="max-w-md text-sm text-muted">{dict.office.emptyBody}</p>
      </div>
    </section>
  );
}
