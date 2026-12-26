import "server-only";
import { createHmac } from "node:crypto";
import type { ToolSet } from "ai";
import { serverEnv } from "@/env";
import { FORGET, listKnowledge, listMemories, memoryAndKnowledgePrompt, memoryTools, REMEMBER } from "@/lib/agent-memory";
import { sensitiveToolPrefixes } from "@/lib/connectors";
import { connectAgentMcp } from "@/lib/mcp";
import { classifyTool, isAlwaysAskTool } from "@/lib/mcp/policy";
import { isToolBlocked, parseParams, toolNeedsApproval, type AgentParams } from "@/lib/providers/params";
import { effectiveSkills, loadSkillTool } from "@/lib/skills";
import { skillsIndexPrompt } from "@/lib/skills/parse";

export const LOAD_SKILL = "load_skill";
/** Herramientas propias de MyOficina que no tocan nada fuera del agente: nunca piden permiso. */
const INTERNAL_TOOLS = new Set([LOAD_SKILL, REMEMBER, FORGET]);

export type AgentToolkit = {
  tools: ToolSet;
  /** Instrucciones completas: las del agente + conocimiento + memoria + índice de skills + avisos. */
  instructions: string;
  requiresApproval: (toolName: string) => boolean;
  /** Herramientas irreversibles (borrar o mover dinero): piden permiso SIEMPRE, incluso en modo autónomo. */
  isAlwaysAsk: (toolName: string) => boolean;
  params: AgentParams;
  close: () => Promise<void>;
};

/**
 * Cómo actúa con las herramientas. El usuario quiere que el agente sea autónomo al leer y que solo pida
 * permiso para escribir o borrar; y que no lea lo que vulnere la privacidad de nadie.
 */
export const AUTONOMY_INSTRUCTIONS = `# Cómo usar tus herramientas
- Actúa por tu cuenta para consultar, buscar y leer lo que te pidan: no preguntes antes de leer.
- Crear, modificar o borrar algo que ya existe (un repositorio, una página, un registro) requiere el permiso del usuario: la plataforma se lo pide automáticamente; tú explica en una frase qué vas a hacer y por qué.
- Si el usuario deniega una acción con un motivo o te da datos corregidos, adáptate y vuelve a intentarlo con ellos.
- Privacidad: no busques, recopiles ni cruces datos personales de terceros (direcciones, teléfonos, documentos, salud, finanzas…) sin una base legítima; respeta el RGPD y leyes equivalentes. Si una petición lo exige, dilo y propone una alternativa.`;

/** Herramientas de un agente (skills, memoria y MCP) e instrucciones. Cerrar con `close()` al terminar. */
export async function buildAgentToolkit(
  organizationId: string,
  agent: { id: string; systemPrompt: string; params?: unknown },
  extraInstructions = "",
  opts: {
    /** Presidencia: todos los conectores de la organización. */
    allConnectors?: boolean;
    /** Herramientas propias de MyOficina (gestión de la Presidencia), con su regla de aprobación. */
    extraTools?: ToolSet;
    extraRequiresApproval?: (name: string) => boolean;
    /** Solo lectura (p. ej. juntas de decisión): ofrece únicamente herramientas de consulta sin efectos ni aprobación. */
    readOnly?: boolean;
    /** Paso de una tarea: suma las skills que la Presidencia le prestó. */
    taskId?: string;
  } = {},
): Promise<AgentToolkit> {
  const params = parseParams(agent.params);
  const [skills, mcp, memories, knowledge, sensitive] = await Promise.all([
    effectiveSkills(organizationId, agent.id, opts.taskId),
    connectAgentMcp(organizationId, agent.id, { allConnectors: opts.allConnectors }),
    listMemories(organizationId, agent.id),
    listKnowledge(organizationId, agent.id),
    sensitiveToolPrefixes(organizationId),
  ]);
  const isAlwaysAsk = (name: string) => {
    if (INTERNAL_TOOLS.has(name)) return false;
    return isAlwaysAskTool(name, sensitive, mcp.annotationsOf(name));
  };

  const mcpTools = opts.readOnly
    ? Object.fromEntries(
        Object.entries(mcp.tools).filter(
          ([name]) => !isAlwaysAsk(name) && classifyTool(name, mcp.annotationsOf(name)) === "read" && !mcp.requiresApproval(name),
        ),
      )
    : mcp.tools;
  const all: ToolSet = {
    ...mcpTools,
    ...(opts.readOnly ? {} : (opts.extraTools ?? {})),
    ...(opts.readOnly ? {} : memoryTools(organizationId, agent.id)),
  };
  if (skills.length) all[LOAD_SKILL] = loadSkillTool(skills);
  // Las bloqueadas para este agente ni se le ofrecen.
  const tools: ToolSet = Object.fromEntries(Object.entries(all).filter(([name]) => !isToolBlocked(params, name)));

  const instructions = [
    agent.systemPrompt,
    extraInstructions,
    memoryAndKnowledgePrompt(memories, knowledge, { readOnly: opts.readOnly }),
    skillsIndexPrompt(skills),
    Object.keys(mcpTools).length || (!opts.readOnly && opts.extraTools) ? AUTONOMY_INSTRUCTIONS : "",
    mcp.failed.length
      ? `Aviso: no se pudo conectar con estos servidores de herramientas: ${mcp.failed.join(", ")}.`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  let closed = false;
  return {
    tools,
    instructions,
    params,
    isAlwaysAsk,
    // Internas: nunca. El resto: lo que el usuario fijó para este agente o, si no, la regla del conector.
    requiresApproval: (name) => {
      if (INTERNAL_TOOLS.has(name)) return false;
      // Borrar o mover dinero: siempre con permiso, aunque se marcara «Permitir siempre».
      if (isAlwaysAsk(name)) return true;
      const byDefault = opts.extraTools && name in opts.extraTools ? (opts.extraRequiresApproval?.(name) ?? true) : mcp.requiresApproval(name);
      return toolNeedsApproval(params, name, byDefault);
    },
    close: async () => {
      if (closed) return;
      closed = true;
      await mcp.close();
    },
  };
}

/** Secreto para firmar las peticiones de aprobación (derivado, no reutiliza la clave tal cual). */
export function approvalSecret() {
  return createHmac("sha256", serverEnv().ENCRYPTION_KEY).update("myoficina:tool-approval:v1").digest();
}
