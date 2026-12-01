import { describe, expect, it } from "vitest";
import { MAX_SPEAKERS, mentionedSpeaker, opinionPrompt, parseSynthesis, pickSpeakers, transcript, type Speaker } from "./prompts";

const speakers: Speaker[] = [
  { id: "a1", name: "Arquitecta", role: "Arquitectura", teamId: "web", teamName: "Equipo web" },
  { id: "a2", name: "Copywriter", role: "Redacción", teamId: "mkt", teamName: "Marketing" },
];

describe("juntas de decisión", () => {
  it("la transcripción marca quién habla y su papel", () => {
    const t = transcript([
      { role: "president", name: "Presidenta", content: "Abrimos." },
      { role: "agent", name: "Arquitecta", teamName: "Equipo web", content: "Opino X." },
      { role: "user", name: "Ana", content: "¿Y el coste?" },
      { role: "agent", name: "Vacío", content: "  " },
    ]);
    expect(t).toContain("### Presidenta (Presidencia)");
    expect(t).toContain("### Arquitecta (Equipo web)");
    expect(t).toContain("### Ana (quien convoca la junta)");
    expect(t).not.toContain("Vacío");
  });

  it("el turno de un asistente incluye su rol, su equipo y lo dicho", () => {
    const p = opinionPrompt("App móvil", "¿Hacemos app?", [{ role: "president", name: "P", content: "Preguntas" }], speakers[1]);
    expect(p).toContain("Redacción del equipo Marketing");
    expect(p).toContain("Preguntas");
  });

  it("la síntesis separa el texto del JSON y valida las tareas", () => {
    const text =
      "**Resumen**: todos a favor.\n\n```json\n" +
      JSON.stringify({
        recommendation: "Hacer la app",
        tasks: [
          { teamId: "web", title: "Prototipo", brief: "Hacer un prototipo" },
          { teamId: "inventado", title: "X", brief: "Y" },
          { teamId: "mkt", title: "", brief: "sin título" },
        ],
      }) +
      "\n```";
    const s = parseSynthesis(text, ["web", "mkt"]);
    expect(s.summary).toBe("**Resumen**: todos a favor.");
    expect(s.recommendation).toBe("Hacer la app");
    expect(s.tasks).toEqual([{ teamId: "web", title: "Prototipo", brief: "Hacer un prototipo" }]);
  });

  it("sin JSON válido queda el texto y ninguna tarea", () => {
    expect(parseSynthesis("Solo texto", ["web"])).toEqual({ summary: "Solo texto", recommendation: "", tasks: [] });
    expect(parseSynthesis("Texto\n```json\n{roto\n```", ["web"]).tasks).toEqual([]);
  });

  it("detecta a quién se dirige el usuario", () => {
    expect(mentionedSpeaker("@Copywriter ¿cuánto tardarías?", speakers)?.id).toBe("a2");
    expect(mentionedSpeaker("Arquitecta: ¿y la seguridad?", speakers)?.id).toBe("a1");
    expect(mentionedSpeaker("¿Qué opina la presidencia?", speakers)).toBeNull();
  });

  it("asistentes: líder primero, sin repetir y con tope", () => {
    const out = pickSpeakers([
      { id: "web", name: "Web", leadAgentId: "b", members: [{ id: "a", name: "A", role: "" }, { id: "b", name: "B", role: "Líder" }] },
      { id: "mkt", name: "Mkt", leadAgentId: null, members: [{ id: "a", name: "A", role: "" }, { id: "c", name: "C", role: "" }] },
    ]);
    expect(out.map((s) => `${s.id}@${s.teamId}`)).toEqual(["b@web", "a@web", "c@mkt"]);
    const many = pickSpeakers([{ id: "t", name: "T", leadAgentId: null, members: Array.from({ length: 20 }, (_, i) => ({ id: `m${i}`, name: `M${i}`, role: "" })) }]);
    expect(many).toHaveLength(MAX_SPEAKERS);
  });
});
