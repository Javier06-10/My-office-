import "server-only";
import { createHmac } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { createGuardedFetch } from "guarded-fetch";
import { db } from "@/db";
import { notificationWebhook } from "@/db/schema";
import { serverEnv } from "@/env";
import { decryptSecret, encryptSecret, parseKey } from "@/lib/crypto";
import { trustedOrigins } from "@/lib/mcp";
import { checkMcpUrl } from "@/lib/mcp/policy";
import {
  formatWebhookPayload,
  isWebhookKind,
  WEBHOOK_EVENTS,
  type NotificationEvent,
  type WebhookEventType,
  type WebhookKind,
} from "./webhook-types";

export { formatWebhookPayload, isWebhookEvent, isWebhookKind, WEBHOOK_EVENTS, WEBHOOK_KINDS } from "./webhook-types";
export type { NotificationEvent, WebhookEventType, WebhookKind } from "./webhook-types";

/** Firma HMAC-SHA256 (`sha256=<hex>`) para que el receptor verifique la autenticidad del webhook genérico. */
export function signWebhookBody(secret: string, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

function key() {
  return parseKey(serverEnv().ENCRYPTION_KEY);
}

export async function listWebhooks(organizationId: string) {
  return db
    .select({
      id: notificationWebhook.id,
      name: notificationWebhook.name,
      url: notificationWebhook.url,
      kind: notificationWebhook.kind,
      events: notificationWebhook.events,
      hasSecret: notificationWebhook.encryptedSecret,
      enabled: notificationWebhook.enabled,
      lastError: notificationWebhook.lastError,
      lastSentAt: notificationWebhook.lastSentAt,
      createdAt: notificationWebhook.createdAt,
    })
    .from(notificationWebhook)
    .where(eq(notificationWebhook.organizationId, organizationId))
    .orderBy(desc(notificationWebhook.createdAt));
}

export async function createWebhook(
  organizationId: string,
  userId: string,
  input: { name: string; url: string; kind: WebhookKind; events: WebhookEventType[]; secret?: string },
): Promise<{ ok: true; id: string } | { ok: false; error: "invalid_url" }> {
  const check = checkMcpUrl(input.url, trustedOrigins());
  if (!check.ok) return { ok: false, error: "invalid_url" };
  const id = crypto.randomUUID();
  const cleanSecret = input.secret?.trim() ?? "";
  await db.insert(notificationWebhook).values({
    id,
    organizationId,
    name: input.name.trim(),
    url: check.url.toString(),
    kind: input.kind,
    events: input.events.length ? input.events : [...WEBHOOK_EVENTS],
    encryptedSecret: cleanSecret ? encryptSecret(cleanSecret, key()) : null,
    enabled: true,
    createdBy: userId,
  });
  return { ok: true, id };
}

export async function toggleWebhook(organizationId: string, id: string, enabled: boolean) {
  await db
    .update(notificationWebhook)
    .set({ enabled, updatedAt: new Date() })
    .where(and(eq(notificationWebhook.organizationId, organizationId), eq(notificationWebhook.id, id)));
}

export async function deleteWebhook(organizationId: string, id: string) {
  await db.delete(notificationWebhook).where(and(eq(notificationWebhook.organizationId, organizationId), eq(notificationWebhook.id, id)));
}

async function deliver(row: typeof notificationWebhook.$inferSelect, event: NotificationEvent): Promise<boolean> {
  const fetchFn = createGuardedFetch({ trustedOrigins: trustedOrigins() });
  const body = JSON.stringify(formatWebhookPayload(isWebhookKind(row.kind) ? row.kind : "generic", event));
  const headers: Record<string, string> = { "content-type": "application/json", "user-agent": "MyOficina-Webhook/1.0" };
  if (row.encryptedSecret && row.kind === "generic") {
    try {
      headers["x-myoficina-signature"] = signWebhookBody(decryptSecret(row.encryptedSecret, key()), body);
    } catch {
      /* si falló descifrar, se envía sin firma */
    }
  }
  try {
    const res = await fetchFn(row.url, {
      method: "POST",
      headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      await db
        .update(notificationWebhook)
        .set({ lastError: `HTTP ${res.status}`, updatedAt: new Date() })
        .where(eq(notificationWebhook.id, row.id));
      return false;
    }
    await db
      .update(notificationWebhook)
      .set({ lastSentAt: new Date(), lastError: null, updatedAt: new Date() })
      .where(eq(notificationWebhook.id, row.id));
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 200) : "error";
    await db
      .update(notificationWebhook)
      .set({ lastError: msg, updatedAt: new Date() })
      .where(eq(notificationWebhook.id, row.id));
    return false;
  } finally {
    await fetchFn.close();
  }
}

/** Dispara las notificaciones suscritas a `event.type`. Nunca lanza: un webhook caído no frena tareas. */
export async function notifyOrgEvent(organizationId: string, event: NotificationEvent): Promise<void> {
  try {
    const rows = await db
      .select()
      .from(notificationWebhook)
      .where(and(eq(notificationWebhook.organizationId, organizationId), eq(notificationWebhook.enabled, true)));
    const subscribed = rows.filter((r) => Array.isArray(r.events) && r.events.includes(event.type));
    if (subscribed.length === 0) return;
    await Promise.allSettled(subscribed.map((r) => deliver(r, event)));
  } catch (err) {
    console.error("[webhooks] error al notificar", { organizationId, type: event.type, err });
  }
}

/** Envía una notificación de prueba a un webhook concreto. */
export async function testWebhook(organizationId: string, id: string): Promise<boolean> {
  const [row] = await db
    .select()
    .from(notificationWebhook)
    .where(and(eq(notificationWebhook.organizationId, organizationId), eq(notificationWebhook.id, id)))
    .limit(1);
  if (!row) return false;
  return deliver(row, {
    type: "approval_needed",
    title: "MyOficina · Prueba de notificación",
    body: "Si ves este mensaje, tu webhook recibe correctamente avisos de aprobaciones y tareas.",
    url: serverEnv().BETTER_AUTH_URL,
  });
}

/** Enlace absoluto a una tarea dentro de esta instancia (para incluir en notificaciones). */
export function taskUrl(teamId: string, taskId: string): string {
  const base = serverEnv().BETTER_AUTH_URL.replace(/\/$/, "");
  return `${base}/es/office/teams/${teamId}/tasks/${taskId}`;
}
