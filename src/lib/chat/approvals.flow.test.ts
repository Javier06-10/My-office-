/**
 * Ciclo completo de aprobación con el AI SDK real (sin red): el modelo demo pide una herramienta que exige
 * permiso → el turno termina con `approval-requested` y la herramienta NO se ejecuta → se aplican las
 * decisiones sobre la copia "guardada" → al continuar, se ejecuta solo si se aprobó.
 */
import {
  convertToModelMessages,
  dynamicTool,
  isStepCount,
  streamText,
  toUIMessageStream,
  type ToolSet,
  type UIMessage,
} from "ai";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createDemoModel } from "@/lib/providers/demo-model";
import { applyApprovals, pendingApprovalIds } from "./approvals";

const SECRET = "secreto-de-prueba-para-firmar-aprobaciones";

async function runTurn(history: UIMessage[], tools: ToolSet): Promise<UIMessage[]> {
  const result = streamText({
    model: createDemoModel("Prueba"),
    messages: await convertToModelMessages(history, { tools, ignoreIncompleteToolCalls: true }),
    tools,
    stopWhen: isStepCount(5),
    toolApproval: () => ({ type: "user-approval" as const }),
    experimental_toolApprovalSecret: SECRET,
  });
  let final: UIMessage[] = history;
  const stream = toUIMessageStream({
    stream: result.stream,
    tools,
    originalMessages: history,
    generateMessageId: () => `msg-${Math.random().toString(36).slice(2)}`,
    onEnd: ({ messages }) => {
      final = messages;
    },
  });
  // Consumir el stream entero para que termine el turno.
  const reader = stream.getReader();
  while (!(await reader.read()).done) {
    /* nada */
  }
  return final;
}

function setup() {
  const execute = vi.fn(async (input: unknown) => ({ creado: input }));
  const tools: ToolSet = {
    gh__crear_issue: dynamicTool({
      description: "Crea un issue",
      inputSchema: z.object({ titulo: z.string() }),
      execute,
    }),
  };
  const user: UIMessage = {
    id: "u1",
    role: "user",
    parts: [{ type: "text", text: '/gh__crear_issue {"titulo":"Bug"}' }],
  };
  return { execute, tools, user };
}

describe("flujo de aprobación de herramientas", () => {
  it("pide permiso, no ejecuta, y al aprobar ejecuta una sola vez", async () => {
    const { execute, tools, user } = setup();

    const turn1 = await runTurn([user], tools);
    const assistant = turn1.at(-1)!;
    expect(assistant.role).toBe("assistant");
    const ids = pendingApprovalIds(assistant);
    expect(ids).toHaveLength(1);
    expect(execute).not.toHaveBeenCalled();

    const applied = applyApprovals(assistant, [{ id: ids[0], approved: true }]);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;

    const turn2 = await runTurn([user, applied.message], tools);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0][0]).toEqual({ titulo: "Bug" });
    const final = turn2.at(-1)!;
    expect(final.id).toBe(assistant.id); // continúa el mismo mensaje
    const text = final.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    expect(text).toContain("Resultado de «gh__crear_issue»");
  });

  it("al denegar no ejecuta la herramienta", async () => {
    const { execute, tools, user } = setup();
    const turn1 = await runTurn([user], tools);
    const assistant = turn1.at(-1)!;
    const applied = applyApprovals(assistant, [{ id: pendingApprovalIds(assistant)[0], approved: false }]);
    if (!applied.ok) throw new Error(applied.error);

    const turn2 = await runTurn([user, applied.message], tools);
    expect(execute).not.toHaveBeenCalled();
    const text = turn2
      .at(-1)!
      .parts.map((p) => (p.type === "text" ? p.text : ""))
      .join("");
    expect(text).toContain("fue denegada");
  });
});
