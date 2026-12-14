import type { KeyedProviderId } from "./catalog";

export type KeySource =
  | { kind: "organization"; apiKey: string }
  | { kind: "platform"; apiKey: string }
  | { kind: "none" };

/**
 * De dónde sale la clave de un proveedor. Primero la de la organización (auto-alojado, "trae tu clave");
 * si no tiene, la de la plataforma (versión alojada). Función pura para poder probarla.
 */
export function resolveKeySource(orgKey: string | null | undefined, platformKey: string | null | undefined): KeySource {
  if (orgKey) return { kind: "organization", apiKey: orgKey };
  if (platformKey) return { kind: "platform", apiKey: platformKey };
  return { kind: "none" };
}

export function isDemoEnabled(flag: "true" | "false" | undefined, nodeEnv: string | undefined): boolean {
  if (flag === "true") return true;
  if (flag === "false") return false;
  return nodeEnv !== "production";
}

export const PLATFORM_KEY_ENV: Record<
  KeyedProviderId,
  "ANTHROPIC_API_KEY" | "OPENAI_API_KEY" | "GOOGLE_API_KEY" | "OPENROUTER_API_KEY" | "OPENAI_COMPATIBLE_API_KEY"
> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  google: "GOOGLE_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  "openai-compatible": "OPENAI_COMPATIBLE_API_KEY",
};
