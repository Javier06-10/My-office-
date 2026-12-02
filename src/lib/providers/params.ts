import { z } from "zod";

/**
 * Parámetros avanzados de un agente y su traducción a cada proveedor. Módulo puro (servidor y cliente).
 * - effort: cuánto razona el modelo antes de responder (Anthropic `effort`, OpenAI `reasoningEffort`).
 * - maxOutputTokens: longitud máxima de cada respuesta.
 * - maxSteps: pasos con herramientas por turno (chat y tareas).
 * - historyLimit: mensajes anteriores que ve en el chat.
 * - topP: muestreo (la temperatura ya vive en su propia columna).
 * - verbosity: extensión de las respuestas (solo OpenAI).
 */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];
export const OUTPUT_TOKENS = [4_000, 8_000, 16_000, 32_000, 64_000] as const;
export const VERBOSITIES = ["low", "medium", "high"] as const;

export const agentParamsSchema = z.object({
  effort: z.enum(EFFORTS).optional(),
  maxOutputTokens: z.number().int().min(256).max(128_000).optional(),
  maxSteps: z.number().int().min(1).max(30).optional(),
  historyLimit: z.number().int().min(4).max(200).optional(),
  topP: z.number().min(0).max(1).optional(),
  verbosity: z.enum(VERBOSITIES).optional(),
});
export type AgentParams = z.infer<typeof agentParamsSchema>;

export const DEFAULTS = { maxSteps: 8, historyLimit: 50 } as const;

/** Lee los parámetros guardados (si están mal, se ignoran: el agente sigue funcionando con los de serie). */
export function parseParams(stored: unknown): AgentParams {
  const parsed = agentParamsSchema.safeParse(stored ?? {});
  return parsed.success ? parsed.data : {};
}

/** Preajustes de la ventana de parámetros. */
export const PRESETS: Record<"precise" | "balanced" | "max", { params: AgentParams; temperature: number | null }> = {
  precise: { params: { effort: "high", maxOutputTokens: 16_000 }, temperature: 0.2 },
  balanced: { params: {}, temperature: null },
  max: { params: { effort: "max", maxOutputTokens: 32_000, maxSteps: 16 }, temperature: null },
};

type JsonValue = string | number | boolean | { [k: string]: JsonValue };

/**
 * Anthropic firma cada bloque de razonamiento y lo ata a la conversación tal como era. Si al reenviar el
 * historial algo anterior cambió (p. ej. el resultado de una herramienta MCP serializado distinto), la API
 * rechaza el turno entero ("Invalid `signature` in `thinking` block") y la tarea se corta. Con `drop_block`
 * descarta solo ese bloque y sigue (la librería añade la cabecera beta necesaria).
 * La API exige el tipo junto a esa opción: `adaptive`, que es lo que estos modelos usan por defecto. Solo se
 * manda a modelos con razonamiento adaptativo (4.6 en adelante y la familia 5); a los anteriores, nada.
 */
export const ANTHROPIC_THINKING_BINDING = { type: "adaptive", blockBinding: { prefixMismatchBehavior: "drop_block" } } as const;

export function supportsAdaptiveThinking(model: string): boolean {
  return /^claude-(?:(?:opus|sonnet|haiku|fable)-(?:[5-9]|4-[6-9]))/.test(model);
}

type Settings = {
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  providerOptions?: Record<string, Record<string, JsonValue>>;
};

/**
 * Opciones de llamada al modelo para un agente (se reparten en streamText/generateText). Solo se envía lo
 * que el usuario ha fijado: lo demás queda con el valor por defecto del proveedor.
 */
export function callSettings(agent: { provider: string; model?: string; temperature: number | null; params: unknown }): Settings {
  const p = parseParams(agent.params);
  const out: Settings = {};
  if (agent.temperature !== null && agent.temperature !== undefined) out.temperature = agent.temperature;
  if (p.topP !== undefined) out.topP = p.topP;
  if (p.maxOutputTokens !== undefined) out.maxOutputTokens = p.maxOutputTokens;
  if (agent.provider === "anthropic") {
    const anthropic: Record<string, JsonValue> = {};
    if (supportsAdaptiveThinking(agent.model ?? "")) anthropic.thinking = ANTHROPIC_THINKING_BINDING;
    if (p.effort) anthropic.effort = p.effort;
    if (Object.keys(anthropic).length) out.providerOptions = { anthropic };
  }
  if (agent.provider === "openai" && (p.effort || p.verbosity)) {
    out.providerOptions = {
      openai: { ...(p.effort ? { reasoningEffort: p.effort } : {}), ...(p.verbosity ? { textVerbosity: p.verbosity } : {}) },
    };
  }
  return out;
}
