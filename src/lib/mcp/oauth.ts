import "server-only";
import { randomBytes } from "node:crypto";
import {
  auth,
  type OAuthAuthorizationServerInformation,
  type OAuthClientInformation,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthTokens,
} from "@ai-sdk/mcp";
import { and, eq } from "drizzle-orm";
import { createGuardedFetch } from "guarded-fetch";
import { db } from "@/db";
import { mcpServer } from "@/db/schema";
import { serverEnv } from "@/env";
import { decryptSecret, encryptSecret, parseKey } from "@/lib/crypto";

/**
 * OAuth 2.1 para conectores MCP (Notion, Linear, Slack…): registro dinámico del cliente, PKCE y tokens que se
 * renuevan solos. Todo el estado (tokens, cliente, verificador, `state`) se guarda CIFRADO en la fila del
 * servidor; nunca llega al navegador. El `state` lleva el id del conector para encontrarlo en la vuelta y se
 * compara con el guardado (anti-CSRF).
 */
type OAuthState = {
  tokens?: OAuthTokens;
  client?: OAuthClientInformation;
  dynamic?: boolean;
  verifier?: string;
  state?: string;
  server?: OAuthAuthorizationServerInformation;
};

const key = () => parseKey(serverEnv().ENCRYPTION_KEY);

export function oauthRedirectUrl(): string {
  return `${serverEnv().BETTER_AUTH_URL.replace(/\/$/, "")}/api/connectors/oauth/callback`;
}

async function load(serverId: string): Promise<OAuthState> {
  const [row] = await db.select({ enc: mcpServer.encryptedOauth }).from(mcpServer).where(eq(mcpServer.id, serverId)).limit(1);
  if (!row?.enc) return {};
  try {
    return JSON.parse(decryptSecret(row.enc, key())) as OAuthState;
  } catch {
    return {};
  }
}

async function save(serverId: string, patch: Partial<OAuthState>) {
  const next = { ...(await load(serverId)), ...patch };
  await db.update(mcpServer).set({ encryptedOauth: encryptSecret(JSON.stringify(next), key()), updatedAt: new Date() }).where(eq(mcpServer.id, serverId));
}

/** Proveedor OAuth de un conector, respaldado por su fila (cifrada). */
export class StoredOAuthProvider implements OAuthClientProvider {
  /** URL a la que hay que mandar al usuario para iniciar sesión (la rellena la librería). */
  authorizationUrl: URL | null = null;

  constructor(private readonly serverId: string) {}

  get redirectUrl() {
    return oauthRedirectUrl();
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "MyOficina",
      redirect_uris: [oauthRedirectUrl()],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    } as OAuthClientMetadata;
  }

  async tokens() {
    return (await load(this.serverId)).tokens;
  }
  async saveTokens(tokens: OAuthTokens) {
    await save(this.serverId, { tokens });
  }
  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url;
  }
  async saveCodeVerifier(verifier: string) {
    await save(this.serverId, { verifier });
  }
  async codeVerifier() {
    const v = (await load(this.serverId)).verifier;
    if (!v) throw new Error("Falta el verificador PKCE");
    return v;
  }
  async clientInformation() {
    return (await load(this.serverId)).client;
  }
  async isClientInformationDynamicallyRegistered() {
    return Boolean((await load(this.serverId)).dynamic);
  }
  async saveClientInformation(client: OAuthClientInformation) {
    await save(this.serverId, { client, dynamic: true });
  }
  async authorizationServerInformation() {
    return (await load(this.serverId)).server;
  }
  async saveAuthorizationServerInformation(server: OAuthAuthorizationServerInformation) {
    await save(this.serverId, { server });
  }
  async state() {
    const s = `${this.serverId}.${randomBytes(18).toString("base64url")}`;
    await save(this.serverId, { state: s });
    return s;
  }
  async storedState() {
    return (await load(this.serverId)).state;
  }
  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier") {
    if (scope === "all") await save(this.serverId, { tokens: undefined, client: undefined, dynamic: undefined, verifier: undefined, server: undefined });
    else if (scope === "client") await save(this.serverId, { client: undefined, dynamic: undefined });
    else if (scope === "tokens") await save(this.serverId, { tokens: undefined });
    else await save(this.serverId, { verifier: undefined });
  }
}

/** Empieza el inicio de sesión: devuelve la URL del servicio a la que mandar al usuario (o null si ya vale). */
export async function startOAuth(organizationId: string, serverId: string, trustedOrigins: string[]): Promise<string | null> {
  const [s] = await db
    .select({ id: mcpServer.id, url: mcpServer.url })
    .from(mcpServer)
    .where(and(eq(mcpServer.organizationId, organizationId), eq(mcpServer.id, serverId)))
    .limit(1);
  if (!s) throw new Error("Conector no válido");
  const provider = new StoredOAuthProvider(s.id);
  const fetchFn = createGuardedFetch({ trustedOrigins });
  try {
    const result = await auth(provider, { serverUrl: s.url, fetchFn });
    if (result === "AUTHORIZED") {
      await db.update(mcpServer).set({ status: "connected", lastError: null }).where(eq(mcpServer.id, s.id));
      return null;
    }
    return provider.authorizationUrl?.toString() ?? null;
  } finally {
    await fetchFn.close();
  }
}

/**
 * Vuelta del servicio con `code` y `state`. Comprueba que el `state` es el guardado y que el conector es de la
 * organización de quien vuelve; luego cambia el código por tokens. Devuelve el id del conector.
 */
export async function finishOAuth(organizationId: string, state: string, code: string, trustedOrigins: string[]): Promise<string> {
  const serverId = state.split(".")[0] ?? "";
  const [s] = await db
    .select({ id: mcpServer.id, url: mcpServer.url })
    .from(mcpServer)
    .where(and(eq(mcpServer.organizationId, organizationId), eq(mcpServer.id, serverId)))
    .limit(1);
  if (!s) throw new Error("Conector no válido");
  const stored = (await load(s.id)).state;
  if (!stored || stored !== state) throw new Error("state no válido");
  const provider = new StoredOAuthProvider(s.id);
  const fetchFn = createGuardedFetch({ trustedOrigins });
  try {
    const result = await auth(provider, { serverUrl: s.url, authorizationCode: code, callbackState: state, fetchFn });
    if (result !== "AUTHORIZED") throw new Error("No se completó la autorización");
    await save(s.id, { state: undefined, verifier: undefined });
    await db.update(mcpServer).set({ status: "connected", lastError: null, lastCheckedAt: new Date() }).where(eq(mcpServer.id, s.id));
    return s.id;
  } finally {
    await fetchFn.close();
  }
}

/** App propia del usuario (servicios sin registro dinámico): se guarda como cliente ya registrado. */
export async function presetOAuthClient(serverId: string, client: { clientId: string; clientSecret?: string }) {
  await save(serverId, { client: { client_id: client.clientId, client_secret: client.clientSecret }, dynamic: false });
}

/** ¿Hay tokens guardados? (sin red). */
export async function hasOAuthTokens(serverId: string): Promise<boolean> {
  return Boolean((await load(serverId)).tokens?.access_token);
}
