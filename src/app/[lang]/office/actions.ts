"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import type { UIMessage } from "ai";
import { createConversation, getAgent, listConversations, loadMessages, setAgentFocus } from "@/lib/agents";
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
