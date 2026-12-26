import { describe, expect, it } from "vitest";
import { estimateCostMicros, formatUsdFromMicros, isPriced, normalizeUsage } from "./pricing";

describe("usage pricing", () => {
  it("normaliza valores indefinidos o negativos del AI SDK", () => {
    expect(normalizeUsage(undefined)).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      reasoningTokens: 0,
      totalTokens: 0,
    });
    expect(
      normalizeUsage({
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: undefined,
        inputTokenDetails: { noCacheTokens: 800, cacheReadTokens: 200, cacheWriteTokens: 0 },
        outputTokenDetails: { textTokens: 300, reasoningTokens: 200 },
      }),
    ).toEqual({
      inputTokens: 1000,
      outputTokens: 500,
      cachedInputTokens: 200,
      reasoningTokens: 200,
      totalTokens: 1500,
    });
  });

  it("calcula costes en microdólares respetando caché y coste cero en demo", () => {
    const u = { inputTokens: 1_000_000, outputTokens: 100_000, cachedInputTokens: 500_000, reasoningTokens: 0, totalTokens: 1_100_000 };
    // Sonnet 5.5: 500k sin caché * $2 + 500k en caché * $0.10 + 100k de salida * $10 = $1.00 + $0.05 + $1.00 = $2.05
    expect(estimateCostMicros("anthropic", "claude-sonnet-5-5", u)).toBe(2_050_000);
    // Demo siempre es 0
    expect(estimateCostMicros("demo", "eco", u)).toBe(0);
    // OpenAI mini mucho más barato que opus
    expect(estimateCostMicros("openai", "gpt-5.4-mini", u)).toBeLessThan(estimateCostMicros("anthropic", "claude-opus-5-5", u));
  });

  it("usa la tarifa de cada versión, no solo la de la familia", () => {
    const m = { inputTokens: 100_000, outputTokens: 100_000, cachedInputTokens: 0, reasoningTokens: 0, totalTokens: 200_000 };
    const usd = (provider: string, model: string) => estimateCostMicros(provider, model, m) / 100_000;
    // (entrada + salida por millón): platform.claude.com y developers.openai.com, 26-dic-2026.
    expect(usd("anthropic", "claude-opus-5-5")).toBe(24);
    expect(usd("anthropic", "claude-opus-4-8")).toBe(30);
    expect(usd("anthropic", "claude-opus-4-20250514")).toBe(90);
    expect(usd("anthropic", "claude-sonnet-4-6")).toBe(18);
    expect(usd("anthropic", "claude-fable-5-2")).toBe(48);
    expect(usd("anthropic", "claude-haiku-5-5")).toBeCloseTo(0.6);
    expect(usd("openai", "gpt-6.2-sol")).toBe(12);
    expect(usd("openai", "gpt-6.2-astra")).toBe(48);
    expect(usd("openai", "gpt-6-luna")).toBeCloseTo(0.6);
    expect(usd("openai", "gpt-5.4-mini")).toBeCloseTo(5.25);
    // OpenRouter lleva el fabricante delante y puntos en la versión.
    expect(usd("openrouter", "anthropic/claude-sonnet-4.5")).toBe(18);
    // Un modelo nuevo de un proveedor conocido no sale gratis.
    expect(usd("anthropic", "claude-nuevo-9")).toBeGreaterThan(20);
  });

  it("aplica el tramo caro de las peticiones largas", () => {
    const at = (inputTokens: number) => estimateCostMicros("anthropic", "claude-haiku-5-5", { inputTokens, outputTokens: 0, cachedInputTokens: 0, reasoningTokens: 0, totalTokens: inputTokens });
    expect(at(100_000)).toBe(10_000);
    expect(at(200_000)).toBe(100_000);
  });

  it("distingue los modelos sin tarifa conocida", () => {
    expect(isPriced("openai-compatible", "llama3.2")).toBe(false);
    expect(isPriced("openrouter", "deepseek/deepseek-r1")).toBe(false);
    expect(isPriced("openrouter", "google/gemini-2.5-flash")).toBe(true);
    expect(isPriced("demo", "eco")).toBe(true);
  });

  it("formatea importes pequeños y grandes de forma legible", () => {
    expect(formatUsdFromMicros(0)).toBe("$0.00");
    expect(formatUsdFromMicros(4_200)).toBe("$0.0042");
    expect(formatUsdFromMicros(1_250_000)).toBe("$1.25");
  });
});
