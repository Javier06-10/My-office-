import "server-only";
import { createHmac } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { account, githubInstallation } from "@/db/schema";
import { serverEnv } from "@/env";
import { auth } from "@/lib/auth";
import { readStoredGitHubApp } from "./app-store";
import { createAppJwt, ghJson, signState, verifyState, type FetchLike, type InstallState } from "./core";

/**
 * Integración con la GitHub App: configuración, instalaciones vinculadas (varias por organización), tokens de
 * instalación (opcionalmente limitados a un repo y en solo lectura) y token OAuth del usuario.
 */
export type GitHubConfig = { appId: string; slug: string; clientId: string; clientSecret: string; privateKey: string };

/** Configuración de la App: variables de entorno o, si no hay, la creada con un clic (fichero cifrado). */
export function githubConfig(): GitHubConfig | null {
  return githubConfigWithSource()?.cfg ?? null;
}

export function githubConfigWithSource(): { cfg: GitHubConfig; source: "env" | "stored"; htmlUrl?: string; owner?: string } | null {
  const e = serverEnv();
  if (!e.GITHUB_APP_ID || !e.GITHUB_APP_SLUG || !e.GITHUB_APP_CLIENT_ID || !e.GITHUB_APP_CLIENT_SECRET || !e.GITHUB_APP_PRIVATE_KEY) {
    const s = readStoredGitHubApp();
    if (!s) return null;
    return {
      cfg: { appId: s.appId, slug: s.slug, clientId: s.clientId, clientSecret: s.clientSecret, privateKey: s.privateKey },
      source: "stored",
      htmlUrl: s.htmlUrl,
      owner: s.owner,
    };
  }
  return { source: "env", cfg: {
    appId: e.GITHUB_APP_ID,
    slug: e.GITHUB_APP_SLUG,
    clientId: e.GITHUB_APP_CLIENT_ID,
    clientSecret: e.GITHUB_APP_CLIENT_SECRET,
    privateKey: e.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, "\n"),
  } };
}

const fetchFn: FetchLike = (url, init) => fetch(url, init);
export { fetchFn as githubFetch };

function stateSecret() {
  return createHmac("sha256", serverEnv().ENCRYPTION_KEY).update("myoficina:github-state:v1").digest();
}

/** URL para instalar la App (o añadir repos a una instalación), con `state` firmado (10 min). */
export function installUrl(cfg: GitHubConfig, s: Omit<InstallState, "exp">): string {
  const state = signState({ ...s, exp: Date.now() + 10 * 60_000 }, stateSecret());
  return `https://github.com/apps/${cfg.slug}/installations/new?state=${encodeURIComponent(state)}`;
}

export function readState(token: string): InstallState | null {
  return verifyState(token, stateSecret());
}

/** `state` del flujo manifest (crear la App): otra clave, para que no valga como `state` de instalación. */
function manifestSecret() {
  return createHmac("sha256", serverEnv().ENCRYPTION_KEY).update("myoficina:github-manifest:v1").digest();
}
export function manifestState(s: Omit<InstallState, "exp">): string {
  return signState({ ...s, exp: Date.now() + 30 * 60_000 }, manifestSecret());
}
export function readManifestState(token: string): InstallState | null {
  return verifyState(token, manifestSecret());
}

export type ConvertedApp = {
  id: number;
  slug: string;
  client_id: string;
  client_secret: string;
  pem: string;
  html_url?: string;
  owner?: { login?: string };
};

/** Cambia el `code` de la vuelta del manifest por las credenciales de la App recién creada (1 h de validez). */
export async function convertManifestCode(code: string): Promise<ConvertedApp> {
  const res = await fetch(`https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`, {
    method: "POST",
    headers: { accept: "application/vnd.github+json", "user-agent": "myoficina", "x-github-api-version": "2022-11-28" },
    redirect: "error",
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return (await res.json()) as ConvertedApp;
}

// ---------------------------------------------------------------------------------------------------------
// Token del usuario (OAuth de la App) y lo que ese usuario puede ver
// ---------------------------------------------------------------------------------------------------------

/** Token de GitHub del usuario (de "Continuar con GitHub" o de vincular la cuenta), o null. Se renueva solo. */
export async function userGitHubToken(userId: string): Promise<string | null> {
  const [acc] = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "github")))
    .limit(1);
  if (!acc) return null;
  try {
    const r = await auth.api.getAccessToken({ body: { accountId: acc.id, userId } });
    return r?.accessToken ?? null;
  } catch {
    return null;
  }
}

export type UserInstallation = { id: string; accountLogin: string; accountType: string; avatarUrl: string };

/** Instalaciones de la App a las que el usuario tiene acceso (sus cuentas y organizaciones de GitHub). */
export async function listUserInstallations(userToken: string): Promise<UserInstallation[]> {
  const r = await ghJson<{ installations: { id: number; account: { login: string; type: string; avatar_url: string } }[] }>(
    fetchFn,
    "/user/installations?per_page=100",
    userToken,
  );
  return r.installations.map((i) => ({
    id: String(i.id),
    accountLogin: i.account.login,
    accountType: i.account.type,
    avatarUrl: i.account.avatar_url,
  }));
}

export type RepoSummary = {
  fullName: string;
  defaultBranch: string;
  private: boolean;
  description: string | null;
  language: string | null;
  pushedAt: string | null;
};

