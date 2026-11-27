import { describe, expect, it } from "vitest";
import { slugify, uniqueSlug } from "./slug";

describe("slugify", () => {
  it("quita acentos, eñes y símbolos", () => {
    expect(slugify("  Mi Oficina Ñandú & Cía. ")).toBe("mi-oficina-nandu-cia");
  });

  it("devuelve vacío si no hay caracteres válidos", () => {
    expect(slugify("¡¿!?")).toBe("");
  });

  it("limita a 40 caracteres sin terminar en guion", () => {
    const s = slugify("a".repeat(39) + " bbbb");
    expect(s.length).toBeLessThanOrEqual(40);
    expect(s.endsWith("-")).toBe(false);
  });
});

describe("uniqueSlug", () => {
  it("añade el sufijo y usa 'org' si el nombre no da slug", () => {
    expect(uniqueSlug("Equipo Uno", () => "abc123")).toBe("equipo-uno-abc123");
    expect(uniqueSlug("!!!", () => "abc123")).toBe("org-abc123");
  });
});
