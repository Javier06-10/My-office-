import { describe, expect, it } from "vitest";
import { isDemoEnabled, resolveKeySource } from "./resolve";
import { isValidModelId } from "./catalog";

describe("resolveKeySource", () => {
  it("prefiere la clave de la organización", () => {
    expect(resolveKeySource("org", "plat")).toEqual({ kind: "organization", apiKey: "org" });
  });
  it("cae a la de la plataforma", () => {
    expect(resolveKeySource(null, "plat")).toEqual({ kind: "platform", apiKey: "plat" });
  });
  it("sin ninguna, none", () => {
    expect(resolveKeySource(undefined, "")).toEqual({ kind: "none" });
  });
});

describe("isDemoEnabled", () => {
  it("activo por defecto fuera de producción y apagado en producción", () => {
    expect(isDemoEnabled(undefined, "development")).toBe(true);
    expect(isDemoEnabled(undefined, "production")).toBe(false);
  });
  it("la bandera manda", () => {
    expect(isDemoEnabled("true", "production")).toBe(true);
    expect(isDemoEnabled("false", "development")).toBe(false);
  });
});

describe("isValidModelId", () => {
  it("acepta ids reales y rechaza basura", () => {
    expect(isValidModelId("claude-sonnet-5-5")).toBe(true);
    expect(isValidModelId("gpt-6.2-sol")).toBe(true);
    expect(isValidModelId("")).toBe(false);
    expect(isValidModelId("a b")).toBe(false);
    expect(isValidModelId("<script>")).toBe(false);
  });
});
