import "server-only";
import { and, asc, desc, eq, gt, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agent, department, officeEvent, task, taskStep, team, teamMember } from "@/db/schema";
import { defaultOfficeId } from "@/lib/agents";

/** Datos de departamentos, equipos y tareas. Todo filtra por `organizationId` del contexto verificado. */

export async function listDepartments(organizationId: string) {
  return db
    .select()
    .from(department)
    .where(eq(department.organizationId, organizationId))
    .orderBy(asc(department.position), asc(department.createdAt));
}

export async function createDepartment(organizationId: string, name: string) {
  const officeId = await defaultOfficeId(organizationId);
  if (!officeId) throw new Error("La organización no tiene oficina");
  const existing = await listDepartments(organizationId);
  const id = crypto.randomUUID();
  await db.insert(department).values({ id, organizationId, officeId, name, position: existing.length });
  return id;
}

export async function listTeams(organizationId: string) {
  return db.select().from(team).where(eq(team.organizationId, organizationId)).orderBy(asc(team.createdAt));
}

export async function getTeam(organizationId: string, teamId: string) {
  const [row] = await db
    .select()
    .from(team)
    .where(and(eq(team.organizationId, organizationId), eq(team.id, teamId)))
    .limit(1);
  return row ?? null;
}

export async function createTeam(
  organizationId: string,
  input: { departmentId: string; name: string; description: string },
) {
  const [dep] = await db
    .select({ id: department.id })
    .from(department)
    .where(and(eq(department.organizationId, organizationId), eq(department.id, input.departmentId)))
    .limit(1);
  if (!dep) throw new Error("Departamento no válido");
  const id = crypto.randomUUID();
  await db.insert(team).values({ id, organizationId, ...input });
  return id;
}

export async function deleteTeam(organizationId: string, teamId: string) {
  await db.delete(team).where(and(eq(team.organizationId, organizationId), eq(team.id, teamId)));
}

export async function teamMembers(organizationId: string, teamId: string) {
  return db
    .select({ agentId: agent.id, name: agent.name, role: teamMember.role, position: teamMember.position, provider: agent.provider, model: agent.model })
    .from(teamMember)
    .innerJoin(agent, eq(agent.id, teamMember.agentId))
    .where(and(eq(teamMember.teamId, teamId), eq(agent.organizationId, organizationId)))
    .orderBy(asc(teamMember.position));
}

/** Reemplaza miembros (en orden) y líder. Ignora agentes que no sean de la organización. */
export async function setTeamMembers(
  organizationId: string,
  teamId: string,
  members: { agentId: string; role: string }[],
  leadAgentId: string | null,
) {
  const ids = members.map((m) => m.agentId);
  const valid = new Set(
    ids.length
      ? (
          await db
            .select({ id: agent.id })
            .from(agent)
            .where(and(eq(agent.organizationId, organizationId), inArray(agent.id, ids)))
        ).map((r) => r.id)
      : [],
  );
  const rows = members.filter((m) => valid.has(m.agentId));
  await db.transaction(async (tx) => {
    await tx.delete(teamMember).where(eq(teamMember.teamId, teamId));
    if (rows.length) {
      await tx.insert(teamMember).values(rows.map((m, i) => ({ teamId, agentId: m.agentId, role: m.role, position: i })));
    }
    await tx
      .update(team)
      .set({ leadAgentId: leadAgentId && valid.has(leadAgentId) ? leadAgentId : (rows[0]?.agentId ?? null), updatedAt: new Date() })
      .where(and(eq(team.id, teamId), eq(team.organizationId, organizationId)));
  });
}

export async function listTasks(organizationId: string, teamId: string) {
  return db
    .select({ id: task.id, title: task.title, status: task.status, createdAt: task.createdAt })
    .from(task)
    .where(and(eq(task.organizationId, organizationId), eq(task.teamId, teamId)))
    .orderBy(desc(task.createdAt))
    .limit(50);
}

export async function getTask(organizationId: string, taskId: string) {
  const [row] = await db
    .select()
    .from(task)
    .where(and(eq(task.organizationId, organizationId), eq(task.id, taskId)))
    .limit(1);
  return row ?? null;
}

export async function taskSteps(taskId: string) {
  return db.select().from(taskStep).where(eq(taskStep.taskId, taskId)).orderBy(asc(taskStep.position));
}

export async function eventsAfter(organizationId: string, taskId: string, afterId: number, limit = 200) {
  return db
    .select()
    .from(officeEvent)
    .where(and(eq(officeEvent.organizationId, organizationId), eq(officeEvent.taskId, taskId), gt(officeEvent.id, afterId)))
    .orderBy(asc(officeEvent.id))
    .limit(limit);
}
