import "server-only";
import { dynamicTool, generateText, type LanguageModel, type UIMessage } from "ai";
import { z } from "zod";
import { teamsOverview } from "@/lib/office/teams-overview";

export const PROPOSE_TASK = "propose_task";

export type ChatTeam = { id: string; name: string; category: string };
export type TaskProposal = { title: string; brief: string; teamId: string | null; teamName: string | null; reason: string };

/** Equipos a los que se puede encargar una tarea (los que tienen miembros). */
export async function assignableTeams(organizationId: string): Promise<ChatTeam[]> {
  return (await teamsOverview(organizationId))
    .filter((t) => t.members.length > 0)
    .map((t) => ({ id: t.id, name: t.name, category: t.category }));
}

/** Instrucciones para que el agente sepa qué equipos hay y cuándo proponer convertir la charla en tarea. */
export function proposalInstructions(teams: ChatTeam[]): string {
  if (teams.length === 0) return "";
  return [
    "Equipos de la empresa a los que se puede encargar trabajo:",
    ...teams.map((t) => `- ${t.name} (id: ${t.id}, área: ${t.category})`),
    `Cuando la conversación llegue a algo concreto que un equipo pueda construir o ejecutar (un producto, una página, una campaña, un informe…), recomiéndalo y usa la herramienta ${PROPOSE_TASK} con un título corto, un encargo detallado y autosuficiente (objetivo, alcance, requisitos y criterios de aceptación acordados en la charla) y el equipo más adecuado. El usuario decidirá si la crea. No la uses en charlas sin un plan claro ni más de una vez por el mismo plan.`,
  ].join("\n");
}

/** Herramienta del chat: NO crea nada; deja una propuesta que el usuario confirma (o no) desde la interfaz. */
export function proposeTaskTool(teams: ChatTeam[]) {
  return dynamicTool({
    description:
      "Propone convertir lo hablado en una tarea para un equipo de la empresa. No crea la tarea: muestra una propuesta que el usuario revisa y confirma.",
    inputSchema: z.object({
      title: z.string().min(1).max(120).describe("Título corto de la tarea"),
      brief: z.string().min(1).max(20_000).describe("Encargo detallado y autosuficiente para el equipo"),
      teamId: z.string().optional().describe("Id del equipo más adecuado, de la lista de equipos"),
      reason: z.string().max(400).optional().describe("Por qué ese equipo y por qué conviene convertirlo en tarea"),
    }),
    execute: async (input) => {
      const { title, brief, teamId, reason } = input as { title: string; brief: string; teamId?: string; reason?: string };
      const team = teams.find((t) => t.id === teamId) ?? null;
      const proposal: TaskProposal = { title, brief, teamId: team?.id ?? null, teamName: team?.name ?? null, reason: reason ?? "" };
      return proposal;
    },
  });
}

/** Texto plano de la conversación (para el borrador). */
function transcript(messages: UIMessage[], agentName: string): string {
  return messages
    .map((m) => {
      const text = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("").trim();
      return text ? `${m.role === "user" ? "Usuario" : agentName}: ${text}` : "";
    })
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Borrador de tarea a partir de una conversación: lo redacta el propio modelo del agente (título, encargo y
 * equipo sugerido). Si el modelo falla o no devuelve JSON válido, el encargo es la propia conversación.
 */
export async function draftTaskFromConversation(
  model: LanguageModel,
  messages: UIMessage[],
  agentName: string,
  teams: ChatTeam[],
): Promise<TaskProposal> {
  const text = transcript(messages, agentName).slice(-12_000);
  const fallback: TaskProposal = {
    title: (messages.find((m) => m.role === "user")?.parts.find((p) => p.type === "text") as { text?: string } | undefined)?.text?.slice(0, 80) ?? "Tarea desde el chat",
    brief: `Encargo a partir de la conversación con ${agentName}:\n\n${text}`,
    teamId: null,
    teamName: null,
    reason: "",
  };
  if (!text) return fallback;
  try {
    const { text: out } = await generateText({
      model,
      system:
        "Conviertes conversaciones en encargos para equipos. Responde SOLO con un objeto JSON: " +
        '{"title": "...", "brief": "...", "teamId": "id o vacío", "reason": "..."}. ' +
        "El brief es autosuficiente: objetivo, alcance, requisitos, decisiones tomadas y criterios de aceptación. " +
        "Escribe en el idioma de la conversación.",
      prompt: `Equipos disponibles:\n${teams.map((t) => `- ${t.name} (id: ${t.id}, área: ${t.category})`).join("\n") || "(ninguno)"}\n\nConversación:\n${text}`,
    });
    const json = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1)) as Partial<TaskProposal>;
    if (!json.title || !json.brief) return fallback;
    const team = teams.find((t) => t.id === json.teamId) ?? null;
    return {
      title: String(json.title).slice(0, 120),
      brief: String(json.brief).slice(0, 20_000),
      teamId: team?.id ?? null,
      teamName: team?.name ?? null,
      reason: String(json.reason ?? "").slice(0, 400),
    };
  } catch {
    return fallback;
  }
}
