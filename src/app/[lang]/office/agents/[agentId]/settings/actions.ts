"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { getAgent, setAgentAppearance, updateAgent, updateAgentParams } from "@/lib/agents";
import { availableProviders } from "@/lib/providers";
import { isProvider, isValidModelId, KEYED_PROVIDERS, type KeyedProviderId } from "@/lib/providers/catalog";
import { EFFORTS, mergeTuning, parseParams, TOOL_POLICIES, VERBOSITIES, type AgentParams } from "@/lib/providers/params";
import { addKnowledge, addMemory, deleteKnowledge, deleteMemory } from "@/lib/agent-memory";
import { sensitiveToolPrefixes } from "@/lib/connectors";
import { isAlwaysAskTool } from "@/lib/mcp/policy";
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
  topK: z.union([z.literal(""), z.coerce.number().int().min(1).max(500)]),
  stopSequences: z.string().max(400),
  timeoutSeconds: z.union([z.literal(""), z.coerce.number().int().min(10).max(3600)]),
  tokenBudget: z.union([z.literal(""), z.coerce.number().int().min(1000).max(5_000_000)]),
  fallbackProvider: z.union([z.literal(""), z.enum(KEYED_PROVIDERS)]),
  fallbackModel: z.string().trim().max(100),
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
    topK: formData.get("topK") ?? "",
    stopSequences: formData.get("stopSequences") ?? "",
    timeoutSeconds: formData.get("timeoutSeconds") ?? "",
    tokenBudget: formData.get("tokenBudget") ?? "",
    fallbackProvider: formData.get("fallbackProvider") ?? "",
    fallbackModel: formData.get("fallbackModel") ?? "",
  });
  if (!parsed.success || !isProvider(parsed.data.provider) || !isValidModelId(parsed.data.model)) return { status: "error" };
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return { status: "error" };
  const agent = await getAgent(ctx.organizationId, parsed.data.agentId);
  if (!agent) return { status: "error" };
  // Solo proveedores con clave (o el demo): si no, el agente fallaría en su próxima tarea.
  if (!(await availableProviders(ctx.organizationId)).includes(parsed.data.provider)) return { status: "provider" };
  const d = parsed.data;
  const { name, description, provider, model, systemPrompt, temperature } = d;
  const stops = d.stopSequences
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4);
  if (stops.some((s) => s.length > 60)) return { status: "error" };
  const fallbackOk = d.fallbackProvider !== "" && d.fallbackModel !== "" && isValidModelId(d.fallbackModel);
  // Solo se guarda lo fijado: lo vacío queda con el valor por defecto del proveedor.
  const tuning: AgentParams = {
    ...(d.effort ? { effort: d.effort } : {}),
    ...(d.maxOutputTokens !== "" ? { maxOutputTokens: d.maxOutputTokens } : {}),
    ...(d.maxSteps !== "" ? { maxSteps: d.maxSteps } : {}),
    ...(d.historyLimit !== "" ? { historyLimit: d.historyLimit } : {}),
    ...(d.topP !== "" ? { topP: d.topP } : {}),
    ...(d.verbosity ? { verbosity: d.verbosity } : {}),
    ...(d.topK !== "" ? { topK: d.topK } : {}),
    ...(stops.length ? { stopSequences: stops } : {}),
  };
  // Los permisos por herramienta se guardan aparte (no se tocan aquí); los límites y el respaldo, sí.
  const { timeoutSeconds: _t, tokenBudget: _b, fallbackProvider: _fp, fallbackModel: _fm, ...rest } = mergeTuning(parseParams(agent.params), tuning);
  const params: AgentParams = {
    ...rest,
    ...(d.timeoutSeconds !== "" ? { timeoutSeconds: d.timeoutSeconds } : {}),
    ...(d.tokenBudget !== "" ? { tokenBudget: d.tokenBudget } : {}),
    ...(fallbackOk ? { fallbackProvider: d.fallbackProvider as KeyedProviderId, fallbackModel: d.fallbackModel } : {}),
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

const idsInput = z.object({ lang: z.string().refine(isLocale), agentId: z.string().uuid() });

async function managedAgent(raw: { lang: string; agentId: string }) {
  const parsed = idsInput.safeParse(raw);
  if (!parsed.success) return null;
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return null;
  const agent = await getAgent(ctx.organizationId, parsed.data.agentId);
  return agent ? { ctx, agent, lang: parsed.data.lang } : null;
}

/** Permisos por herramienta del agente: `allow` (sin preguntar), `ask` (pregunta siempre), `block` (no la usa). */
export async function saveToolPolicyAction(raw: { lang: string; agentId: string; policy: Record<string, string> }): Promise<boolean> {
  const m = await managedAgent(raw);
  const policy = z.record(z.string().min(1).max(80), z.enum(TOOL_POLICIES)).safeParse(raw.policy);
  if (!m || !policy.success || Object.keys(policy.data).length > 400) return false;
  const sensitive = await sensitiveToolPrefixes(m.ctx.organizationId);
  // «Permitir siempre» no vale para borrar ni para mover dinero: esas se guardan como "preguntar".
  const safe = Object.fromEntries(Object.entries(policy.data).map(([k, v]) => [k, v === "allow" && isAlwaysAskTool(k, sensitive) ? "ask" : v])) as Record<string, (typeof TOOL_POLICIES)[number]>;
  const { toolPolicy: _old, ...rest } = parseParams(m.agent.params);
  const params: AgentParams = Object.keys(safe).length ? { ...rest, toolPolicy: safe } : rest;
  await updateAgentParams(m.ctx.organizationId, m.agent.id, params);
  revalidatePath(`/${m.lang}/office/agents/${m.agent.id}`, "layout");
  return true;
}

export type MemoryResult = { ok: boolean; error?: "full" | "invalid" | "too_big" };

export async function addMemoryAction(raw: { lang: string; agentId: string; content: string }): Promise<MemoryResult> {
  const m = await managedAgent(raw);
  if (!m || typeof raw.content !== "string") return { ok: false, error: "invalid" };
  const r = await addMemory(m.ctx.organizationId, m.agent.id, raw.content, "user");
  revalidatePath(`/${m.lang}/office/agents/${m.agent.id}/settings`);
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

export async function deleteMemoryAction(raw: { lang: string; agentId: string; id: string }): Promise<boolean> {
  const m = await managedAgent(raw);
  if (!m || typeof raw.id !== "string") return false;
  const ok = await deleteMemory(m.ctx.organizationId, m.agent.id, raw.id);
  revalidatePath(`/${m.lang}/office/agents/${m.agent.id}/settings`);
  return ok;
}

export async function addKnowledgeAction(raw: { lang: string; agentId: string; title: string; content: string }): Promise<MemoryResult> {
  const m = await managedAgent(raw);
  if (!m || typeof raw.title !== "string" || typeof raw.content !== "string") return { ok: false, error: "invalid" };
  const r = await addKnowledge(m.ctx.organizationId, m.agent.id, { title: raw.title, content: raw.content });
  revalidatePath(`/${m.lang}/office/agents/${m.agent.id}/settings`);
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

export async function deleteKnowledgeAction(raw: { lang: string; agentId: string; id: string }): Promise<boolean> {
  const m = await managedAgent(raw);
  if (!m || typeof raw.id !== "string") return false;
  const ok = await deleteKnowledge(m.ctx.organizationId, m.agent.id, raw.id);
  revalidatePath(`/${m.lang}/office/agents/${m.agent.id}/settings`);
  return ok;
}
