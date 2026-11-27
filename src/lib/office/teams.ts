import "server-only";
import { and, asc, desc, eq, gt, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agent, department, officeEvent, task, taskStep, team, teamMember } from "@/db/schema";
import { createAgent, defaultOfficeId } from "@/lib/agents";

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

export async function setDepartmentColor(organizationId: string, departmentId: string, color: string | null) {
  await db
    .update(department)
    .set({ color, updatedAt: new Date() })
    .where(and(eq(department.organizationId, organizationId), eq(department.id, departmentId)));
}

/** Sube o baja un departamento en el orden de la oficina (renumera posiciones 0..n-1). */
export async function moveDepartment(organizationId: string, departmentId: string, direction: -1 | 1) {
  const list = await listDepartments(organizationId);
  const i = list.findIndex((d) => d.id === departmentId);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  await db.transaction(async (tx) => {
    for (const [pos, d] of list.entries()) {
      await tx.update(department).set({ position: pos }).where(eq(department.id, d.id));
    }
  });
}

export async function setTeamCodeSettings(
  organizationId: string,
  teamId: string,
  s: Partial<{
    workspace: boolean;
    repoFullName: string | null;
    baseBranch: string | null;
    autoPr: boolean;
    githubInstallationId: string | null;
  }>,
) {
  await db
    .update(team)
    .set({ ...s, updatedAt: new Date() })
    .where(and(eq(team.organizationId, organizationId), eq(team.id, teamId)));
}

/**
 * Crea un agente nuevo y lo añade al final del equipo (no toca al líder salvo que el equipo no tuviera).
 * Si no se dan instrucciones, se generan a partir del rol (y del espacio de trabajo si es equipo de código).
 */
export async function createTeamMember(
  organizationId: string,
  userId: string,
  teamId: string,
  input: { name: string; role: string; provider: string; model: string; systemPrompt: string },
) {
  const t = await getTeam(organizationId, teamId);
  if (!t) throw new Error("Equipo no válido");
  const prompt =
    input.systemPrompt ||
    [
      `Eres ${input.role || input.name} en el equipo «${t.name}». Respondes en el idioma del encargo y eres concreto.`,
      t.workspace
        ? "Trabajas en el espacio de trabajo del equipo con la herramienta bash: lee lo que hicieron tus compañeros antes de actuar."
        : "Lee el trabajo de tus compañeros antes de hacer tu parte.",
    ].join("\n");
  const agentId = await createAgent(organizationId, userId, {
    name: input.name,
    description: input.role,
    provider: input.provider,
    model: input.model,
    systemPrompt: prompt,
    temperature: null,
  });
  const current = await teamMembers(organizationId, teamId);
  await setTeamMembers(
    organizationId,
    teamId,
    [...current.map((m) => ({ agentId: m.agentId, role: m.role })), { agentId, role: input.role }],
    t.leadAgentId,
  );
  return agentId;
}
