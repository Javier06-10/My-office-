"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { createAgent } from "@/lib/agents";
import { canManage, getOrgContext } from "@/lib/org-context";
import { availableProviders } from "@/lib/providers";
import { isProvider, isValidModelId } from "@/lib/providers/catalog";

export type AgentFormState = { error: "invalid" | "provider" | "forbidden" | "generic" | null };

const input = z.object({
  lang: z.string().refine(isLocale),
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200),
  provider: z.string().refine(isProvider),
  model: z.string().trim().refine(isValidModelId),
  systemPrompt: z.string().trim().max(20_000),
  temperature: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v.replace(",", "."))))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 2)),
});

export async function createAgentAction(_prev: AgentFormState, formData: FormData): Promise<AgentFormState> {
  const field = (k: string) => String(formData.get(k) ?? "");
  const parsed = input.safeParse({
    lang: field("lang"),
    name: field("name"),
    description: field("description"),
    provider: field("provider"),
    model: field("model"),
    systemPrompt: field("systemPrompt"),
    temperature: field("temperature"),
  });
  if (!parsed.success) return { error: "invalid" };
  const { lang, ...data } = parsed.data;

  const ctx = await getOrgContext(await headers());
  if (!ctx) redirect(`/${lang}/login`);
  if (!canManage(ctx)) return { error: "forbidden" };
  if (!(await availableProviders(ctx.organizationId)).includes(data.provider as never)) return { error: "provider" };

  let agentId: string;
  try {
    agentId = await createAgent(ctx.organizationId, ctx.userId, data);
  } catch (err) {
    console.error("[agents] no se pudo crear el agente", err);
    return { error: "generic" };
  }
  redirect(`/${lang}/office/agents/${agentId}`);
}
