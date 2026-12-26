"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { canManage, getOrgContext } from "@/lib/org-context";
import { deleteSkill, setSkillTeams, upsertSkill } from "@/lib/skills";
import { parseSkillMarkdown, type SkillParseError } from "@/lib/skills/parse";

export type SkillFormState = { status: "idle" | "saved" | SkillParseError | "forbidden" | "generic" };

export async function saveSkillAction(_prev: SkillFormState, formData: FormData): Promise<SkillFormState> {
  const lang = String(formData.get("lang") ?? "");
  if (!isLocale(lang)) return { status: "generic" };
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return { status: "forbidden" };

  const parsed = parseSkillMarkdown(String(formData.get("source") ?? ""));
  if (!parsed.ok) return { status: parsed.error };
  try {
    await upsertSkill(ctx.organizationId, ctx.userId, parsed.skill);
  } catch (err) {
    console.error("[skills] no se pudo guardar", err);
    return { status: "generic" };
  }
  revalidatePath(`/${lang}/office`, "layout");
  return { status: "saved" };
}

/** Qué equipos tienen una skill (dueño/admin). */
export async function saveSkillTeamsAction(formData: FormData) {
  const parsed = z
    .object({ lang: z.string().refine(isLocale), skillId: z.string().uuid(), teamIds: z.array(z.string().uuid()).max(200) })
    .safeParse({ lang: formData.get("lang"), skillId: formData.get("skillId"), teamIds: formData.getAll("teamIds") });
  if (!parsed.success) return;
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return;
  await setSkillTeams(ctx.organizationId, parsed.data.skillId, parsed.data.teamIds);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
}

const del = z.object({ lang: z.string().refine(isLocale), skillId: z.string().uuid() });

export async function deleteSkillAction(formData: FormData) {
  const parsed = del.safeParse({ lang: formData.get("lang"), skillId: formData.get("skillId") });
  if (!parsed.success) return;
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return;
  await deleteSkill(ctx.organizationId, parsed.data.skillId);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
}
