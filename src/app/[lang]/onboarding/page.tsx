import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SiteHeader } from "@/components/site-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { requireSession } from "@/lib/session";
import { OnboardingForm } from "./onboarding-form";

export default async function OnboardingPage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <SiteHeader />
      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Gate lang={lang} t={dict.onboarding} />
        </Suspense>
      </main>
    </>
  );
}

/** Lee la sesión (petición), por eso va dentro del Suspense. */
async function Gate({ lang, t }: { lang: Locale; t: Dictionary["onboarding"] }) {
  const session = await requireSession(lang);
  if (session.session.activeOrganizationId) redirect(`/${lang}/office`);
  return <OnboardingForm lang={lang} t={t} />;
}
