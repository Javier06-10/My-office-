import { Suspense } from "react";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { GitHubLoginButton } from "@/components/github/github-login-button";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { githubConfig, listInstallations, userGitHubToken } from "@/lib/github";
import { canManage } from "@/lib/org-context";
import { requireOrg } from "@/lib/session";
import { connectGitHubAction, disconnectGitHubAction } from "./actions";

export default async function GitHubPage({ searchParams }: PageProps<"/[lang]/office/settings/github">) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-10">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{dict.github.title}</h1>
          <p className="mt-1 text-sm text-muted">{dict.github.subtitle}</p>
        </div>
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Content lang={lang} dict={dict} searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function Content({
  lang,
  dict,
  searchParams,
}: {
  lang: Locale;
  dict: Dictionary;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = dict.github;
  const ctx = await requireOrg(lang);
  const q = await searchParams;
  const cfg = githubConfig();
  const manager = canManage(ctx);
  if (!cfg) return <p className="rounded-xl border border-border bg-surface p-4 text-sm">{t.notConfigured}</p>;

  const [installations, userToken] = await Promise.all([listInstallations(ctx.organizationId), userGitHubToken(ctx.userId)]);

  return (
    <div className="flex flex-col gap-4">
      {q.connected && <p role="status" className="text-sm">{t.connected}</p>}
      {q.error && <p role="alert" className="text-sm text-danger">{t.error}</p>}

      {!userToken && (
        <section className="flex max-w-sm flex-col gap-3 rounded-xl border border-border bg-surface p-5">
          <h2 className="font-medium">{dict.importRepo.loginTitle}</h2>
          <p className="text-sm text-muted">{dict.importRepo.loginBody}</p>
          <GitHubLoginButton label={dict.auth.continueWithGitHub} callbackURL={`/${lang}/office/settings/github`} mode="link" />
        </section>
      )}

      <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
        <h2 className="text-sm font-medium">{t.connectedAs}</h2>
        {installations.length === 0 && <p className="text-sm text-muted">—</p>}
        <ul className="flex flex-col gap-2">
          {installations.map((i) => (
            <li key={i.installationId} className="flex items-center justify-between gap-2 text-sm">
              <strong>{i.accountLogin}</strong>
              {manager && (
                <form action={disconnectGitHubAction}>
                  <input type="hidden" name="lang" value={lang} />
                  <input type="hidden" name="installationId" value={i.installationId} />
                  <ConfirmSubmit message={t.disconnectConfirm} className="text-danger hover:underline">
                    {t.disconnect}
                  </ConfirmSubmit>
                </form>
              )}
            </li>
          ))}
        </ul>
        {manager ? (
          <form action={connectGitHubAction}>
            <input type="hidden" name="lang" value={lang} />
            <button type="submit" className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background">
              {t.connect}
            </button>
          </form>
        ) : (
          <p className="text-sm text-muted">{t.readOnly}</p>
        )}
      </section>
    </div>
  );
}
