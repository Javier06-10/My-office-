import { describe, expect, it } from "vitest";
import { ANTHROPIC_THINKING_BINDING, callSettings, parseParams, supportsAdaptiveThinking } from "./params";

describe("parámetros avanzados del agente", () => {
  it("ignora parámetros inválidos y acepta los válidos", () => {
    expect(parseParams(null)).toEqual({});
    expect(parseParams({ effort: "enorme" })).toEqual({});
    expect(parseParams({ effort: "high", maxSteps: 12 })).toEqual({ effort: "high", maxSteps: 12 });
  });

  it("Anthropic recibe effort; OpenAI reasoningEffort y verbosidad", () => {
    expect(callSettings({ provider: "anthropic", model: "claude-sonnet-5-5", temperature: null, params: { effort: "max", maxOutputTokens: 32000 } })).toEqual({
      maxOutputTokens: 32000,
      providerOptions: { anthropic: { thinking: ANTHROPIC_THINKING_BINDING, effort: "max" } },
    });
    expect(callSettings({ provider: "openai", temperature: 0.3, params: { effort: "high", verbosity: "low", topP: 0.9 } })).toEqual({
      temperature: 0.3,
      topP: 0.9,
      providerOptions: { openai: { reasoningEffort: "high", textVerbosity: "low" } },
    });
  });

  it("sin nada fijado no envía nada (valores por defecto del proveedor)", () => {
    // Los modelos con razonamiento adaptativo llevan la regla de bloques (con su tipo: la API lo exige).
    expect(callSettings({ provider: "anthropic", model: "claude-opus-5-5", temperature: null, params: null })).toEqual({
      providerOptions: { anthropic: { thinking: { type: "adaptive", blockBinding: { prefixMismatchBehavior: "drop_block" } } } },
    });
    // Un modelo anterior no recibe nada (no admite `adaptive`).
    expect(callSettings({ provider: "anthropic", model: "claude-haiku-4-5", temperature: null, params: null })).toEqual({});
    expect(callSettings({ provider: "demo", temperature: null, params: { effort: "high" } })).toEqual({});
  });

  it("qué modelos tienen razonamiento adaptativo", () => {
    for (const m of ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5", "claude-fable-5-2", "claude-sonnet-4-6", "claude-opus-4-7"]) {
      expect(supportsAdaptiveThinking(m)).toBe(true);
    }
    for (const m of ["claude-haiku-4-5", "claude-sonnet-4-5", "claude-3-7-sonnet-latest", "gpt-5", ""]) expect(supportsAdaptiveThinking(m)).toBe(false);
  });
});
