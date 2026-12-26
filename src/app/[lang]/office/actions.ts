"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { isBudgetExceeded } from "@/lib/usage/budget-rules";
import { isLocale } from "@/i18n/config";
import type { UIMessage } from "ai";
import { createConversation, getAgent, getConversation, listConversations, loadMessages, setAgentFocus } from "@/lib/agents";
import { assignableTeams, draftTaskFromConversation, type TaskProposal } from "@/lib/chat/task-proposal";
import { createTask } from "@/lib/office/orchestrator";
import { getTeam, teamMembers } from "@/lib/office/teams";
import { getLanguageModel } from "@/lib/providers";
import { canManage, getOrgContext } from "@/lib/org-context";

const input = z.object({ lang: z.string().refine(isLocale), agentId: z.string().uuid(), focus: z.boolean() });

/** Modo enfoque de un agente (dueño o admin). Devuelve si se aplicó. */
export async function setFocusAction(data: { lang: string; agentId: string; focus: boolean }): Promise<boolean> {
  const parsed = input.safeParse(data);
  if (!parsed.success) return false;
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return false;
  await setAgentFocus(ctx.organizationId, parsed.data.agentId, parsed.data.focus);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return true;
}

/**
 * Abre el chat con un agente desde la sala: su conversación más reciente con este usuario o, si no hay, una nueva.
 * Cualquier miembro de la organización puede hablar con sus agentes (las conversaciones son de cada usuario).
 */
export async function openAgentChatAction(agentId: string): Promise<{ conversationId: string; messages: UIMessage[] } | null> {
  if (!z.string().uuid().safeParse(agentId).success) return null;
  const ctx = await getOrgContext(await headers());
  if (!ctx) return null;
  const agent = await getAgent(ctx.organizationId, agentId);
  if (!agent) return null;
  const [latest] = await listConversations(ctx.organizationId, agent.id, ctx.userId);
  const conversationId = latest?.id ?? (await createConversation(ctx.organizationId, agent.id, ctx.userId));
  return { conversationId, messages: latest ? await loadMessages(conversationId) : [] };
}

/**
 * Encarga a un equipo una tarea que nace de un chat (propuesta del agente o "Pasar a tarea"). Cualquier miembro
 * de la organización puede encargar tareas, como en la página del equipo. Devuelve la URL de la tarea creada.
 */
export async function createTaskFromChatAction(data: {
  lang: string;
  teamId: string;
  title: string;
  brief: string;
}): Promise<{ ok: true; url: string } | { ok: false; error: "invalid" | "no_members" | "unauthorized" | "budget" }> {
  const parsed = z
    .object({
      lang: z.string().refine(isLocale),
      teamId: z.string().uuid(),
      title: z.string().trim().min(1).max(120),
      brief: z.string().trim().min(1).max(20_000),
    })
    .safeParse(data);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const ctx = await getOrgContext(await headers());
  if (!ctx) return { ok: false, error: "unauthorized" };
  const team = await getTeam(ctx.organizationId, parsed.data.teamId);
  if (!team) return { ok: false, error: "invalid" };
  if ((await teamMembers(ctx.organizationId, team.id)).length === 0) return { ok: false, error: "no_members" };
  let taskId: string;
  try {
    taskId = await createTask(ctx.organizationId, team.id, ctx.userId, parsed.data.title, parsed.data.brief);
  } catch (err) {
    if (isBudgetExceeded(err)) return { ok: false, error: "budget" };
    throw err;
  }
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return { ok: true, url: `/${parsed.data.lang}/office/teams/${team.id}/tasks/${taskId}` };
}

/** Borrador de tarea a partir de una conversación del usuario (lo redacta el modelo del agente). */
export async function draftTaskFromChatAction(conversationId: string): Promise<TaskProposal | null> {
  if (!z.string().uuid().safeParse(conversationId).success) return null;
  const ctx = await getOrgContext(await headers());
  if (!ctx) return null;
  const conversation = await getConversation(ctx.organizationId, conversationId, ctx.userId);
  if (!conversation) return null;
  const agent = await getAgent(ctx.organizationId, conversation.agentId);
  if (!agent) return null;
  const [messages, teams] = await Promise.all([loadMessages(conversation.id), assignableTeams(ctx.organizationId)]);
  try {
    const model = await getLanguageModel(ctx.organizationId, agent, { source: "draft", agentId: agent.id, userId: ctx.userId });
    return await draftTaskFromConversation(model, messages, agent.name, teams);
  } catch {
    return null;
  }
}

/** Equipos a los que se puede encargar trabajo (para el selector del chat). */
export async function chatTeamsAction() {
  const ctx = await getOrgContext(await headers());
  return ctx ? assignableTeams(ctx.organizationId) : [];
}
