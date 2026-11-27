import { describe, expect, it } from "vitest";
import { isValidSkillName, parseSkillMarkdown, skillsIndexPrompt } from "./parse";

const ok = `---
name: revisor-de-codigo
description: "Revisa diffs buscando errores. Úsala al revisar un PR."
license: MIT
---
# Revisor

Mira primero los tests.
`;

describe("parseSkillMarkdown", () => {
  it("lee name, description y cuerpo, ignorando otros campos", () => {
    const r = parseSkillMarkdown(ok);
    expect(r).toEqual({
      ok: true,
      skill: {
        name: "revisor-de-codigo",
        description: "Revisa diffs buscando errores. Úsala al revisar un PR.",
        body: "# Revisor\n\nMira primero los tests.",
      },
    });
  });

  it("acepta descripción plegada (>) y finales de línea CRLF", () => {
    const src = "---\r\nname: a-b\r\ndescription: >\r\n  línea uno\r\n  línea dos\r\n---\r\ncuerpo";
    const r = parseSkillMarkdown(src);
    expect(r.ok && r.skill.description).toBe("línea uno línea dos");
  });

  it("rechaza lo que no cumple el formato", () => {
    expect(parseSkillMarkdown("# sin frontmatter")).toEqual({ ok: false, error: "no_frontmatter" });
    expect(parseSkillMarkdown("---\nname: Mal Nombre\ndescription: x\n---\nc")).toEqual({
      ok: false,
      error: "invalid_name",
    });
    expect(parseSkillMarkdown("---\nname: bien\n---\ncuerpo")).toEqual({ ok: false, error: "invalid_description" });
    expect(parseSkillMarkdown("---\nname: bien\ndescription: d\n---\n   ")).toEqual({ ok: false, error: "empty_body" });
  });
});

describe("isValidSkillName", () => {
  it("minúsculas, números y guiones simples", () => {
    expect(isValidSkillName("pdf-2")).toBe(true);
    expect(isValidSkillName("-pdf")).toBe(false);
    expect(isValidSkillName("pdf--x")).toBe(false);
    expect(isValidSkillName("a".repeat(65))).toBe(false);
  });
});

describe("skillsIndexPrompt", () => {
  it("vacío sin skills; con skills lista nombre y descripción", () => {
    expect(skillsIndexPrompt([])).toBe("");
    expect(skillsIndexPrompt([{ name: "x", description: "hace x" }])).toContain("- x: hace x");
  });
});
