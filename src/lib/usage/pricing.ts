/**
 * Cálculo puro de consumo de tokens y coste estimado en USD (sin BD ni red).
 * Los precios están en USD por millón de tokens; el resultado se guarda en microdólares (1 USD = 1_000_000)
 * para evitar errores de coma flotante al sumar miles de llamadas.
 */
import type { LanguageModelUsage } from "ai";

export const USAGE_SOURCES = ["chat", "task_plan", "task_step", "task_summary", "meeting"] as const;
export type UsageSource = (typeof USAGE_SOURCES)[number];

export type NormalizedUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
};

type ModelRate = {
  /** USD por 1M de tokens de entrada sin caché. */
  inputPerM: number;
  /** USD por 1M de tokens de salida (incluye razonamiento). */
  outputPerM: number;
  /** USD por 1M de tokens de entrada servidos desde caché (por defecto ~10% de entrada). */
  cachedInputPerM?: number;
};

/** Tarifas orientativas por familia de modelo (orden: las reglas más específicas primero). */
const RATES: { provider: string; match: RegExp; rate: ModelRate }[] = [
  // Anthropic
  { provider: "anthropic", match: /opus/i, rate: { inputPerM: 15, outputPerM: 75, cachedInputPerM: 1.5 } },
  { provider: "anthropic", match: /sonnet/i, rate: { inputPerM: 3, outputPerM: 15, cachedInputPerM: 0.3 } },
  { provider: "anthropic", match: /haiku/i, rate: { inputPerM: 0.8, outputPerM: 4, cachedInputPerM: 0.08 } },
  // OpenAI
  { provider: "openai", match: /mini|nano|luna/i, rate: { inputPerM: 0.4, outputPerM: 1.6, cachedInputPerM: 0.1 } },
  { provider: "openai", match: /astra|pro/i, rate: { inputPerM: 10, outputPerM: 40, cachedInputPerM: 2.5 } },
  { provider: "openai", match: /gpt-|o[134]/i, rate: { inputPerM: 2.5, outputPerM: 10, cachedInputPerM: 0.625 } },
  // Google Gemini
  { provider: "google", match: /flash-lite/i, rate: { inputPerM: 0.1, outputPerM: 0.4, cachedInputPerM: 0.025 } },
  { provider: "google", match: /flash/i, rate: { inputPerM: 0.3, outputPerM: 2.5, cachedInputPerM: 0.075 } },
  { provider: "google", match: /pro/i, rate: { inputPerM: 1.25, outputPerM: 10, cachedInputPerM: 0.31 } },
];

const DEFAULT_RATE: Record<string, ModelRate> = {
  anthropic: { inputPerM: 3, outputPerM: 15, cachedInputPerM: 0.3 },
  openai: { inputPerM: 2.5, outputPerM: 10, cachedInputPerM: 0.625 },
  google: { inputPerM: 0.3, outputPerM: 2.5, cachedInputPerM: 0.075 },
};

function safeInt(v: number | undefined): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return 0;
  return Math.round(v);
}

/** Normaliza la estructura de uso del AI SDK a enteros no negativos. */
export function normalizeUsage(usage: Partial<LanguageModelUsage> | null | undefined): NormalizedUsage {
  if (!usage) return { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, reasoningTokens: 0, totalTokens: 0 };
  const inputTokens = safeInt(usage.inputTokens);
  const outputTokens = safeInt(usage.outputTokens);
  const cachedInputTokens = Math.min(inputTokens, safeInt(usage.inputTokenDetails?.cacheReadTokens));
  const reasoningTokens = safeInt(usage.outputTokenDetails?.reasoningTokens);
  const totalTokens = Math.max(safeInt(usage.totalTokens), inputTokens + outputTokens);
  return { inputTokens, outputTokens, cachedInputTokens, reasoningTokens, totalTokens };
}

/** Estima el coste en microdólares USD (entero). El proveedor `demo` siempre cuesta 0. */
export function estimateCostMicros(provider: string, model: string, usage: NormalizedUsage): number {
  if (provider === "demo") return 0;
  const matched = RATES.find((r) => r.provider === provider && r.match.test(model))?.rate ?? DEFAULT_RATE[provider];
  if (!matched) return 0;
  const cached = Math.min(usage.inputTokens, usage.cachedInputTokens);
  const uncached = Math.max(0, usage.inputTokens - cached);
  const cachedRate = matched.cachedInputPerM ?? matched.inputPerM * 0.1;
  // USD = (tokens / 1_000_000) * ratePerM → microUSD = tokens * ratePerM
  const micros = uncached * matched.inputPerM + cached * cachedRate + usage.outputTokens * matched.outputPerM;
  return Math.max(0, Math.round(micros));
}

/** Formatea microdólares en una cadena legible (`$0.00`, `$0.0042`, `$1.25`). */
export function formatUsdFromMicros(micros: number): string {
  const usd = Math.max(0, micros) / 1_000_000;
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}
