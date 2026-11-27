import "server-only";
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { githubInstallation } from "@/db/schema";
import { serverEnv } from "@/env";
import { createAppJwt, ghJson, signState, verifyState, type FetchLike, type InstallState } from "./core";

/** Integración con la GitHub App: configuración, instalación verificada y tokens de instalación. */

export type GitHubConfig = { appId: string; slug: string; clientId: string; clientSecret: string; privateKey: string };

export function githubConfig(): GitHubConfig | null {
  const e = serverEnv();
  if (!e.GITHUB_APP_ID || !e.GITHUB_APP_SLUG || !e.GITHUB_APP_CLIENT_ID || !e.GITHUB_APP_CLIENT_SECRET || !e.GITHUB_APP_PRIVATE_KEY) {
    return null;
  }
  return {
    appId: e.GITHUB_APP_ID,
    slug: e.GITHUB_APP_SLUG,
    clientId: e.GITHUB_APP_CLIENT_ID,
    clientSecret: e.GITHUB_APP_CLIENT_SECRET,
    privateKey: e.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, "\n"),
  };
}

const fetchFn: FetchLike = (url, init) => fetch(url, init);

function stateSecret() {
  return createHmac("sha256", serverEnv().ENCRYPTION_KEY).update("myoficina:github-state:v1").digest();
}

/** URL para instalar la App, con `state` firmado (10 min). */
export function installUrl(cfg: GitHubConfig, s: Omit<InstallState, "exp">): string {
  const state = signState({ ...s, exp: Date.now() + 10 * 60_000 }, stateSecret());
  return `https://github.com/apps/${cfg.slug}/installations/new?state=${encodeURIComponent(state)}`;
}

export function readState(token: string): InstallState | null {
  return verifyState(token, stateSecret());
}

/**
 * Comprueba que el usuario que vuelve de GitHub tiene acceso a esa instalación (OAuth "user-to-server").
 * Sin esto, cualquiera podría poner en la URL el `installation_id` de otra cuenta y vincularla.
 */
export async function verifyInstallationOwnership(cfg: GitHubConfig, code: string, installationId: string) {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", "user-agent": "myoficina" },
    body: JSON.stringify({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code }),
    redirect: "error",
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string };
  if (!data.access_token) return null;
  const list = await ghJson<{ installations: { id: number; account: { login: string } }[] }>(
    fetchFn,
    "/user/installations?per_page=100",
    data.access_token,
  );
  const found = list.installations.find((i) => String(i.id) === installationId);
  return found ? { accountLogin: found.account.login } : null;
}

export async function saveInstallation(organizationId: string, userId: string, installationId: string, accountLogin: string) {
  const values = { installationId, accountLogin, createdBy: userId, updatedAt: new Date() };
  await db
    .insert(githubInstallation)
    .values({ organizationId, ...values })
    .onConflictDoUpdate({ target: githubInstallation.organizationId, set: values });
}

export async function getInstallation(organizationId: string) {
  const [row] = await db.select().from(githubInstallation).where(eq(githubInstallation.organizationId, organizationId)).limit(1);
  return row ?? null;
}

export async function deleteInstallation(organizationId: string) {
  await db.delete(githubInstallation).where(eq(githubInstallation.organizationId, organizationId));
}

const tokenCache = new Map<string, { token: string; expiresAt: number }>();

/** Token de instalación (1 h). Se cachea en memoria hasta 5 min antes de caducar. */
export async function installationToken(cfg: GitHubConfig, installationId: string): Promise<string> {
  const hit = tokenCache.get(installationId);
  if (hit && hit.expiresAt - 5 * 60_000 > Date.now()) return hit.token;
  const jwt = createAppJwt(cfg.appId, cfg.privateKey);
  const r = await ghJson<{ token: string; expires_at: string }>(fetchFn, `/app/installations/${encodeURIComponent(installationId)}/access_tokens`, jwt, {
    method: "POST",
  });
  tokenCache.set(installationId, { token: r.token, expiresAt: Date.parse(r.expires_at) });
  return r.token;
}

/** Token para operar en los repos de una organización, o null si no hay App o no está instalada. */
export async function orgGitHubToken(organizationId: string): Promise<string | null> {
  const cfg = githubConfig();
  const inst = await getInstallation(organizationId);
  if (!cfg || !inst) return null;
  return installationToken(cfg, inst.installationId);
}

export async function listInstallationRepos(token: string) {
  const r = await ghJson<{ repositories: { full_name: string; default_branch: string; private: boolean }[] }>(
    fetchFn,
    "/installation/repositories?per_page=100",
    token,
  );
  return r.repositories.map((x) => ({ fullName: x.full_name, defaultBranch: x.default_branch, private: x.private }));
}

export { fetchFn as githubFetch };
