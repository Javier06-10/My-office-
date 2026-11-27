import "server-only";
import { createHmac } from "node:crypto";
import type { ToolSet } from "ai";
import { serverEnv } from "@/env";
import { connectAgentMcp } from "@/lib/mcp";
import { agentSkills, loadSkillTool } from "@/lib/skills";
import { skillsIndexPrompt } from "@/lib/skills/parse";

export const LOAD_SKILL = "load_skill";

export type AgentToolkit = {
  tools: ToolSet;
  /** Instrucciones completas: las del agente + índice de skills + avisos. */
  instructions: string;
  requiresApproval: (toolName: string) => boolean;
  close: () => Promise<void>;
};

/** Herramientas de un agente (skills + MCP) e instrucciones. Cerrar con `close()` al terminar. */
export async function buildAgentToolkit(
  organizationId: string,
  agent: { id: string; systemPrompt: string },
  extraInstructions = "",
): Promise<AgentToolkit> {
  const [skills, mcp] = await Promise.all([
    agentSkills(organizationId, agent.id),
    connectAgentMcp(organizationId, agent.id),
  ]);
  const tools: ToolSet = { ...mcp.tools };
  if (skills.length) tools[LOAD_SKILL] = loadSkillTool(skills);

  const instructions = [
    agent.systemPrompt,
    extraInstructions,
    skillsIndexPrompt(skills),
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
    // load_skill es de solo lectura; el resto según la política de su servidor MCP.
    requiresApproval: (name) => name !== LOAD_SKILL && mcp.requiresApproval(name),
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
