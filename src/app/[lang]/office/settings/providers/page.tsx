import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { canManage } from "@/lib/org-context";
import { demoEnabled, listProviderStatus } from "@/lib/providers";
import { PROVIDER_LABELS } from "@/lib/providers/catalog";
import { requireOrg } from "@/lib/session";
import { ProviderKeyForm } from "./provider-key-form";

export default async function ProvidersPage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-10">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{dict.providers.title}</h1>
          <p className="mt-1 text-sm text-muted">{dict.providers.subtitle}</p>
        </div>
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Providers lang={lang} t={dict.providers} />
        </Suspense>
      </main>
    </>
  );
}

async function Providers({ lang, t }: { lang: Locale; t: Dictionary["providers"] }) {
  const ctx = await requireOrg(lang);
  const status = await listProviderStatus(ctx.organizationId);
  const canEdit = canManage(ctx);
  return (
    <div className="flex flex-col gap-4">
      {!canEdit && <p className="text-sm text-muted">{t.readOnly}</p>}
      {status.map((s) => (
        <ProviderKeyForm
          key={s.provider}
          lang={lang}
          provider={s.provider}
          label={PROVIDER_LABELS[s.provider]}
          orgKeyHint={s.orgKeyHint}
          orgBaseUrl={s.orgBaseUrl}
          hasPlatformKey={s.hasPlatformKey}
          canEdit={canEdit}
          t={t}
        />
      ))}
      {demoEnabled() && <p className="text-sm text-muted">{t.demoNote}</p>}
    </div>
  );
}
