import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { listConnectors } from "@/lib/connectors";
import { githubConfigWithSource, listInstallations, manifestState, userGitHubToken } from "@/lib/github";
import { appNameFor, buildAppManifest } from "@/lib/github/manifest";
import { readStoredGitHubApp } from "@/lib/github/app-store";
import { canCreateGitHubApp } from "@/lib/github/manifest-server";
import { oauthRedirectUrl } from "@/lib/mcp/oauth";
import { listTeams } from "@/lib/office/teams";
import { canManage } from "@/lib/org-context";
import { requireOrg } from "@/lib/session";
import { serverEnv } from "@/env";
import { db } from "@/db";
import { organization } from "@/db/schema";
import { eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { ConnectorsView, type GitHubState } from "./connectors-view";

export default async function ConnectorsPage({ searchParams }: PageProps<"/[lang]/office/connectors">) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-6 py-10">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{dict.connectors.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted">{dict.connectors.subtitle}</p>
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
  const ctx = await requireOrg(lang);
  const q = await searchParams;
  const one = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : undefined);
  const [connectors, teams, gh] = await Promise.all([
    listConnectors(ctx.organizationId),
    listTeams(ctx.organizationId),
    githubState(ctx.organizationId, ctx.userId, lang),
  ]);

  return (
    <ConnectorsView
      lang={lang}
      t={dict.connectors}
      loginLabel={dict.auth.continueWithGitHub}
      manager={canManage(ctx)}
      connectors={connectors.map((c) => ({ ...c, lastCheckedAt: c.lastCheckedAt?.toISOString() ?? null }))}
      teams={teams.map((t) => ({ id: t.id, name: t.name, category: t.category }))}
      github={gh}
      redirectUrl={oauthRedirectUrl()}
      flash={{ connected: one("connected"), error: one("error"), github: one("github") === "1" }}
    />
  );
}

async function githubState(organizationId: string, userId: string, lang: Locale): Promise<GitHubState> {
  const found = githubConfigWithSource();
  if (!found) {
    const canCreate = await canCreateGitHubApp();
    if (!canCreate) return { configured: false, canCreate: false };
    const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, organizationId)).limit(1);
    const manifest = buildAppManifest(serverEnv().BETTER_AUTH_URL, appNameFor(org?.name ?? "", randomBytes(2).toString("hex")));
    return {
      configured: false,
      canCreate: true,
      manifest: JSON.stringify(manifest),
      state: manifestState({ orgId: organizationId, userId, lang }),
    };
  }
  const [installations, token] = await Promise.all([listInstallations(organizationId), userGitHubToken(userId)]);
  return {
    configured: true,
    source: found.source,
    slug: found.cfg.slug,
    htmlUrl: found.htmlUrl ?? `https://github.com/apps/${found.cfg.slug}`,
    installations: installations.map((i) => ({ id: i.installationId, login: i.accountLogin })),
    userLinked: Boolean(token),
    // Creada después de arrancar el servidor: el inicio de sesión con GitHub no la conoce hasta reiniciar.
    needsRestart: found.source === "stored" && Date.parse(readStoredGitHubApp()?.createdAt ?? "") > Date.now() - process.uptime() * 1000,
  };
}
