"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { getAgent, setAgentAppearance } from "@/lib/agents";
import { appearanceSchema } from "@/lib/office/appearance";
import { setAgentMcpServers } from "@/lib/mcp";
import { canManage, getOrgContext } from "@/lib/org-context";
import { setAgentSkills } from "@/lib/skills";

export type AgentToolsState = { status: "idle" | "saved" | "error" };

const input = z.object({
  lang: z.string().refine(isLocale),
  agentId: z.string().uuid(),
  skillIds: z.array(z.string().uuid()).max(100),
  mcpServerIds: z.array(z.string().uuid()).max(50),
});

export async function saveAgentToolsAction(_prev: AgentToolsState, formData: FormData): Promise<AgentToolsState> {
  const parsed = input.safeParse({
    lang: formData.get("lang"),
    agentId: formData.get("agentId"),
    skillIds: formData.getAll("skillIds").map(String),
    mcpServerIds: formData.getAll("mcpServerIds").map(String),
  });
  if (!parsed.success) return { status: "error" };
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return { status: "error" };
  const agent = await getAgent(ctx.organizationId, parsed.data.agentId);
  if (!agent) return { status: "error" };

  await setAgentSkills(ctx.organizationId, agent.id, parsed.data.skillIds);
  await setAgentMcpServers(ctx.organizationId, agent.id, parsed.data.mcpServerIds);
  revalidatePath(`/${parsed.data.lang}/office/agents/${agent.id}`, "layout");
  return { status: "saved" };
}

export async function saveAppearanceAction(_prev: AgentToolsState, formData: FormData): Promise<AgentToolsState> {
  const base = z.object({ lang: z.string().refine(isLocale), agentId: z.string().uuid() }).safeParse({
    lang: formData.get("lang"),
    agentId: formData.get("agentId"),
  });
  const look = appearanceSchema.safeParse({ color: formData.get("color"), accessory: formData.get("accessory") });
  if (!base.success || !look.success) return { status: "error" };
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return { status: "error" };
  await setAgentAppearance(ctx.organizationId, base.data.agentId, look.data);
  revalidatePath(`/${base.data.lang}/office`, "layout");
  return { status: "saved" };
}
