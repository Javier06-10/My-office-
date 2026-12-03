import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { UIMessage } from "ai";
import { db } from "@/db";
import { agent, conversation, message, office } from "@/db/schema";

/** Toda función recibe `organizationId` del contexto verificado y filtra por él. */

export async function listAgents(organizationId: string) {
  return db
    .select()
    .from(agent)
    .where(eq(agent.organizationId, organizationId))
    .orderBy(asc(agent.createdAt));
}

export async function getAgent(organizationId: string, agentId: string) {
  const [row] = await db
    .select()
    .from(agent)
    .where(and(eq(agent.organizationId, organizationId), eq(agent.id, agentId)))
    .limit(1);
  return row ?? null;
}

export async function defaultOfficeId(organizationId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: office.id })
    .from(office)
    .where(eq(office.organizationId, organizationId))
    .orderBy(asc(office.createdAt))
    .limit(1);
  return row?.id ?? null;
}

export type NewAgent = {
  name: string;
  description: string;
  provider: string;
  model: string;
  systemPrompt: string;
  temperature: number | null;
};

export async function createAgent(organizationId: string, userId: string, input: NewAgent) {
  const officeId = await defaultOfficeId(organizationId);
  if (!officeId) throw new Error("La organización no tiene oficina");
  const id = crypto.randomUUID();
  await db.insert(agent).values({ id, organizationId, officeId, createdBy: userId, ...input });
  return id;
}

export async function deleteAgent(organizationId: string, agentId: string) {
  await db.delete(agent).where(and(eq(agent.organizationId, organizationId), eq(agent.id, agentId)));
}

export async function listConversations(organizationId: string, agentId: string, userId: string) {
  return db
    .select({ id: conversation.id, title: conversation.title, updatedAt: conversation.updatedAt })
    .from(conversation)
    .where(
      and(
        eq(conversation.organizationId, organizationId),
        eq(conversation.agentId, agentId),
        eq(conversation.userId, userId),
      ),
    )
    .orderBy(desc(conversation.updatedAt))
    .limit(50);
}

export async function createConversation(organizationId: string, agentId: string, userId: string) {
  const id = crypto.randomUUID();
  await db.insert(conversation).values({ id, organizationId, agentId, userId });
  return id;
}

/** La conversación, solo si es de este usuario y de esta organización. */
export async function getConversation(organizationId: string, conversationId: string, userId: string) {
  const [row] = await db
    .select()
    .from(conversation)
    .where(
      and(
        eq(conversation.organizationId, organizationId),
        eq(conversation.id, conversationId),
        eq(conversation.userId, userId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function loadMessages(conversationId: string): Promise<UIMessage[]> {
  const rows = await db
    .select()
    .from(message)
    .where(eq(message.conversationId, conversationId))
    .orderBy(asc(message.position));
  return rows.map((r) => ({
    id: r.id,
    role: r.role as UIMessage["role"],
    parts: r.parts as UIMessage["parts"],
    ...(r.metadata ? { metadata: r.metadata } : {}),
  }));
}

/** Añade mensajes al final de la conversación y actualiza su fecha (y título si no tenía). */
export async function appendMessages(conversationId: string, messages: UIMessage[], title?: string) {
  if (messages.length === 0) return;
  await db.transaction(async (tx) => {
    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${message.position}), -1) + 1` })
      .from(message)
      .where(eq(message.conversationId, conversationId));
    await tx
      .insert(message)
      .values(
        messages.map((m, i) => ({
          id: m.id,
          conversationId,
          position: Number(next) + i,
          role: m.role,
          parts: m.parts,
          metadata: m.metadata ?? null,
        })),
      )
      .onConflictDoNothing({ target: message.id });
    await tx
      .update(conversation)
      .set({
        updatedAt: new Date(),
        ...(title ? { title: sql`case when ${conversation.title} = '' then ${title} else ${conversation.title} end` } : {}),
      })
      .where(eq(conversation.id, conversationId));
  });
}

/** Texto plano de un mensaje (para títulos). */
export function messageText(m: UIMessage): string {
  return m.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join(" ")
    .trim();
}

/** Sustituye un mensaje ya guardado (p. ej. el del asistente tras responder una aprobación). */
export async function replaceMessage(conversationId: string, m: UIMessage) {
  await db.transaction(async (tx) => {
    await tx
      .update(message)
      .set({ parts: m.parts, metadata: m.metadata ?? null })
      .where(and(eq(message.conversationId, conversationId), eq(message.id, m.id)));
    await tx.update(conversation).set({ updatedAt: new Date() }).where(eq(conversation.id, conversationId));
  });
}

/** Aspecto del agente en la oficina visual (ya validado con `appearanceSchema`). */
export async function setAgentAppearance(organizationId: string, agentId: string, appearance: { color: string; accessory: string }) {
  await db
    .update(agent)
    .set({ appearance, updatedAt: new Date() })
    .where(and(eq(agent.organizationId, organizationId), eq(agent.id, agentId)));
}

/** Activa o desactiva el modo enfoque de un agente. */
export async function setAgentFocus(organizationId: string, agentId: string, focus: boolean) {
  await db
    .update(agent)
    .set({ focus, updatedAt: new Date() })
    .where(and(eq(agent.organizationId, organizationId), eq(agent.id, agentId)));
}

/** Cambia la configuración del agente: nombre, descripción, proveedor, modelo, instrucciones y temperatura. */
export async function updateAgent(
  organizationId: string,
  agentId: string,
  input: { name: string; description: string; provider: string; model: string; systemPrompt: string; temperature: number | null; params?: unknown },
) {
  await db
    .update(agent)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(agent.organizationId, organizationId), eq(agent.id, agentId)));
}

/** Solo los parámetros avanzados (permisos por herramienta, "permitir siempre" desde el chat…). */
export async function updateAgentParams(organizationId: string, agentId: string, params: unknown) {
  await db
    .update(agent)
    .set({ params, updatedAt: new Date() })
    .where(and(eq(agent.organizationId, organizationId), eq(agent.id, agentId)));
}
