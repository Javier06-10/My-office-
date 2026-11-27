/**
 * Proveedores de modelos que soporta MyOficina y modelos sugeridos.
 * Se puede escribir cualquier otro id de modelo: la lista solo ayuda a elegir.
 * "demo" es un modelo de eco local, sin red ni clave, para probar la app (desactivado en producción
 * salvo que se active a propósito con MYOFICINA_DEMO_PROVIDER=true).
 */
export const PROVIDERS = ["anthropic", "openai", "demo"] as const;
export type ProviderId = (typeof PROVIDERS)[number];

/** Proveedores que necesitan clave de API (los que se configuran en Ajustes). */
export const KEYED_PROVIDERS = ["anthropic", "openai"] as const satisfies readonly ProviderId[];
export type KeyedProviderId = (typeof KEYED_PROVIDERS)[number];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  demo: "Demo",
};

export const SUGGESTED_MODELS: Record<ProviderId, readonly string[]> = {
  anthropic: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"],
  openai: ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6-luna", "gpt-5.4-mini"],
  demo: ["eco"],
};

export const DEFAULT_MODEL: Record<ProviderId, string> = {
  anthropic: "claude-sonnet-5-5",
  openai: "gpt-6.2-sol",
  demo: "eco",
};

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
