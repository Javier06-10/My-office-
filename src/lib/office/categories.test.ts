import { describe, expect, it } from "vitest";
import { agentScreen, categoryHasWorkspace, isTeamCategory } from "./categories";

describe("categorías de equipo", () => {
  it("valida las categorías conocidas", () => {
    expect(isTeamCategory("marketing")).toBe(true);
    expect(isTeamCategory("hacking")).toBe(false);
    expect(isTeamCategory(undefined)).toBe(false);
  });

  it("solo programación nace con espacio de trabajo", () => {
    expect(categoryHasWorkspace("programming")).toBe(true);
    expect(categoryHasWorkspace("multimedia")).toBe(false);
  });

  it("la pantalla sale de la categoría, y el código manda", () => {
    expect(agentScreen([])).toBe("doc");
    expect(agentScreen([{ category: "marketing", workspace: false }])).toBe("chart");
    expect(agentScreen([{ category: "multimedia", workspace: false }, { category: "marketing", workspace: false }])).toBe("media");
    expect(agentScreen([{ category: "marketing", workspace: true }])).toBe("code");
    expect(agentScreen([{ category: "desconocida", workspace: false }])).toBe("doc");
  });
});
