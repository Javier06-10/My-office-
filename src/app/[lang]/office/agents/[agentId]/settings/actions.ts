"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { getAgent, setAgentAppearance, updateAgent } from "@/lib/agents";
import { availableProviders } from "@/lib/providers";
import { isProvider, isValidModelId } from "@/lib/providers/catalog";
import { EFFORTS, VERBOSITIES, type AgentParams } from "@/lib/providers/params";
import { suggestedPrompt } from "@/lib/office/agent-prompts-server";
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

export type AgentConfigState = { status: "idle" | "saved" | "error" | "provider" };

const configInput = z.object({
  lang: z.string().refine(isLocale),
  agentId: z.string().uuid(),
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300),
  provider: z.string(),
  model: z.string().trim(),
  systemPrompt: z.string().trim().max(20_000),
  temperature: z.union([z.literal(""), z.coerce.number().min(0).max(2)]),
  effort: z.union([z.literal(""), z.enum(EFFORTS)]),
  maxOutputTokens: z.union([z.literal(""), z.coerce.number().int().min(256).max(128_000)]),
  maxSteps: z.union([z.literal(""), z.coerce.number().int().min(1).max(30)]),
  historyLimit: z.union([z.literal(""), z.coerce.number().int().min(4).max(200)]),
  topP: z.union([z.literal(""), z.coerce.number().min(0).max(1)]),
  verbosity: z.union([z.literal(""), z.enum(VERBOSITIES)]),
});

/** Proveedor, modelo, nombre, descripción, instrucciones y temperatura del agente (dueño/admin). */
export async function saveAgentConfigAction(_prev: AgentConfigState, formData: FormData): Promise<AgentConfigState> {
  const parsed = configInput.safeParse({
    lang: formData.get("lang"),
    agentId: formData.get("agentId"),
    name: formData.get("name"),
    description: formData.get("description") ?? "",
    provider: formData.get("provider"),
    model: formData.get("model"),
    systemPrompt: formData.get("systemPrompt") ?? "",
    temperature: formData.get("temperature") ?? "",
    effort: formData.get("effort") ?? "",
    maxOutputTokens: formData.get("maxOutputTokens") ?? "",
    maxSteps: formData.get("maxSteps") ?? "",
    historyLimit: formData.get("historyLimit") ?? "",
    topP: formData.get("topP") ?? "",
    verbosity: formData.get("verbosity") ?? "",
  });
  if (!parsed.success || !isProvider(parsed.data.provider) || !isValidModelId(parsed.data.model)) return { status: "error" };
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return { status: "error" };
  const agent = await getAgent(ctx.organizationId, parsed.data.agentId);
  if (!agent) return { status: "error" };
  // Solo proveedores con clave (o el demo): si no, el agente fallaría en su próxima tarea.
  if (!(await availableProviders(ctx.organizationId)).includes(parsed.data.provider)) return { status: "provider" };
  const { name, description, provider, model, systemPrompt, temperature, effort, maxOutputTokens, maxSteps, historyLimit, topP, verbosity } = parsed.data;
  // Solo se guarda lo fijado: lo vacío queda con el valor por defecto del proveedor.
  const params: AgentParams = {
    ...(effort ? { effort } : {}),
    ...(maxOutputTokens !== "" ? { maxOutputTokens } : {}),
    ...(maxSteps !== "" ? { maxSteps } : {}),
    ...(historyLimit !== "" ? { historyLimit } : {}),
    ...(topP !== "" ? { topP } : {}),
    ...(verbosity ? { verbosity } : {}),
  };
  await updateAgent(ctx.organizationId, agent.id, {
    name,
    description,
    provider,
    model,
    systemPrompt,
    temperature: temperature === "" ? null : temperature,
    params,
  });
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return { status: "saved" };
}

/** Instrucciones sugeridas para el agente según su rol, equipo y área (no se guardan hasta pulsar Guardar). */
export async function suggestPromptAction(agentId: string): Promise<string | null> {
  if (!z.string().uuid().safeParse(agentId).success) return null;
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return null;
  return suggestedPrompt(ctx.organizationId, agentId);
}
