"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isBudgetExceeded } from "@/lib/usage/budget-rules";
import { isLocale } from "@/i18n/config";
import { addUserMessage, cancelMeeting, createPresident, decideMeeting, setPresident, startMeeting, type StartError } from "@/lib/board";
import { canManage, getOrgContext } from "@/lib/org-context";
import { availableProviders } from "@/lib/providers";
import { isProvider, isValidModelId } from "@/lib/providers/catalog";

const lang = z.string().refine(isLocale);
const uuid = z.string().uuid();

export type ConveneState = { status: "idle" | "error" | "forbidden" | StartError };

/** Convoca una junta (cualquier miembro, como encargar una tarea) y abre su sala. */
export async function conveneMeetingAction(_p: ConveneState, fd: FormData): Promise<ConveneState> {
  const parsed = z
    .object({
      lang,
      title: z.string().trim().min(1).max(160),
      brief: z.string().trim().min(1).max(20_000),
      teamIds: z.array(uuid).min(1).max(20),
    })
    .safeParse({ lang: fd.get("lang"), title: fd.get("title"), brief: fd.get("brief"), teamIds: fd.getAll("teamIds").map(String) });
  if (!parsed.success) return { status: "error" };
  const ctx = await getOrgContext(await headers());
  if (!ctx) return { status: "forbidden" };
  const res = await startMeeting(ctx.organizationId, ctx.userId, parsed.data);
  if (!res.ok) return { status: res.error };
  redirect(`/${parsed.data.lang}/office/meetings/${res.id}`);
}

export type PresidentState = { status: "idle" | "saved" | "error" | "forbidden" | "provider" };

/** Nombra presidente: crea uno nuevo (nombre, proveedor, modelo) o elige un agente que ya existe. Dueño/admin. */
export async function presidentAction(_p: PresidentState, fd: FormData): Promise<PresidentState> {
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return { status: "forbidden" };
  const l = String(fd.get("lang") ?? "es");
  const existing = String(fd.get("agentId") ?? "");
  try {
    if (existing) {
      if (!uuid.safeParse(existing).success) return { status: "error" };
      await setPresident(ctx.organizationId, existing);
    } else {
      const parsed = z
        .object({ name: z.string().trim().min(1).max(60), provider: z.string(), model: z.string().trim() })
        .safeParse({ name: fd.get("name"), provider: fd.get("provider"), model: fd.get("model") });
      if (!parsed.success || !isProvider(parsed.data.provider) || !isValidModelId(parsed.data.model)) return { status: "error" };
      if (!(await availableProviders(ctx.organizationId)).includes(parsed.data.provider)) return { status: "provider" };
      await createPresident(ctx.organizationId, ctx.userId, parsed.data);
    }
  } catch {
    return { status: "error" };
  }
  revalidatePath(`/${isLocale(l) ? l : "es"}/office`, "layout");
  return { status: "saved" };
}

/** Intervención del usuario en la junta. */
export async function sendMeetingMessageAction(data: { meetingId: string; text: string }): Promise<boolean> {
  const parsed = z.object({ meetingId: uuid, text: z.string().trim().min(1).max(4000) }).safeParse(data);
  if (!parsed.success) return false;
  const ctx = await getOrgContext(await headers());
  if (!ctx) return false;
  return addUserMessage(ctx.organizationId, ctx.userId, parsed.data.meetingId, parsed.data.text);
}

/** Decisión final: acta y tareas aprobadas. */
export async function decideMeetingAction(data: {
  lang: string;
  meetingId: string;
  decision: string;
  tasks: { teamId: string; title: string; brief: string }[];
}): Promise<{ ok: true; created: { taskId: string; teamId: string; title: string }[] } | { ok: false; budget?: boolean }> {
  const parsed = z
    .object({
      lang,
      meetingId: uuid,
      decision: z.string().trim().min(1).max(4000),
      tasks: z
        .array(z.object({ teamId: uuid, title: z.string().trim().min(1).max(120), brief: z.string().trim().min(1).max(20_000) }))
        .max(20),
    })
    .safeParse(data);
  if (!parsed.success) return { ok: false };
  const ctx = await getOrgContext(await headers());
  if (!ctx) return { ok: false };
  let created;
  try {
    created = await decideMeeting(ctx.organizationId, ctx.userId, parsed.data.meetingId, parsed.data);
  } catch (err) {
    if (isBudgetExceeded(err)) return { ok: false, budget: true };
    throw err;
  }
  if (!created) return { ok: false };
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return { ok: true, created };
}

export async function cancelMeetingAction(meetingId: string): Promise<boolean> {
  if (!uuid.safeParse(meetingId).success) return false;
  const ctx = await getOrgContext(await headers());
  if (!ctx) return false;
  await cancelMeeting(ctx.organizationId, meetingId);
  return true;
}
