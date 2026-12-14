import { z } from "zod";
import { KEYED_PROVIDERS } from "./catalog";

/**
 * Parámetros avanzados de un agente y su traducción a cada proveedor. Módulo puro (servidor y cliente).
 * - effort: cuánto razona el modelo antes de responder (Anthropic `effort`, OpenAI `reasoningEffort`).
 * - maxOutputTokens: longitud máxima de cada respuesta.
 * - maxSteps: pasos con herramientas por turno (chat y tareas).
 * - historyLimit: mensajes anteriores que ve en el chat.
 * - topP: muestreo (la temperatura ya vive en su propia columna).
 * - verbosity: extensión de las respuestas (solo OpenAI).
 * - topK / stopSequences: muestreo y secuencias en las que el modelo para de escribir.
 * - toolPolicy: permiso por herramienta (`allow` sin preguntar, `ask` siempre pregunta, `block` no la usa).
 * - timeoutSeconds: tiempo máximo de un turno (chat o paso de tarea).
 * - tokenBudget: tokens máximos por turno; al pasarlo, el agente termina tras el paso en curso.
 * - fallbackProvider/fallbackModel: modelo de respaldo si el principal falla al llamarlo.
 */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];
export const OUTPUT_TOKENS = [4_000, 8_000, 16_000, 32_000, 64_000] as const;
export const VERBOSITIES = ["low", "medium", "high"] as const;
export const TOOL_POLICIES = ["allow", "ask", "block"] as const;
export type ToolPolicy = (typeof TOOL_POLICIES)[number];

export const agentParamsSchema = z.object({
  effort: z.enum(EFFORTS).optional(),
  maxOutputTokens: z.number().int().min(256).max(128_000).optional(),
  maxSteps: z.number().int().min(1).max(30).optional(),
  historyLimit: z.number().int().min(4).max(200).optional(),
  topP: z.number().min(0).max(1).optional(),
  verbosity: z.enum(VERBOSITIES).optional(),
  topK: z.number().int().min(1).max(500).optional(),
  stopSequences: z.array(z.string().min(1).max(60)).max(4).optional(),
  toolPolicy: z
    .record(z.string().min(1).max(80), z.enum(TOOL_POLICIES))
    .refine((r) => Object.keys(r).length <= 400)
    .optional(),
  timeoutSeconds: z.number().int().min(10).max(3600).optional(),
  tokenBudget: z.number().int().min(1000).max(5_000_000).optional(),
  fallbackProvider: z.enum(KEYED_PROVIDERS).optional(),
  fallbackModel: z.string().min(1).max(100).optional(),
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
  topK?: number;
  stopSequences?: string[];
  timeout?: number;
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
  if (p.topK !== undefined) out.topK = p.topK;
  if (p.stopSequences?.length) out.stopSequences = p.stopSequences;
  if (p.timeoutSeconds !== undefined) out.timeout = p.timeoutSeconds * 1000;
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

/**
 * Permiso efectivo de una herramienta para un agente: lo que el usuario fijó para ESE agente manda sobre la
 * regla del conector (`allow` → no pregunta, `ask` → pregunta siempre). `block` la quita antes (ver toolkit).
 */
export function toolNeedsApproval(params: AgentParams, toolName: string, byDefault: boolean): boolean {
  const p = params.toolPolicy?.[toolName];
  if (p === "allow") return false;
  if (p === "ask") return true;
  return byDefault;
}

export function isToolBlocked(params: AgentParams, toolName: string): boolean {
  return params.toolPolicy?.[toolName] === "block";
}

/** Tokens usados en los pasos de un turno (entrada + salida). */
export function usedTokens(steps: { usage: { totalTokens: number | undefined } }[]): number {
  return steps.reduce((n, s) => n + (s.usage.totalTokens ?? 0), 0);
}

/** Lo que ajusta el comportamiento del modelo (lo que tocan los preajustes y el formulario de modelo). */
const TUNING_KEYS = ["effort", "maxOutputTokens", "maxSteps", "historyLimit", "topP", "verbosity", "topK", "stopSequences"] as const;

/**
 * Sustituye solo los ajustes del modelo y conserva el resto (permisos por herramienta, límites, respaldo):
 * aplicar "Preciso" a todos no debe borrar los permisos que el usuario dio a cada agente.
 */
export function mergeTuning(current: AgentParams, tuning: AgentParams): AgentParams {
  const kept = Object.fromEntries(Object.entries(current).filter(([k]) => !(TUNING_KEYS as readonly string[]).includes(k)));
  return { ...kept, ...tuning };
}

/** Cabecera con la que Anthropic informa de que un bloque de razonamiento no coincidía (y, con `drop_block`, se descartó). */
export const THINKING_MISMATCH_HEADER = "anthropic-thinking-prefix-mismatch";

/**
 * Si en este paso Anthropic descartó un bloque de razonamiento (beta `drop_block`), lo deja en el log: es un
 * apaño a una función beta que puede restar calidad sin que nadie lo note. Devuelve el detalle o null.
 */
export function thinkingDropNotice(headers: Record<string, string> | undefined): string | null {
  if (!headers) return null;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === THINKING_MISMATCH_HEADER);
  return key ? headers[key] : null;
}
