import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { dynamicTool } from "ai";
import { z } from "zod";
import { db } from "@/db";
import { agentSkill, skill } from "@/db/schema";
import type { ParsedSkill } from "./parse";

export async function listSkills(organizationId: string) {
  return db
    .select({ id: skill.id, name: skill.name, description: skill.description, updatedAt: skill.updatedAt })
    .from(skill)
    .where(eq(skill.organizationId, organizationId))
    .orderBy(asc(skill.name));
}

export async function getSkill(organizationId: string, skillId: string) {
  const [row] = await db
    .select()
    .from(skill)
    .where(and(eq(skill.organizationId, organizationId), eq(skill.id, skillId)))
    .limit(1);
  return row ?? null;
}

/** Crea o, si ya existe una con ese nombre en la organización, la actualiza. */
export async function upsertSkill(organizationId: string, userId: string, data: ParsedSkill) {
  const id = crypto.randomUUID();
  const [row] = await db
    .insert(skill)
    .values({ id, organizationId, createdBy: userId, ...data })
    .onConflictDoUpdate({
      target: [skill.organizationId, skill.name],
      set: { description: data.description, body: data.body, updatedAt: new Date() },
    })
    .returning();
  return row.id;
}

export async function deleteSkill(organizationId: string, skillId: string) {
  await db.delete(skill).where(and(eq(skill.organizationId, organizationId), eq(skill.id, skillId)));
}

/** Skills vinculadas a un agente (el agente ya se comprobó que es de la organización). */
export async function agentSkills(organizationId: string, agentId: string) {
  return db
    .select({ id: skill.id, name: skill.name, description: skill.description, body: skill.body })
    .from(agentSkill)
    .innerJoin(skill, eq(skill.id, agentSkill.skillId))
    .where(and(eq(agentSkill.agentId, agentId), eq(skill.organizationId, organizationId)))
    .orderBy(asc(skill.name));
}

/** Reemplaza las skills del agente; ignora ids que no sean de la organización. */
export async function setAgentSkills(organizationId: string, agentId: string, skillIds: string[]) {
  const valid = skillIds.length
    ? await db
        .select({ id: skill.id })
        .from(skill)
        .where(and(eq(skill.organizationId, organizationId), inArray(skill.id, skillIds)))
    : [];
  await db.transaction(async (tx) => {
    await tx.delete(agentSkill).where(eq(agentSkill.agentId, agentId));
    if (valid.length) await tx.insert(agentSkill).values(valid.map((s) => ({ agentId, skillId: s.id })));
  });
}

/**
 * Herramienta `load_skill`: devuelve el cuerpo de una skill del agente por su nombre.
 * Solo lectura y sin efectos: no necesita aprobación.
 */
export function loadSkillTool(skills: { name: string; body: string }[]) {
  const byName = new Map(skills.map((s) => [s.name, s.body]));
  return dynamicTool({
    description: "Carga las instrucciones completas de una de tus skills por su nombre.",
    inputSchema: z.object({ name: z.string().describe("Nombre exacto de la skill") }),
    execute: async (input) => {
      const { name } = input as { name: string };
      const body = byName.get(name);
      return body ? { name, instructions: body } : { error: `No tienes ninguna skill llamada "${name}"` };
    },
  });
}
