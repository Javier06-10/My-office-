import { createHmac, createSign, timingSafeEqual } from "node:crypto";

/**
 * Piezas puras/sin estado de la integración con GitHub (App). Sin BD ni variables de entorno: se pasan como
 * argumentos para poder probarlas. Las llamadas siempre van a api.github.com (host fijo, no de usuario).
 */
export const GITHUB_API = "https://api.github.com";

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

/** JWT RS256 de la App (máx. 10 min según GitHub; se usa 9 y se antedata 60 s por desfase de relojes). */
export function createAppJwt(appId: string, privateKeyPem: string, nowSec = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify({ iat: nowSec - 60, exp: nowSec + 9 * 60, iss: appId }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);
  return `${header}.${payload}.${b64url(signer.sign(privateKeyPem))}`;
}

/**
 * `state` firmado para el viaje a GitHub y vuelta: ata la instalación a la organización y al usuario que la
 * inició, y caduca. Evita que alguien nos haga vincular su instalación a otra organización (CSRF).
 */
export type InstallState = { orgId: string; userId: string; lang: string; exp: number };

export function signState(state: InstallState, secret: Buffer | string): string {
  const body = b64url(JSON.stringify(state));
  const mac = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function verifyState(token: string, secret: Buffer | string, nowMs = Date.now()): InstallState | null {
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", secret).update(body).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as InstallState;
    if (typeof s.exp !== "number" || s.exp < nowMs) return null;
    if (typeof s.orgId !== "string" || typeof s.userId !== "string" || typeof s.lang !== "string") return null;
    return s;
  } catch {
    return null;
  }
}

/** "owner/repo" válido según las reglas de GitHub. */
export function isRepoFullName(v: string): boolean {
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/.test(v) && !v.endsWith(".git");
}

/** Nombre de rama válido y prudente para las ramas que crea MyOficina. */
export function branchNameFor(title: string, taskId: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `myoficina/${slug || "tarea"}-${taskId.slice(0, 8)}`;
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export class GitHubError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Llamada JSON a la API de GitHub. `path` siempre relativo a api.github.com. */
export async function ghJson<T>(
  fetchFn: FetchLike,
  path: string,
  token: string,
  init: { method?: string; body?: unknown; tokenType?: "Bearer" | "token" } = {},
): Promise<T> {
  if (!path.startsWith("/")) throw new Error("ruta de GitHub inválida");
  const res = await fetchFn(`${GITHUB_API}${path}`, {
    method: init.method ?? "GET",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `${init.tokenType ?? "Bearer"} ${token}`,
      "x-github-api-version": "2022-11-28",
      "user-agent": "myoficina",
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    redirect: "error",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new GitHubError(res.status, `GitHub ${res.status} en ${path}: ${text.slice(0, 300)}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}
