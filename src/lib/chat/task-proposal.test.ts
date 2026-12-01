import type { UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/office/teams-overview", () => ({ teamsOverview: async () => [] }));

const { draftTaskFromConversation, proposalInstructions, proposeTaskTool } = await import("./task-proposal");

const teams = [
  { id: "t-web", name: "Equipo web", category: "programming" },
  { id: "t-mkt", name: "Marketing", category: "marketing" },
];
const messages: UIMessage[] = [
  { id: "1", role: "user", parts: [{ type: "text", text: "Quiero una landing para vender cursos" }] },
  { id: "2", role: "assistant", parts: [{ type: "text", text: "Propongo hero, temario, precios y formulario." }] },
];
const usage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 0, text: 0, reasoning: undefined },
};
const modelSaying = (text: string) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text }],
      finishReason: { unified: "stop", raw: undefined },
      usage,
      warnings: [],
    }),
  });

describe("convertir un chat en tarea", () => {
  it("las instrucciones listan los equipos y explican cuándo proponer", () => {
    const text = proposalInstructions(teams);
    expect(text).toContain("Equipo web (id: t-web");
    expect(text).toContain("propose_task");
    expect(proposalInstructions([])).toBe("");
  });

  it("la herramienta solo propone (no crea) y descarta equipos que no existen", async () => {
    const tool = proposeTaskTool(teams);
    const run = (input: unknown) => tool.execute!(input, { toolCallId: "x", messages: [], context: {} } as Parameters<NonNullable<typeof tool.execute>>[1]);
    expect(await run({ title: "Landing", brief: "Hacer la landing", teamId: "t-web", reason: "Es web" })).toEqual({
      title: "Landing",
      brief: "Hacer la landing",
      teamId: "t-web",
      teamName: "Equipo web",
      reason: "Es web",
    });
    expect(await run({ title: "X", brief: "Y", teamId: "inventado" })).toMatchObject({ teamId: null, teamName: null });
  });

  it("el borrador usa el JSON del modelo y valida el equipo", async () => {
    const json = '```json\n{"title":"Landing de cursos","brief":"Objetivo: vender cursos.","teamId":"t-web","reason":"Es una web"}\n```';
    const draft = await draftTaskFromConversation(modelSaying(json), messages, "Arquitecta", teams);
    expect(draft).toEqual({ title: "Landing de cursos", brief: "Objetivo: vender cursos.", teamId: "t-web", teamName: "Equipo web", reason: "Es una web" });
  });

  it("si el modelo no devuelve JSON válido, el encargo es la conversación", async () => {
    const draft = await draftTaskFromConversation(modelSaying("no sé"), messages, "Arquitecta", teams);
    expect(draft.teamId).toBeNull();
    expect(draft.title).toBe("Quiero una landing para vender cursos");
    expect(draft.brief).toContain("Usuario: Quiero una landing para vender cursos");
    expect(draft.brief).toContain("Arquitecta: Propongo hero");
  });
});
