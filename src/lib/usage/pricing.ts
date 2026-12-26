/**
 * Cálculo puro de consumo de tokens y coste estimado en USD (sin BD ni red).
 * Los precios están en USD por millón de tokens; el resultado se guarda en microdólares (1 USD = 1_000_000)
 * para evitar errores de coma flotante al sumar miles de llamadas.
 */
import type { LanguageModelUsage } from "ai";

export const USAGE_SOURCES = ["chat", "draft", "task_plan", "task_step", "task_summary", "president", "meeting"] as const;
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
  /** USD por 1M de tokens de entrada servidos desde caché. */
  cachedInputPerM: number;
  /** Algunos modelos cobran más si la petición (toda la entrada, caché incluida) pasa de cierto tamaño. */
  long?: { over: number; inputPerM: number; outputPerM: number; cachedInputPerM: number };
};

const rate = (inputPerM: number, outputPerM: number, cachedInputPerM: number, long?: ModelRate["long"]): ModelRate => ({
  inputPerM,
  outputPerM,
  cachedInputPerM,
  ...(long ? { long } : {}),
});
/** OpenAI: por encima de 272.000 tokens, entrada y caché ×2 y salida ×1,5. */
const openaiRate = (i: number, o: number, c: number) => rate(i, o, c, { over: 272_000, inputPerM: i * 2, outputPerM: o * 1.5, cachedInputPerM: c * 2 });

/**
 * Tarifas públicas, tramo estándar (las reglas más específicas, primero). Consultadas el 26-dic-2026:
 * platform.claude.com/docs/en/about-claude/pricing · developers.openai.com/api/docs/pricing ·
 * ai.google.dev/gemini-api/docs/pricing. Gemini 2.5 Pro y Flash ya no salen en esa página: son las últimas
 * conocidas. Si un proveedor cambia precios, hay que actualizar esta tabla: de ella depende el tope de gasto.
 */
const RATES: { provider: string; match: RegExp; rate: ModelRate }[] = [
  // Anthropic
  { provider: "anthropic", match: /(fable|mythos)-5-[2-9]/, rate: rate(8, 40, 0.2) },
  { provider: "anthropic", match: /(fable|mythos)-5-1/, rate: rate(10, 50, 0.25) },
  { provider: "anthropic", match: /fable|mythos/, rate: rate(10, 50, 1) },
  { provider: "anthropic", match: /opus-5-[5-9]/, rate: rate(4, 20, 0.2) },
  { provider: "anthropic", match: /opus-(4-[5-9]|5)/, rate: rate(5, 25, 0.5) },
  { provider: "anthropic", match: /opus/, rate: rate(15, 75, 1.5) },
  { provider: "anthropic", match: /sonnet-5-[5-9]/, rate: rate(2, 10, 0.1) },
  { provider: "anthropic", match: /sonnet-5/, rate: rate(2, 10, 0.2) },
  { provider: "anthropic", match: /sonnet/, rate: rate(3, 15, 0.3) },
  {
    provider: "anthropic",
    match: /haiku-5-[5-9]/,
    rate: rate(0.1, 0.5, 0.01, { over: 100_000, inputPerM: 0.5, outputPerM: 2.5, cachedInputPerM: 0.05 }),
  },
  { provider: "anthropic", match: /haiku/, rate: rate(1, 5, 0.1) },
  // OpenAI
  { provider: "openai", match: /^gpt-6\.[2-9]-astra/, rate: openaiRate(8, 40, 0.4) },
  { provider: "openai", match: /^gpt-6.*astra/, rate: openaiRate(10, 50, 1) },
  { provider: "openai", match: /^gpt-6\.\d-sol/, rate: openaiRate(2, 10, 0.1) },
  { provider: "openai", match: /^gpt-6-sol/, rate: openaiRate(2, 10, 0.2) },
  { provider: "openai", match: /^gpt-6.*terra/, rate: openaiRate(1, 5, 0.05) },
  { provider: "openai", match: /^gpt-6.*luna/, rate: openaiRate(0.1, 0.5, 0.01) },
  { provider: "openai", match: /^gpt-5\.6-terra/, rate: openaiRate(2, 12, 0.2) },
  { provider: "openai", match: /^gpt-5\.6-luna/, rate: openaiRate(0.2, 1.2, 0.02) },
  { provider: "openai", match: /^gpt-5\.4-mini/, rate: rate(0.75, 4.5, 0.075) },
  { provider: "openai", match: /^gpt-5\.4-nano/, rate: rate(0.2, 1.25, 0.02) },
  { provider: "openai", match: /^gpt-5\.4/, rate: openaiRate(2.5, 15, 0.25) },
  // Google Gemini
  { provider: "google", match: /3\.1-flash-lite/, rate: rate(0.25, 1.5, 0.025) },
  { provider: "google", match: /3\.5-flash-lite/, rate: rate(0.3, 2.5, 0.03) },
  { provider: "google", match: /2\.5-flash-lite/, rate: rate(0.1, 0.4, 0.01) },
  { provider: "google", match: /2\.5-flash/, rate: rate(0.3, 2.5, 0.075) },
  { provider: "google", match: /flash/, rate: rate(1.5, 7.5, 0.15) },
  { provider: "google", match: /2\.5-pro/, rate: rate(1.25, 10, 0.31, { over: 200_000, inputPerM: 2.5, outputPerM: 15, cachedInputPerM: 0.625 }) },
  { provider: "google", match: /3\.1-pro/, rate: rate(2, 12, 0.2, { over: 200_000, inputPerM: 4, outputPerM: 18, cachedInputPerM: 0.4 }) },
];

