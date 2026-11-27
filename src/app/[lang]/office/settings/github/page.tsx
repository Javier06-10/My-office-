import { Suspense } from "react";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { getInstallation, githubConfig, installationToken, listInstallationRepos } from "@/lib/github";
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
          <Content lang={lang} t={dict.github} searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function Content({
  lang,
  t,
  searchParams,
}: {
  lang: Locale;
  t: Dictionary["github"];
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireOrg(lang);
  const q = await searchParams;
  const cfg = githubConfig();
  const inst = await getInstallation(ctx.organizationId);
  const manager = canManage(ctx);

  let repos: { fullName: string; private: boolean }[] | null = null;
  if (cfg && inst) {
    try {
      repos = await listInstallationRepos(await installationToken(cfg, inst.installationId));
    } catch (err) {
      console.error("[github] no se pudieron listar los repos", err);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {q.connected && <p role="status" className="text-sm">{t.connected}</p>}
      {q.error && <p role="alert" className="text-sm text-danger">{t.error}</p>}
      {!cfg ? (
        <p className="rounded-xl border border-border bg-surface p-4 text-sm">{t.notConfigured}</p>
      ) : inst ? (
        <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm">
              {t.connectedAs} <strong>{inst.accountLogin}</strong>
            </p>
            {manager && (
              <form action={disconnectGitHubAction}>
                <input type="hidden" name="lang" value={lang} />
                <ConfirmSubmit message={t.disconnectConfirm} className="text-sm text-danger hover:underline">
                  {t.disconnect}
                </ConfirmSubmit>
              </form>
            )}
          </div>
          <h2 className="text-sm font-medium">{t.repos}</h2>
          {repos === null ? (
            <p className="text-sm text-danger">{t.reposError}</p>
          ) : repos.length === 0 ? (
            <p className="text-sm text-muted">{t.noRepos}</p>
          ) : (
            <ul className="text-sm">
              {repos.map((r) => (
                <li key={r.fullName} className="font-mono">
                  {r.fullName}
                  {r.private && <span className="ml-2 text-xs text-muted">🔒</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : manager ? (
        <form action={connectGitHubAction}>
          <input type="hidden" name="lang" value={lang} />
          <button type="submit" className="rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground">
            {t.connect}
          </button>
        </form>
      ) : (
        <p className="text-sm text-muted">{t.readOnly}</p>
      )}
    </div>
  );
}