type ApiRepo = {
  full_name: string;
  default_branch: string;
  private: boolean;
  description: string | null;
  language: string | null;
  pushed_at: string | null;
};

const toSummary = (x: ApiRepo): RepoSummary => ({
  fullName: x.full_name,
  defaultBranch: x.default_branch,
  private: x.private,
  description: x.description,
  language: x.language,
  pushedAt: x.pushed_at,
});

/** Repos de una instalación que el USUARIO puede ver (intersección de permisos de la App y del usuario). */
export async function listUserInstallationRepos(userToken: string, installationId: string): Promise<RepoSummary[]> {
  const out: RepoSummary[] = [];
  for (let page = 1; page <= 5; page++) {
    const r = await ghJson<{ repositories: ApiRepo[] }>(
      fetchFn,
      `/user/installations/${encodeURIComponent(installationId)}/repositories?per_page=100&page=${page}`,
      userToken,
    );
    out.push(...r.repositories.map(toSummary));
    if (r.repositories.length < 100) break;
  }
  return out.sort((a, b) => (b.pushedAt ?? "").localeCompare(a.pushedAt ?? ""));
}

// ---------------------------------------------------------------------------------------------------------
// Instalaciones vinculadas a la organización
// ---------------------------------------------------------------------------------------------------------

export async function saveInstallation(organizationId: string, userId: string, installationId: string, accountLogin: string) {
  const values = { accountLogin, createdBy: userId, updatedAt: new Date() };
  await db
    .insert(githubInstallation)
    .values({ organizationId, installationId, ...values })
    .onConflictDoUpdate({ target: [githubInstallation.organizationId, githubInstallation.installationId], set: values });
}

export async function listInstallations(organizationId: string) {
  return db
    .select()
    .from(githubInstallation)
    .where(eq(githubInstallation.organizationId, organizationId))
    .orderBy(asc(githubInstallation.createdAt));
}

export async function isInstallationLinked(organizationId: string, installationId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: githubInstallation.installationId })
    .from(githubInstallation)
    .where(and(eq(githubInstallation.organizationId, organizationId), eq(githubInstallation.installationId, installationId)))
    .limit(1);
  return Boolean(row);
}

export async function deleteInstallation(organizationId: string, installationId: string) {
  await db
    .delete(githubInstallation)
    .where(and(eq(githubInstallation.organizationId, organizationId), eq(githubInstallation.installationId, installationId)));
}

// ---------------------------------------------------------------------------------------------------------
// Tokens de instalación
// ---------------------------------------------------------------------------------------------------------

export type TokenScope = { repo?: string; readOnly?: boolean };
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

/**
 * Token de instalación (1 h, cacheado hasta 5 min antes de caducar). Con `scope.repo` se limita a ese repo y,
 * con `readOnly`, a permisos de lectura: así un agente con MCP no puede escribir aunque lo intente.
 */
export async function installationToken(cfg: GitHubConfig, installationId: string, scope: TokenScope = {}): Promise<string> {
  const key = `${installationId}|${scope.repo ?? "*"}|${scope.readOnly ? "ro" : "rw"}`;
  const hit = tokenCache.get(key);
  if (hit && hit.expiresAt - 5 * 60_000 > Date.now()) return hit.token;
  const body: Record<string, unknown> = {};
  if (scope.repo) body.repositories = [scope.repo.split("/")[1]];
  if (scope.readOnly) body.permissions = { contents: "read", metadata: "read", pull_requests: "read", issues: "read" };
  const r = await ghJson<{ token: string; expires_at: string }>(
    fetchFn,
    `/app/installations/${encodeURIComponent(installationId)}/access_tokens`,
    createAppJwt(cfg.appId, cfg.privateKey),
    { method: "POST", body },
  );
  tokenCache.set(key, { token: r.token, expiresAt: Date.parse(r.expires_at) });
  return r.token;
}

/** Repos a los que tiene acceso una instalación de la App (con su token, sin limitar a un repo). */
export async function listInstallationRepos(cfg: GitHubConfig, installationId: string): Promise<RepoSummary[]> {
  const token = await installationToken(cfg, installationId, { readOnly: true });
  const out: RepoSummary[] = [];
  for (let page = 1; page <= 5; page++) {
    const r = await ghJson<{ repositories: ApiRepo[] }>(fetchFn, `/installation/repositories?per_page=100&page=${page}`, token);
    out.push(...r.repositories.map(toSummary));
    if (r.repositories.length < 100) break;
  }
  return out.sort((a, b) => (b.pushedAt ?? "").localeCompare(a.pushedAt ?? ""));
}

/** Token para operar en el repo de un equipo, solo si la instalación está vinculada a la organización. */
export async function teamGitHubToken(
  organizationId: string,
  installationId: string | null,
  scope: TokenScope = {},
): Promise<string | null> {
  const cfg = githubConfig();
  if (!cfg || !installationId || !(await isInstallationLinked(organizationId, installationId))) return null;
  return installationToken(cfg, installationId, scope);
}

/** Verifica con el `code` OAuth de la instalación que el usuario tiene acceso a ella (flujo "Setup URL"). */
export async function verifyInstallationOwnership(cfg: GitHubConfig, code: string, installationId: string) {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", "user-agent": "myoficina" },
    body: JSON.stringify({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code }),
    redirect: "error",
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string };
  if (!data.access_token) return null;
  const found = (await listUserInstallations(data.access_token)).find((i) => i.id === installationId);
  return found ? { accountLogin: found.accountLogin } : null;
}
