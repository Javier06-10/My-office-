import "server-only";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { providerCredential } from "@/db/schema";
import { serverEnv } from "@/env";
import { decryptSecret, encryptSecret, keyHint, parseKey } from "@/lib/crypto";
import { trustedOrigins } from "@/lib/mcp";
import { checkMcpUrl } from "@/lib/mcp/policy";
import { assertWithinBudget } from "@/lib/usage/budget";
import { withMeter, type UsageContext } from "@/lib/usage/meter";
import { isKeyedProvider, KEYED_PROVIDERS, providerUsesBaseUrl, type KeyedProviderId, type ProviderId } from "./catalog";
import { createDemoModel } from "./demo-model";
import { withFallback } from "./fallback";
import { parseParams } from "./params";
import { isDemoEnabled, PLATFORM_KEY_ENV, resolveKeySource, type KeySource } from "./resolve";

const PROVIDER_BASE_URLS: Partial<Record<KeyedProviderId, string>> = {
  google: "https://generativelanguage.googleapis.com/v1beta/openai/",
  openrouter: "https://openrouter.ai/api/v1",
};

function masterKey() {
  return parseKey(serverEnv().ENCRYPTION_KEY);
}

export function demoEnabled(): boolean {
  return isDemoEnabled(serverEnv().MYOFICINA_DEMO_PROVIDER, process.env.NODE_ENV);
}

/** Valida la URL base de un proveedor compatible con OpenAI (https obligatorio salvo localhost en dev u orígenes de confianza). */
export function validateProviderBaseUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  const origins = [...trustedOrigins()];
  if (process.env.NODE_ENV !== "production") {
    try {
      const u = new URL(trimmed);
      if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) {
        origins.push(u.origin);
      }
    } catch {
      return null;
    }
  }
  const check = checkMcpUrl(trimmed, origins);
  return check.ok ? check.url.toString().replace(/\/+$/, "") : null;
}

export async function saveCredential(
  organizationId: string,
  provider: KeyedProviderId,
  apiKey: string,
  userId: string,
  baseUrl?: string | null,
) {
  const cleanKey = apiKey.trim();
  const storedKey = cleanKey || (providerUsesBaseUrl(provider) ? "local" : "");
  const values = {
    encryptedKey: encryptSecret(storedKey, masterKey()),
    keyHint: cleanKey ? keyHint(cleanKey) : "local",
    baseUrl: providerUsesBaseUrl(provider) ? (baseUrl?.trim() || null) : null,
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
  /** URL base guardada por la organización (solo `openai-compatible`), o null. */
  orgBaseUrl: string | null;
  hasPlatformKey: boolean;
};

/** Estado de cada proveedor para la pantalla de ajustes. Nunca devuelve claves. */
export async function listProviderStatus(organizationId: string): Promise<ProviderStatus[]> {
  const rows = await db
    .select({ provider: providerCredential.provider, keyHint: providerCredential.keyHint, baseUrl: providerCredential.baseUrl })
    .from(providerCredential)
    .where(eq(providerCredential.organizationId, organizationId));
  const env = serverEnv();
  return KEYED_PROVIDERS.map((provider) => {
    const row = rows.find((r) => r.provider === provider);
    const hasPlatformKey =
      provider === "openai-compatible"
        ? Boolean(env.OPENAI_COMPATIBLE_BASE_URL)
        : Boolean(env[PLATFORM_KEY_ENV[provider]]);
    return {
      provider,
      orgKeyHint: row?.keyHint ?? null,
      orgBaseUrl: row?.baseUrl ?? null,
      hasPlatformKey,
    };
  });
}

/** Proveedores con los que esta organización puede crear agentes ahora mismo. */
export async function availableProviders(organizationId: string): Promise<ProviderId[]> {
  const status = await listProviderStatus(organizationId);
  const keyed = status
    .filter((s) => (s.provider === "openai-compatible" ? Boolean(s.orgBaseUrl || s.hasPlatformKey) : Boolean(s.orgKeyHint || s.hasPlatformKey)))
    .map((s) => s.provider);
  return demoEnabled() ? [...keyed, "demo"] : keyed;
}

async function credentialOf(
  organizationId: string,
  provider: KeyedProviderId,
): Promise<{ source: KeySource; baseUrl: string | null }> {
  const [row] = await db
    .select({ encryptedKey: providerCredential.encryptedKey, baseUrl: providerCredential.baseUrl })
    .from(providerCredential)
    .where(and(eq(providerCredential.organizationId, organizationId), eq(providerCredential.provider, provider)))
    .limit(1);
  const orgKey = row ? decryptSecret(row.encryptedKey, masterKey()) : null;
  const env = serverEnv();
  const source = resolveKeySource(orgKey, env[PLATFORM_KEY_ENV[provider]]);
  const baseUrl = row?.baseUrl ?? (provider === "openai-compatible" ? (env.OPENAI_COMPATIBLE_BASE_URL ?? null) : null);
  return { source, baseUrl };
}

export class MissingCredentialError extends Error {
  constructor(public provider: ProviderId) {
    super(`Sin clave para ${provider}`);
  }
}

/**
 * Modelo listo para `streamText`. Se instancia por petición con la clave que toque:
 * nunca se usa el proveedor global del AI SDK (que enviaría las peticiones a un gateway de terceros).
 *
 * `usage` dice a qué se carga el gasto. Es obligatorio: el modelo que se devuelve ya anota su consumo y respeta
 * el tope mensual en cada llamada. Lanza `BudgetExceededError` si la organización ya está en el tope.
 */
export async function getLanguageModel(
  organizationId: string,
  agent: { provider: string; model: string; name: string; params?: unknown },
  usage: UsageContext,
): Promise<LanguageModelV4> {
  if (agent.provider !== "demo") await assertWithinBudget(organizationId);
  // El principal y el de respaldo llevan cada uno su contador: el gasto se anota al que de verdad respondió.
  const metered = async (m: { provider: string; model: string; name: string }) =>
    withMeter(await baseModel(organizationId, m), { organizationId, provider: m.provider, model: m.model, context: usage });
  const primary = await metered(agent);
  // Modelo de respaldo (parámetros del agente): solo si está configurado, es distinto y tiene clave.
  const p = parseParams(agent.params);
  if (!p.fallbackProvider || !p.fallbackModel || (p.fallbackProvider === agent.provider && p.fallbackModel === agent.model)) return primary;
  try {
    const backup = await metered({ provider: p.fallbackProvider, model: p.fallbackModel, name: agent.name });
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
  if (!isKeyedProvider(agent.provider)) {
    throw new MissingCredentialError(agent.provider as ProviderId);
  }
  const { source, baseUrl } = await credentialOf(organizationId, agent.provider);
  if (agent.provider === "openai-compatible") {
    if (!baseUrl) throw new MissingCredentialError("openai-compatible");
    const apiKey = source.kind === "none" ? "local" : source.apiKey;
    return createOpenAI({ apiKey, baseURL: baseUrl }).chat(agent.model);
  }
  if (source.kind === "none") throw new MissingCredentialError(agent.provider);
  if (agent.provider === "anthropic") return createAnthropic({ apiKey: source.apiKey })(agent.model);
  if (agent.provider === "openai") return createOpenAI({ apiKey: source.apiKey })(agent.model);
  const endpoint = PROVIDER_BASE_URLS[agent.provider];
  return createOpenAI({ apiKey: source.apiKey, baseURL: endpoint }).chat(agent.model);
}
