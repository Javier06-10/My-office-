"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { createConversation, deleteAgent, getAgent } from "@/lib/agents";
import { canManage, getOrgContext } from "@/lib/org-context";

const input = z.object({ lang: z.string().refine(isLocale), agentId: z.string().uuid() });

function parse(formData: FormData) {
  return input.parse({ lang: formData.get("lang"), agentId: formData.get("agentId") });
}

export async function newConversationAction(formData: FormData) {
  const { lang, agentId } = parse(formData);
  const prompt = String(formData.get("prompt") ?? "").trim().slice(0, 4000);
  const ctx = await getOrgContext(await headers());
  if (!ctx) redirect(`/${lang}/login`);
  const agent = await getAgent(ctx.organizationId, agentId);
  if (!agent) redirect(`/${lang}/office`);
  const conversationId = await createConversation(ctx.organizationId, agent.id, ctx.userId);
  redirect(`/${lang}/office/agents/${agent.id}/c/${conversationId}${prompt ? `?q=${encodeURIComponent(prompt)}` : ""}`);
}

export async function deleteAgentAction(formData: FormData) {
  const { lang, agentId } = parse(formData);
  const ctx = await getOrgContext(await headers());
  if (!ctx) redirect(`/${lang}/login`);
  if (canManage(ctx)) await deleteAgent(ctx.organizationId, agentId);
  redirect(`/${lang}/office`);
}
