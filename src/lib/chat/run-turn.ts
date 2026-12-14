import {
  convertToModelMessages,
  InvalidToolInputError,
  NoSuchToolError,
  ToolCallRepairError,
  createIdGenerator,
  isStepCount,
  streamText,
  toUIMessageStream,
  type LanguageModel,
  type LanguageModelUsage,
  type StopCondition,
  type TextStreamPart,
  type ToolSet,
  type UIMessage,
} from "ai";
import { thinkingDropNotice, usedTokens } from "@/lib/providers/params";

/** Cuándo para un turno con herramientas: al llegar al máximo de pasos o al gastar el presupuesto de tokens. */
export function turnStopConditions(maxSteps: number, tokenBudget?: number) {
  const conditions: StopCondition<ToolSet>[] = [isStepCount(maxSteps)];
  if (tokenBudget) conditions.push(({ steps }) => usedTokens(steps) >= tokenBudget);
  return conditions;
}

export type TurnOptions = {
  model: LanguageModel;
  instructions?: string;
  history: UIMessage[];
  tools: ToolSet;
  requiresApproval: (toolName: string) => boolean;
  approvalSecret: string | Uint8Array;
  temperature?: number;
  maxSteps?: number;
  /** Tokens máximos del turno (parámetro del agente): al pasarlos, termina tras el paso en curso. */
  tokenBudget?: number;
  /** Parámetros avanzados del agente (esfuerzo, longitud, top-p…): ver lib/providers/params.ts. */
  settings?: ReturnType<typeof import("@/lib/providers/params").callSettings>;
  abortSignal?: AbortSignal;
  /** Cada trozo del stream (para emitir eventos en vivo). */
  onChunk?: (chunk: TextStreamPart<ToolSet>) => void;
  /** Uso agregado de tokens del turno (para el libro de consumo). */
  onUsage?: (usage: LanguageModelUsage) => void | Promise<void>;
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
    ...o.settings,
    abortSignal: o.abortSignal,
    onChunk: o.onChunk ? ({ chunk }) => o.onChunk!(chunk as TextStreamPart<ToolSet>) : undefined,
    onStepEnd: (step) => {
      const drop = thinkingDropNotice(step.response.headers);
      if (drop) console.warn("[tareas] Anthropic descartó un bloque de razonamiento (drop_block)", { detail: drop.slice(0, 300) });
    },
    ...(hasTools
      ? {
          tools: o.tools,
          stopWhen: turnStopConditions(o.maxSteps ?? 8, o.tokenBudget),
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
      // Un error de UNA llamada a herramienta (JSON mal formado, herramienta inexistente, fallo al ejecutarla)
      // se devuelve al modelo para que corrija; no tumba el turno. Solo los errores del stream son fatales.
      if (isToolCallError(error)) return toolErrorText(error);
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
  if (o.onUsage) {
    try {
      await o.onUsage(await result.totalUsage);
    } catch {
      /* el registro de uso nunca debe tumbar el paso */
    }
  }
  return final;
}

export function isToolCallError(error: unknown): boolean {
  return (
    InvalidToolInputError.isInstance(error) ||
    NoSuchToolError.isInstance(error) ||
    ToolCallRepairError.isInstance(error) ||
    (typeof error === "object" && error !== null && "toolCallId" in error)
  );
}

export function toolErrorText(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  return `Error en la llamada a la herramienta: ${msg.slice(0, 500)}`;
}

/** Texto plano de un mensaje (sin las partes de herramientas). */
export function textOf(m: UIMessage | undefined): string {
  return (m?.parts ?? [])
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("")
    .trim();
}
