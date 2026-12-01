import { describe, expect, it } from "vitest";
import { callSettings, parseParams } from "./params";

describe("parámetros avanzados del agente", () => {
  it("ignora parámetros inválidos y acepta los válidos", () => {
    expect(parseParams(null)).toEqual({});
    expect(parseParams({ effort: "enorme" })).toEqual({});
    expect(parseParams({ effort: "high", maxSteps: 12 })).toEqual({ effort: "high", maxSteps: 12 });
  });

  it("Anthropic recibe effort; OpenAI reasoningEffort y verbosidad", () => {
    expect(callSettings({ provider: "anthropic", temperature: null, params: { effort: "max", maxOutputTokens: 32000 } })).toEqual({
      maxOutputTokens: 32000,
      providerOptions: { anthropic: { effort: "max" } },
    });
    expect(callSettings({ provider: "openai", temperature: 0.3, params: { effort: "high", verbosity: "low", topP: 0.9 } })).toEqual({
      temperature: 0.3,
      topP: 0.9,
      providerOptions: { openai: { reasoningEffort: "high", textVerbosity: "low" } },
    });
  });

  it("sin nada fijado no envía nada (valores por defecto del proveedor)", () => {
    expect(callSettings({ provider: "anthropic", temperature: null, params: null })).toEqual({});
    expect(callSettings({ provider: "demo", temperature: null, params: { effort: "high" } })).toEqual({});
  });
});
