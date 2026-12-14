"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { createSchedule, deleteSchedule, toggleSchedule } from "@/lib/automation/schedules";
import {
  createWebhook,
  deleteWebhook,
  isWebhookEvent,
  isWebhookKind,
  testWebhook,
  toggleWebhook,
  type WebhookEventType,
} from "@/lib/automation/webhooks";
import { canManage, getOrgContext } from "@/lib/org-context";

const lang = z.string().refine(isLocale);
const uuid = z.string().uuid();

async function managerCtx() {
  const ctx = await getOrgContext(await headers());
  return ctx && canManage(ctx) ? ctx : null;
}

export type ScheduleFormState = { status: "idle" | "saved" | "invalid_cron" | "error" | "forbidden" };

export async function createScheduleAction(_prev: ScheduleFormState, fd: FormData): Promise<ScheduleFormState> {
  const parsed = z
    .object({
      lang,
      teamId: uuid,
      title: z.string().trim().min(1).max(120),
      brief: z.string().trim().min(1).max(10_000),
      cron: z.string().trim().min(5).max(80),
    })
    .safeParse({
      lang: fd.get("lang"),
      teamId: fd.get("teamId"),
      title: fd.get("title"),
      brief: fd.get("brief"),
      cron: fd.get("cron"),
    });
  if (!parsed.success) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  const r = await createSchedule(ctx.organizationId, ctx.userId, parsed.data);
  if (!r.ok) return { status: r.error === "invalid_cron" ? "invalid_cron" : "error" };
  revalidatePath(`/${parsed.data.lang}/office/automations`);
  return { status: "saved" };
}

export async function toggleScheduleAction(fd: FormData) {
  const parsed = z.object({ lang, id: uuid, enabled: z.enum(["true", "false"]) }).safeParse(Object.fromEntries(fd));
  if (!parsed.success) return;
  const ctx = await managerCtx();
  if (!ctx) return;
  await toggleSchedule(ctx.organizationId, parsed.data.id, parsed.data.enabled === "true");
  revalidatePath(`/${parsed.data.lang}/office/automations`);
}

export async function deleteScheduleAction(fd: FormData) {
  const parsed = z.object({ lang, id: uuid }).safeParse(Object.fromEntries(fd));
  if (!parsed.success) return;
  const ctx = await managerCtx();
  if (!ctx) return;
  await deleteSchedule(ctx.organizationId, parsed.data.id);
  revalidatePath(`/${parsed.data.lang}/office/automations`);
}

export type WebhookFormState = { status: "idle" | "saved" | "invalid_url" | "error" | "forbidden" };

export async function createWebhookAction(_prev: WebhookFormState, fd: FormData): Promise<WebhookFormState> {
  const eventsRaw = fd.getAll("events").map(String).filter(isWebhookEvent) as WebhookEventType[];
  const parsed = z
    .object({
      lang,
      name: z.string().trim().min(1).max(80),
      kind: z.string().refine(isWebhookKind),
      url: z.string().trim().min(8).max(2000),
      secret: z.string().max(200).optional(),
    })
    .safeParse({
      lang: fd.get("lang"),
      name: fd.get("name"),
      kind: fd.get("kind"),
      url: fd.get("url"),
      secret: typeof fd.get("secret") === "string" ? fd.get("secret") : undefined,
    });
  if (!parsed.success || !isWebhookKind(parsed.data.kind)) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  const r = await createWebhook(ctx.organizationId, ctx.userId, {
    name: parsed.data.name,
    kind: parsed.data.kind,
    url: parsed.data.url,
    events: eventsRaw,
    secret: parsed.data.secret,
  });
  if (!r.ok) return { status: "invalid_url" };
  revalidatePath(`/${parsed.data.lang}/office/automations`);
  return { status: "saved" };
}

export async function toggleWebhookAction(fd: FormData) {
  const parsed = z.object({ lang, id: uuid, enabled: z.enum(["true", "false"]) }).safeParse(Object.fromEntries(fd));
  if (!parsed.success) return;
  const ctx = await managerCtx();
  if (!ctx) return;
  await toggleWebhook(ctx.organizationId, parsed.data.id, parsed.data.enabled === "true");
  revalidatePath(`/${parsed.data.lang}/office/automations`);
}

export async function deleteWebhookAction(fd: FormData) {
  const parsed = z.object({ lang, id: uuid }).safeParse(Object.fromEntries(fd));
  if (!parsed.success) return;
  const ctx = await managerCtx();
  if (!ctx) return;
  await deleteWebhook(ctx.organizationId, parsed.data.id);
  revalidatePath(`/${parsed.data.lang}/office/automations`);
}

export async function testWebhookAction(data: { lang: string; id: string }): Promise<boolean> {
  const parsed = z.object({ lang, id: uuid }).safeParse(data);
  if (!parsed.success) return false;
  const ctx = await managerCtx();
  if (!ctx) return false;
  const ok = await testWebhook(ctx.organizationId, parsed.data.id);
  revalidatePath(`/${parsed.data.lang}/office/automations`);
  return ok;
}