/** Modelo que no está en la tabla: tarifa alta a propósito, para que el tope frene antes y no después. */
const DEFAULT_RATE: Record<string, ModelRate> = {
  anthropic: rate(8, 40, 0.8),
  openai: openaiRate(5, 30, 0.5),
  google: rate(4, 20, 0.4),
};

/**
 * Tarifa de un modelo, o null si no se conoce (servidores compatibles con OpenAI y modelos de terceros en
 * OpenRouter). Los de OpenRouter llevan el fabricante delante (`anthropic/claude-sonnet-4.5`): se usa la suya.
 */
function rateOf(provider: string, model: string): ModelRate | null {
  let vendor = provider;
  let id = model.toLowerCase();
  if (provider === "openrouter") {
    const slash = id.indexOf("/");
    if (slash < 0) return null;
    vendor = id.slice(0, slash);
    id = id.slice(slash + 1);
  }
  if (vendor === "anthropic") id = id.replace(/\./g, "-");
  return RATES.find((r) => r.provider === vendor && r.match.test(id))?.rate ?? DEFAULT_RATE[vendor] ?? null;
}

/** ¿Se puede estimar el coste en dólares de este modelo? El demo cuenta como conocido: cuesta 0. */
export function isPriced(provider: string, model: string): boolean {
  return provider === "demo" || rateOf(provider, model) !== null;
}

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

/** Estima el coste de UNA llamada en microdólares USD (entero). El proveedor `demo` siempre cuesta 0. */
export function estimateCostMicros(provider: string, model: string, usage: NormalizedUsage): number {
  if (provider === "demo") return 0;
  const base = rateOf(provider, model);
  if (!base) return 0;
  const matched = base.long && usage.inputTokens > base.long.over ? base.long : base;
  const cached = Math.min(usage.inputTokens, usage.cachedInputTokens);
  const uncached = Math.max(0, usage.inputTokens - cached);
  // USD = (tokens / 1_000_000) * ratePerM → microUSD = tokens * ratePerM
  const micros = uncached * matched.inputPerM + cached * matched.cachedInputPerM + usage.outputTokens * matched.outputPerM;
  return Math.max(0, Math.round(micros));
}

/** Formatea microdólares en una cadena legible (`$0.00`, `$0.0042`, `$1.25`). */
export function formatUsdFromMicros(micros: number): string {
  const usd = Math.max(0, micros) / 1_000_000;
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}
