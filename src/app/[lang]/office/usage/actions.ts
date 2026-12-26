"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { canManage, getOrgContext } from "@/lib/org-context";
import { saveBudget } from "@/lib/usage/budget";
import { MAX_LIMIT_TOKENS, MAX_LIMIT_USD } from "@/lib/usage/budget-rules";

export type BudgetFormState = { status: "idle" | "saved" | "error" | "forbidden" };

/** Campo opcional: vacío = sin límite; 0 es válido (pausa a todos los agentes). */
const optional = (max: number, integer = false) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.union([z.null(), integer ? z.coerce.number().int().min(0).max(max) : z.coerce.number().min(0).max(max)]));

const input = z.object({
  lang: z.string().refine(isLocale),
  limitUsd: optional(MAX_LIMIT_USD),
  tokenLimit: optional(MAX_LIMIT_TOKENS, true),
  alertPercent: z.coerce.number().int().min(1).max(99),
});

/** Fija el tope mensual de gasto de la organización (solo dueño o admin). */
export async function saveBudgetAction(_prev: BudgetFormState, fd: FormData): Promise<BudgetFormState> {
  const parsed = input.safeParse({
    lang: fd.get("lang"),
    limitUsd: fd.get("limitUsd") ?? "",
    tokenLimit: fd.get("tokenLimit") ?? "",
    alertPercent: fd.get("alertPercent"),
  });
  if (!parsed.success) return { status: "error" };
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return { status: "forbidden" };
  const { limitUsd, tokenLimit, alertPercent } = parsed.data;
  await saveBudget(ctx.organizationId, ctx.userId, {
    limitMicros: limitUsd === null ? null : Math.round(limitUsd * 1_000_000),
    tokenLimit,
    alertPercent,
  });
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return { status: "saved" };
}
