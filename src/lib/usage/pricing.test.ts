import { describe, expect, it } from "vitest";
import { estimateCostMicros, formatUsdFromMicros, normalizeUsage } from "./pricing";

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
    // Anthropic Sonnet: 500k uncached * $3 + 500k cached * $0.3 + 100k out * $15 = $1.50 + $0.15 + $1.50 = $3.15
    expect(estimateCostMicros("anthropic", "claude-sonnet-5-5", u)).toBe(3_150_000);
    // Demo siempre es 0
    expect(estimateCostMicros("demo", "eco", u)).toBe(0);
    // OpenAI mini mucho más barato que opus
    expect(estimateCostMicros("openai", "gpt-5.4-mini", u)).toBeLessThan(estimateCostMicros("anthropic", "claude-opus-5-5", u));
  });

  it("formatea importes pequeños y grandes de forma legible", () => {
    expect(formatUsdFromMicros(0)).toBe("$0.00");
    expect(formatUsdFromMicros(4_200)).toBe("$0.0042");
    expect(formatUsdFromMicros(1_250_000)).toBe("$1.25");
  });
});
