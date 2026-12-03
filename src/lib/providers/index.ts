import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { providerCredential } from "@/db/schema";
import { serverEnv } from "@/env";
import { decryptSecret, encryptSecret, keyHint, parseKey } from "@/lib/crypto";
import { KEYED_PROVIDERS, type KeyedProviderId, type ProviderId } from "./catalog";
import { createDemoModel } from "./demo-model";
import { withFallback } from "./fallback";
import { parseParams } from "./params";
import { isDemoEnabled, PLATFORM_KEY_ENV, resolveKeySource, type KeySource } from "./resolve";

function masterKey() {
  return parseKey(serverEnv().ENCRYPTION_KEY);
}

export function demoEnabled(): boolean {
  return isDemoEnabled(serverEnv().MYOFICINA_DEMO_PROVIDER, process.env.NODE_ENV);
}

export async function saveCredential(
  organizationId: string,
  provider: KeyedProviderId,
  apiKey: string,
  userId: string,
) {
  const values = {
    encryptedKey: encryptSecret(apiKey.trim(), masterKey()),
    keyHint: keyHint(apiKey),
    createdBy: userId,
    updatedAt: new Date(),
  };
  await db
    .insert(providerCredential)
    .values({ id: crypto.randomUUID(), organizationId, provider, ...values })
    .onConflictDoUpdate({
      target: [providerCredential.organizationId, providerCredential.provider],
      set: values,
    });
}

export async function deleteCredential(organizationId: string, provider: KeyedProviderId) {
  await db
    .delete(providerCredential)
    .where(and(eq(providerCredential.organizationId, organizationId), eq(providerCredential.provider, provider)));
}

export type ProviderStatus = {
  provider: KeyedProviderId;
  /** Pista de la clave de la organización (últimos 4), o null. */
  orgKeyHint: string | null;
  hasPlatformKey: boolean;
};

/** Estado de cada proveedor para la pantalla de ajustes. Nunca devuelve claves. */
export async function listProviderStatus(organizationId: string): Promise<ProviderStatus[]> {
  const rows = await db
    .select({ provider: providerCredential.provider, keyHint: providerCredential.keyHint })
    .from(providerCredential)
    .where(eq(providerCredential.organizationId, organizationId));
  const env = serverEnv();
  return KEYED_PROVIDERS.map((provider) => ({
    provider,
    orgKeyHint: rows.find((r) => r.provider === provider)?.keyHint ?? null,
    hasPlatformKey: Boolean(env[PLATFORM_KEY_ENV[provider]]),
  }));
}

/** Proveedores con los que esta organización puede crear agentes ahora mismo. */
export async function availableProviders(organizationId: string): Promise<ProviderId[]> {
  const status = await listProviderStatus(organizationId);
  const keyed = status.filter((s) => s.orgKeyHint || s.hasPlatformKey).map((s) => s.provider);
  return demoEnabled() ? [...keyed, "demo"] : keyed;
}

async function keySource(organizationId: string, provider: KeyedProviderId): Promise<KeySource> {
  const [row] = await db
    .select({ encryptedKey: providerCredential.encryptedKey })
    .from(providerCredential)
    .where(and(eq(providerCredential.organizationId, organizationId), eq(providerCredential.provider, provider)))
    .limit(1);
  const orgKey = row ? decryptSecret(row.encryptedKey, masterKey()) : null;
  return resolveKeySource(orgKey, serverEnv()[PLATFORM_KEY_ENV[provider]]);
}

export class MissingCredentialError extends Error {
  constructor(public provider: ProviderId) {
    super(`Sin clave para ${provider}`);
  }
}

/**
 * Modelo listo para `streamText`. Se instancia por petición con la clave que toque:
 * nunca se usa el proveedor global del AI SDK (que enviaría las peticiones a un gateway de terceros).
 */
export async function getLanguageModel(
  organizationId: string,
  agent: { provider: string; model: string; name: string; params?: unknown },
) {
  const primary = await baseModel(organizationId, agent);
  // Modelo de respaldo (parámetros del agente): solo si está configurado, es distinto y tiene clave.
  const p = parseParams(agent.params);
  if (!p.fallbackProvider || !p.fallbackModel || (p.fallbackProvider === agent.provider && p.fallbackModel === agent.model)) return primary;
  try {
    const backup = await baseModel(organizationId, { provider: p.fallbackProvider, model: p.fallbackModel, name: agent.name });
    return withFallback(primary, backup, (err) =>
      console.warn("[providers] el modelo principal falló; se usa el de respaldo", {
        agent: agent.name,
        primary: `${agent.provider}/${agent.model}`,
        fallback: `${p.fallbackProvider}/${p.fallbackModel}`,
        error: err instanceof Error ? err.message.slice(0, 200) : String(err),
      }),
    );
  } catch {
    return primary;
  }
}

async function baseModel(organizationId: string, agent: { provider: string; model: string; name: string }) {
  if (agent.provider === "demo") {
    if (!demoEnabled()) throw new MissingCredentialError("demo");
    return createDemoModel(agent.name);
  }
  if (agent.provider !== "anthropic" && agent.provider !== "openai") {
    throw new MissingCredentialError(agent.provider as ProviderId);
  }
  const source = await keySource(organizationId, agent.provider);
  if (source.kind === "none") throw new MissingCredentialError(agent.provider);
  return agent.provider === "anthropic"
    ? createAnthropic({ apiKey: source.apiKey })(agent.model)
    : createOpenAI({ apiKey: source.apiKey })(agent.model);
}
