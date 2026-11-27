import {
  convertToModelMessages,
  createIdGenerator,
  isStepCount,
  streamText,
  toUIMessageStream,
  type LanguageModel,
  type TextStreamPart,
  type ToolSet,
  type UIMessage,
} from "ai";

export type TurnOptions = {
  model: LanguageModel;
  instructions?: string;
  history: UIMessage[];
  tools: ToolSet;
  requiresApproval: (toolName: string) => boolean;
  approvalSecret: string | Uint8Array;
  temperature?: number;
  maxSteps?: number;
  abortSignal?: AbortSignal;
  /** Cada trozo del stream (para emitir eventos en vivo). */
  onChunk?: (chunk: TextStreamPart<ToolSet>) => void;
};

/**
 * Ejecuta un turno completo de un agente en el servidor (sin navegador) y devuelve la conversación en
 * formato UIMessage, igual que la vería el chat: con llamadas a herramientas y aprobaciones pendientes.
 * Lo usan las tareas de equipo; el chat usa el mismo `streamText` pero transmitiendo al cliente.
 */
export async function runAgentTurn(o: TurnOptions): Promise<UIMessage[]> {
  const hasTools = Object.keys(o.tools).length > 0;
  const result = streamText({
    model: o.model,
    instructions: o.instructions || undefined,
    messages: await convertToModelMessages(o.history, { tools: o.tools, ignoreIncompleteToolCalls: true }),
    temperature: o.temperature,
    abortSignal: o.abortSignal,
    onChunk: o.onChunk ? ({ chunk }) => o.onChunk!(chunk as TextStreamPart<ToolSet>) : undefined,
    ...(hasTools
      ? {
          tools: o.tools,
          stopWhen: isStepCount(o.maxSteps ?? 8),
          toolApproval: ({ toolCall }) =>
            o.requiresApproval(toolCall.toolName) ? { type: "user-approval" as const } : "not-applicable",
          experimental_toolApprovalSecret: o.approvalSecret,
        }
      : {}),
  });

  let final: UIMessage[] = o.history;
  let streamError: unknown;
  const stream = toUIMessageStream({
    stream: result.stream,
    tools: o.tools,
    originalMessages: o.history,
    generateMessageId: createIdGenerator({ prefix: "msg", size: 16 }),
    onError: (error) => {
      streamError = error;
      return "provider_error";
    },
    onEnd: ({ messages }) => {
      final = messages;
    },
  });
  const reader = stream.getReader();
  while (!(await reader.read()).done) {
    /* consumir el stream entero */
  }
  if (streamError) throw streamError;
  return final;
}

/** Texto plano de un mensaje (sin las partes de herramientas). */
export function textOf(m: UIMessage | undefined): string {
  return (m?.parts ?? [])
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("")
    .trim();
}
