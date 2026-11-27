import { redirect } from "next/navigation";
import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { canManage } from "@/lib/org-context";
import { availableProviders } from "@/lib/providers";
import { requireOrg } from "@/lib/session";
import { AgentForm } from "./agent-form";

export default async function NewAgentPage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">{dict.agentForm.title}</h1>
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Gate lang={lang} t={dict.agentForm} />
        </Suspense>
      </main>
    </>
  );
}

async function Gate({ lang, t }: { lang: Locale; t: Dictionary["agentForm"] }) {
  const ctx = await requireOrg(lang);
  const providers = await availableProviders(ctx.organizationId);
  if (!canManage(ctx) || providers.length === 0) redirect(`/${lang}/office`);
  return <AgentForm lang={lang} providers={providers} t={t} />;
}
