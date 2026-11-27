"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { setAgentFocus } from "@/lib/agents";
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
