import "server-only";
import { dynamicTool } from "ai";
import { and, asc, count, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { agentKnowledge, agentMemory } from "@/db/schema";
import { KNOWLEDGE_LIMITS, MEMORY_LIMITS } from "./agent-memory-limits";

/**
 * Memoria (notas que el agente recuerda entre conversaciones) y conocimiento fijo (textos de referencia) de un
 * agente. Ambos se inyectan en sus instrucciones. Todo filtra por organización Y agente.
 */
export { KNOWLEDGE_LIMITS, MEMORY_LIMITS };

export async function listMemories(organizationId: string, agentId: string) {
  return db
    .select({ id: agentMemory.id, content: agentMemory.content, source: agentMemory.source, createdAt: agentMemory.createdAt })
    .from(agentMemory)
    .where(and(eq(agentMemory.organizationId, organizationId), eq(agentMemory.agentId, agentId)))
    .orderBy(asc(agentMemory.createdAt));
}

export type AddResult = { ok: true; id: string } | { ok: false; error: "full" | "invalid" };

export async function addMemory(organizationId: string, agentId: string, content: string, source: "agent" | "user"): Promise<AddResult> {
  const text = content.trim();
  if (!text || text.length > MEMORY_LIMITS.maxChars) return { ok: false, error: "invalid" };
  const [row] = await db
    .select({ n: count() })
    .from(agentMemory)
    .where(and(eq(agentMemory.organizationId, organizationId), eq(agentMemory.agentId, agentId)));
  if ((row?.n ?? 0) >= MEMORY_LIMITS.maxItems) return { ok: false, error: "full" };
  const id = crypto.randomUUID();
  await db.insert(agentMemory).values({ id, organizationId, agentId, content: text, source });
  return { ok: true, id };
}

export async function deleteMemory(organizationId: string, agentId: string, id: string): Promise<boolean> {
  const r = await db
    .delete(agentMemory)
    .where(and(eq(agentMemory.organizationId, organizationId), eq(agentMemory.agentId, agentId), eq(agentMemory.id, id)))
    .returning();
  return r.length > 0;
}

export async function listKnowledge(organizationId: string, agentId: string) {
  return db
    .select({ id: agentKnowledge.id, title: agentKnowledge.title, content: agentKnowledge.content, createdAt: agentKnowledge.createdAt })
    .from(agentKnowledge)
    .where(and(eq(agentKnowledge.organizationId, organizationId), eq(agentKnowledge.agentId, agentId)))
    .orderBy(asc(agentKnowledge.createdAt));
}

export async function addKnowledge(
  organizationId: string,
  agentId: string,
  input: { title: string; content: string },
): Promise<AddResult | { ok: false; error: "too_big" }> {
  const title = input.title.trim();
  const content = input.content.trim();
  if (!title || title.length > KNOWLEDGE_LIMITS.maxTitle || !content || content.length > KNOWLEDGE_LIMITS.maxChars) {
    return { ok: false, error: "invalid" };
  }
  const existing = await listKnowledge(organizationId, agentId);
  if (existing.length >= KNOWLEDGE_LIMITS.maxItems) return { ok: false, error: "full" };
  if (existing.reduce((n, k) => n + k.content.length, 0) + content.length > KNOWLEDGE_LIMITS.maxTotalChars) {
    return { ok: false, error: "too_big" };
  }
  const id = crypto.randomUUID();
  await db.insert(agentKnowledge).values({ id, organizationId, agentId, title, content });
  return { ok: true, id };
}

export async function deleteKnowledge(organizationId: string, agentId: string, id: string): Promise<boolean> {
  const r = await db
    .delete(agentKnowledge)
    .where(and(eq(agentKnowledge.organizationId, organizationId), eq(agentKnowledge.agentId, agentId), eq(agentKnowledge.id, id)))
    .returning();
  return r.length > 0;
}

export const REMEMBER = "remember";
export const FORGET = "forget";

/**
 * Herramientas de memoria: `remember` guarda una nota, `forget` borra una por su id. Solo tocan la memoria de
 * ESTE agente (no hay forma de pasarle otro agente u organización): no necesitan aprobación.
 */
export function memoryTools(organizationId: string, agentId: string) {
  return {
    [REMEMBER]: dynamicTool({
      description:
        "Guarda en tu memoria algo que conviene recordar en futuras conversaciones: preferencias del usuario, decisiones, datos del proyecto. Una idea por nota, breve. No guardes contraseñas, claves ni datos personales sensibles.",
      inputSchema: z.object({ content: z.string().min(1).max(MEMORY_LIMITS.maxChars).describe("La nota, en una o dos frases") }),
      execute: async (input) => {
        const r = await addMemory(organizationId, agentId, (input as { content: string }).content, "agent");
        return r.ok ? { saved: true, id: r.id } : { saved: false, error: r.error === "full" ? "Memoria llena: borra notas antiguas con forget." : "Nota no válida." };
      },
    }),
    [FORGET]: dynamicTool({
      description: "Borra de tu memoria una nota que ya no es cierta o útil, por su id (aparece en tu memoria).",
      inputSchema: z.object({ id: z.string().min(1).max(100) }),
      execute: async (input) => ({ deleted: await deleteMemory(organizationId, agentId, (input as { id: string }).id) }),
    }),
  };
}

/** Bloque de instrucciones con la memoria y el conocimiento fijo (vacío si no hay nada). */
export function memoryAndKnowledgePrompt(
  memories: { id: string; content: string }[],
  knowledge: { title: string; content: string }[],
  opts: { readOnly?: boolean } = {},
): string {
  const parts: string[] = [];
  if (knowledge.length) {
    parts.push(
      "# Conocimiento de referencia\nDocumentos que debes tener presentes y respetar al trabajar:\n\n" +
        knowledge.map((k) => `<documento titulo="${k.title.replace(/"/g, "'")}">\n${k.content}\n</documento>`).join("\n\n"),
    );
  }
  if (opts.readOnly) {
    if (memories.length) {
      parts.push("# Tu memoria\nLo que recuerdas de conversaciones anteriores:\n" + memories.map((m) => `- ${m.content}`).join("\n"));
    }
  } else {
    parts.push(
      "# Tu memoria\nUsa `remember` para guardar lo que convenga recordar entre conversaciones (preferencias, decisiones, datos del proyecto) y `forget` para borrar lo que ya no valga." +
        (memories.length ? "\nLo que recuerdas:\n" + memories.map((m) => `- [${m.id}] ${m.content}`).join("\n") : "\nAún no recuerdas nada."),
    );
  }
  return parts.join("\n\n");
}
