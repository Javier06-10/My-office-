import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { GitHubLoginButton } from "@/components/github/github-login-button";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import {
  githubConfig,
  installUrl,
  listUserInstallationRepos,
  listUserInstallations,
  userGitHubToken,
  type RepoSummary,
  type UserInstallation,
} from "@/lib/github";
import { getTeam } from "@/lib/office/teams";
import { canManage } from "@/lib/org-context";
import { requireOrg } from "@/lib/session";
import { ImportPicker } from "./import-picker";

export default async function ImportPage({ params }: PageProps<"/[lang]/office/teams/[teamId]/import">) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-10">
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Content lang={lang} dict={dict} params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function Content({ lang, dict, params }: { lang: Locale; dict: Dictionary; params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  const ctx = await requireOrg(lang);
  const team = await getTeam(ctx.organizationId, teamId);
  if (!team) notFound();
  if (!canManage(ctx)) redirect(`/${lang}/office/teams/${team.id}`);
  const t = dict.importRepo;
  const cfg = githubConfig();
  const here = `/${lang}/office/teams/${team.id}/import`;

  const header = (
    <div>
      <Link href={`/${lang}/office/teams/${team.id}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft aria-hidden className="h-4 w-4" /> {t.back}
      </Link>
      <h1 className="mt-1 text-3xl font-semibold tracking-tight">{t.title}</h1>
      <p className="mt-1 text-sm text-muted">{t.subtitle}</p>
    </div>
  );

  if (!cfg) {
    return (
      <>
        {header}
        <p className="rounded-xl border border-border bg-surface p-4 text-sm">{dict.github.notConfigured}</p>
      </>
    );
  }

  const userToken = await userGitHubToken(ctx.userId);
  if (!userToken) {
    return (
      <>
        {header}
        <section className="flex max-w-sm flex-col gap-3 rounded-xl border border-border bg-surface p-6">
          <h2 className="font-medium">{t.loginTitle}</h2>
          <p className="text-sm text-muted">{t.loginBody}</p>
          <GitHubLoginButton label={dict.auth.continueWithGitHub} callbackURL={here} mode="link" />
        </section>
      </>
    );
  }

  let installations: (UserInstallation & { repos: RepoSummary[] })[] = [];
  try {
    const list = await listUserInstallations(userToken);
    installations = await Promise.all(list.map(async (i) => ({ ...i, repos: await listUserInstallationRepos(userToken, i.id) })));
  } catch (err) {
    console.error("[github] no se pudieron listar los repos del usuario", err);
  }
  const adjustUrl = installUrl(cfg, { orgId: ctx.organizationId, userId: ctx.userId, lang });

  return (
    <>
      {header}
      {installations.length === 0 ? (
        <section className="flex flex-col items-start gap-3 rounded-xl border border-border bg-surface p-6">
          <p className="text-sm">{t.noInstallations}</p>
          <a href={adjustUrl} className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background">
            {t.install}
          </a>
        </section>
      ) : (
        <ImportPicker lang={lang} teamId={team.id} installations={installations} adjustUrl={adjustUrl} t={t} />
      )}
    </>
  );
}
