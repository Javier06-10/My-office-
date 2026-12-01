import { describe, expect, it } from "vitest";
import { buildAgentPrompt } from "./agent-prompts";

describe("instrucciones de los agentes", () => {
  it("incluye identidad, equipo, especialidad, estándares del área y formato", () => {
    const p = buildAgentPrompt({
      name: "Copywriter",
      role: "Redacción",
      expertise: "Escribe textos persuasivos.",
      teamName: "Marketing",
      category: "marketing",
      companyName: "Estudio Ñandú",
    });
    expect(p).toContain("Eres Copywriter, Redacción del equipo «Marketing» en Estudio Ñandú");
    expect(p).toContain("Tu especialidad: Escribe textos persuasivos.");
    expect(p).toContain("Estándares de marketing:");
    expect(p).toContain("propuesta de valor");
    expect(p).toContain("Escribes textos claros y persuasivos");
    expect(p).toContain("No inventes cifras");
    expect(p).toContain("Formato de respuesta:");
    expect(p).not.toContain("Espacio de trabajo con código");
    expect(p).not.toContain("Eres el líder");
  });

  it("líder con espacio de trabajo de código", () => {
    const p = buildAgentPrompt({ name: "Arquitecta", role: "Arquitectura", teamName: "Equipo web", category: "programming", isLead: true, workspace: true });
    expect(p).toContain("Estándares de desarrollo de software:");
    expect(p).toContain("Defines la estructura de la solución");
    expect(p).toContain("Eres el líder del equipo");
    expect(p).toContain("Espacio de trabajo con código:");
  });

  it("no repite el rol si coincide con el nombre", () => {
    const p = buildAgentPrompt({ name: "Desarrollador", role: "desarrollador", teamName: "Web", category: "programming" });
    expect(p).toContain("Eres Desarrollador del equipo «Web»");
    expect(p).toContain("Implementas los cambios completos");
  });

  it("sin datos de equipo ni área sigue siendo útil", () => {
    const p = buildAgentPrompt({ name: "Ayudante", role: "" });
    expect(p.startsWith("Eres Ayudante. Trabajas en su área")).toBe(true);
    expect(p).toContain("Estándares de su área:");
  });
});
