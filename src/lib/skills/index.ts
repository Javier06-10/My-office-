import "server-only";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { dynamicTool } from "ai";
import { z } from "zod";
import { db } from "@/db";
import { agent, agentSkill, skill, taskSkill, team, teamMember, teamSkill } from "@/db/schema";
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

/**
 * Skills que un agente puede usar: las suyas, las de sus equipos (como los conectores) y, dentro de una tarea,
 * las que la Presidencia le prestó.
 */
export async function effectiveSkills(organizationId: string, agentId: string, taskId?: string) {
  return db
    .select({ id: skill.id, name: skill.name, description: skill.description, body: skill.body })
    .from(skill)
    .where(
      and(
        eq(skill.organizationId, organizationId),
        or(
          inArray(skill.id, db.select({ id: agentSkill.skillId }).from(agentSkill).where(eq(agentSkill.agentId, agentId))),
          inArray(
            skill.id,
            db
              .select({ id: teamSkill.skillId })
              .from(teamSkill)
              .innerJoin(teamMember, eq(teamMember.teamId, teamSkill.teamId))
              .where(eq(teamMember.agentId, agentId)),
          ),
          taskId ? inArray(skill.id, db.select({ id: taskSkill.skillId }).from(taskSkill).where(eq(taskSkill.taskId, taskId))) : sql`false`,
        ),
      ),
    )
    .orderBy(asc(skill.name));
}

export async function teamSkills(organizationId: string, teamId: string) {
  return db
    .select({ id: skill.id, name: skill.name, description: skill.description })
    .from(teamSkill)
    .innerJoin(skill, eq(skill.id, teamSkill.skillId))
    .where(and(eq(teamSkill.teamId, teamId), eq(skill.organizationId, organizationId)))
    .orderBy(asc(skill.name));
}

/** Reemplaza las skills de un equipo (ya comprobado que es de la organización); ignora ids ajenos. */
export async function setTeamSkills(organizationId: string, teamId: string, skillIds: string[]) {
  const valid = await ownSkillIds(organizationId, inArray(skill.id, skillIds), skillIds.length);
  await db.transaction(async (tx) => {
    await tx.delete(teamSkill).where(eq(teamSkill.teamId, teamId));
    if (valid.length) await tx.insert(teamSkill).values(valid.map((skillId) => ({ teamId, skillId })));
  });
}

/** Presta skills de la biblioteca (por nombre) a una tarea. */
export async function lendSkills(organizationId: string, taskId: string, names: string[]) {
  const ids = await ownSkillIds(organizationId, inArray(skill.name, names), names.length);
  if (ids.length) await db.insert(taskSkill).values(ids.map((skillId) => ({ taskId, skillId }))).onConflictDoNothing();
}

export async function lentSkills(taskId: string) {
  const rows = await db.select({ name: skill.name }).from(taskSkill).innerJoin(skill, eq(skill.id, taskSkill.skillId)).where(eq(taskSkill.taskId, taskId)).orderBy(asc(skill.name));
  return rows.map((r) => r.name);
}

async function ownSkillIds(organizationId: string, match: ReturnType<typeof inArray>, wanted: number): Promise<string[]> {
  if (wanted === 0) return [];
  const rows = await db.select({ id: skill.id }).from(skill).where(and(eq(skill.organizationId, organizationId), match));
  return rows.map((r) => r.id);
}

/** Dónde se usa cada skill (para la biblioteca). */
export async function skillUsage(organizationId: string) {
  const [teams, agents] = await Promise.all([
    db
      .select({ skillId: teamSkill.skillId, id: team.id, name: team.name })
      .from(teamSkill)
      .innerJoin(team, eq(team.id, teamSkill.teamId))
      .where(eq(team.organizationId, organizationId))
      .orderBy(asc(team.name)),
    db
      .select({ skillId: agentSkill.skillId, id: agent.id, name: agent.name })
      .from(agentSkill)
      .innerJoin(agent, eq(agent.id, agentSkill.agentId))
      .where(eq(agent.organizationId, organizationId))
      .orderBy(asc(agent.name)),
  ]);
  return { teams, agents };
}

/** Reparte una skill entre equipos desde la biblioteca. */
export async function setSkillTeams(organizationId: string, skillId: string, teamIds: string[]): Promise<boolean> {
  if (!(await getSkill(organizationId, skillId))) return false;
  const valid = teamIds.length ? await db.select({ id: team.id }).from(team).where(and(eq(team.organizationId, organizationId), inArray(team.id, teamIds))) : [];
  await db.transaction(async (tx) => {
    await tx.delete(teamSkill).where(eq(teamSkill.skillId, skillId));
    if (valid.length) await tx.insert(teamSkill).values(valid.map((t) => ({ teamId: t.id, skillId })));
  });
  return true;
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
