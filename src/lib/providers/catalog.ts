/**
 * Proveedores de modelos que soporta MyOficina y modelos sugeridos.
 * Se puede escribir cualquier otro id de modelo: la lista solo ayuda a elegir.
 * "demo" es un modelo de eco local, sin red ni clave, para probar la app (desactivado en producción
 * salvo que se active a propósito con MYOFICINA_DEMO_PROVIDER=true).
 */
export const PROVIDERS = ["anthropic", "openai", "google", "openrouter", "openai-compatible", "demo"] as const;
export type ProviderId = (typeof PROVIDERS)[number];

/** Proveedores configurables con clave o endpoint (los que aparecen en Ajustes → Proveedores). */
export const KEYED_PROVIDERS = [
  "anthropic",
  "openai",
  "google",
  "openrouter",
  "openai-compatible",
] as const satisfies readonly ProviderId[];
export type KeyedProviderId = (typeof KEYED_PROVIDERS)[number];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google Gemini",
  openrouter: "OpenRouter",
  "openai-compatible": "OpenAI-compatible (Ollama / vLLM / DeepSeek)",
  demo: "Demo",
};

export const SUGGESTED_MODELS: Record<ProviderId, readonly string[]> = {
  anthropic: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"],
  openai: ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna", "gpt-5.4-mini"],
  google: ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"],
  openrouter: ["anthropic/claude-sonnet-4.5", "openai/gpt-5.4-mini", "google/gemini-2.5-flash", "deepseek/deepseek-r1"],
  "openai-compatible": ["llama3.2", "qwen2.5-coder", "deepseek-r1"],
  demo: ["eco"],
};

export const DEFAULT_MODEL: Record<ProviderId, string> = {
  anthropic: "claude-sonnet-5-5",
  openai: "gpt-6.2-sol",
  google: "gemini-2.5-flash",
  openrouter: "google/gemini-2.5-flash",
  "openai-compatible": "llama3.2",
  demo: "eco",
};

/** Indica si este proveedor requiere una URL base configurable por el usuario (Ollama, LM Studio, vLLM…). */
export function providerUsesBaseUrl(provider: KeyedProviderId): boolean {
  return provider === "openai-compatible";
}

export function isProvider(value: string): value is ProviderId {
  return (PROVIDERS as readonly string[]).includes(value);
}

export function isKeyedProvider(value: string): value is KeyedProviderId {
  return (KEYED_PROVIDERS as readonly string[]).includes(value);
}

/** Id de modelo razonable: letras, números, puntos, guiones, dos puntos, barras y guion bajo. */
export function isValidModelId(model: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/.test(model);
}
