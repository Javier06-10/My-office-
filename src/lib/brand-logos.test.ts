import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CATALOG } from "@/lib/connectors/catalog";
import { KEYED_PROVIDERS } from "@/lib/providers/catalog";
import { BRAND_LOGOS } from "./brand-logos";

/** Sin logotipo en las colecciones libres: se muestran con iniciales o un icono genérico. */
const WITHOUT_LOGO = ["parallel", "openai-compatible"];

describe("logotipos", () => {
  it("todo conector y proveedor tiene logotipo, salvo los que se sabe que no", () => {
    const missing = [...CATALOG.map((e) => e.id), ...KEYED_PROVIDERS].filter((id) => !BRAND_LOGOS.has(id));
    expect(missing).toEqual(WITHOUT_LOGO);
  });

  it("cada archivo existe y es un SVG inerte", () => {
    for (const id of BRAND_LOGOS) {
      const file = `public/logos/${id}.svg`;
      expect(existsSync(file), file).toBe(true);
      const svg = readFileSync(file, "utf8");
      expect(svg, file).toMatch(/^<svg [^>]*viewBox=/);
      expect(svg, file).not.toMatch(/<script|<foreignObject|\son\w+=|(href|src)="(?!#)/i);
    }
  });
});
