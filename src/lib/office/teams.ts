import "server-only";
import { and, asc, desc, eq, gt, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agent, department, officeEvent, skill, task, taskSkill, taskStep, team, teamMember } from "@/db/schema";
import { createAgent, defaultOfficeId } from "@/lib/agents";
import { taskBudget } from "@/lib/usage/budget";
import type { OfficeEventPayloads } from "./events";
import { categoryHasWorkspace, type TeamCategory } from "./categories";

/** Datos de departamentos, equipos y tareas. Todo filtra por `organizationId` del contexto verificado. */

export async function listDepartments(organizationId: string) {
  return db
    .select()
    .from(department)
    .where(eq(department.organizationId, organizationId))
    .orderBy(asc(department.position), asc(department.createdAt));
}

export async function createDepartment(organizationId: string, name: string, color: string | null = null) {
  const officeId = await defaultOfficeId(organizationId);
  if (!officeId) throw new Error("La organización no tiene oficina");
  const existing = await listDepartments(organizationId);
  const id = crypto.randomUUID();
  await db.insert(department).values({ id, organizationId, officeId, name, color, position: existing.length });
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

/**
 * Crea un equipo de una categoría. Sin `departmentId`, va a la sala que se llama como la categoría
 * (`roomName`, ya traducido), y si no existe se crea. Los de programación nacen con espacio de trabajo.
 */
export async function createTeam(
  organizationId: string,
  input: { departmentId: string | null; roomName: string; category: TeamCategory; name: string; description: string },
) {
  let departmentId: string;
  if (input.departmentId) {
    const [dep] = await db
      .select({ id: department.id })
      .from(department)
      .where(and(eq(department.organizationId, organizationId), eq(department.id, input.departmentId)))
      .limit(1);
    if (!dep) throw new Error("Departamento no válido");
    departmentId = dep.id;
  } else {
    const wanted = input.roomName.trim().toLocaleLowerCase();
    const existing = (await listDepartments(organizationId)).find((d) => d.name.trim().toLocaleLowerCase() === wanted);
    departmentId = existing?.id ?? (await createDepartment(organizationId, input.roomName.trim()));
  }
  const id = crypto.randomUUID();
  await db.insert(team).values({
    id,
    organizationId,
    departmentId,
    category: input.category,
    name: input.name,
    description: input.description,
    workspace: categoryHasWorkspace(input.category),
  });
  return id;
}

export async function setTeamCategory(organizationId: string, teamId: string, category: TeamCategory) {
  await db
    .update(team)
    .set({ category, updatedAt: new Date() })
    .where(and(eq(team.organizationId, organizationId), eq(team.id, teamId)));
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
    .select({ id: task.id, title: task.title, status: task.status, priority: task.priority, parentTaskId: task.parentTaskId, createdAt: task.createdAt })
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

/** Cómo dirige la Presidencia una tarea (ya comprobada de la organización): decisiones, gasto, skills y subtareas. */
export async function taskDirection(t: typeof task.$inferSelect) {
  const [decisions, children, skills, budget] = await Promise.all([
    db
      .select({ id: officeEvent.id, payload: officeEvent.payload })
      .from(officeEvent)
      .where(and(eq(officeEvent.organizationId, t.organizationId), eq(officeEvent.taskId, t.id), eq(officeEvent.type, "president.decision")))
      .orderBy(asc(officeEvent.id)),
    db
      .select({ id: task.id, title: task.title, status: task.status, teamId: task.teamId, teamName: team.name })
      .from(task)
      .innerJoin(team, eq(team.id, task.teamId))
      .where(eq(task.parentTaskId, t.id))
      .orderBy(asc(task.createdAt)),
    db.select({ name: skill.name }).from(taskSkill).innerJoin(skill, eq(skill.id, taskSkill.skillId)).where(eq(taskSkill.taskId, t.id)).orderBy(asc(skill.name)),
    taskBudget(t.id),
  ]);
  return {
    managed: t.managed,
    acceptance: t.acceptance,
    decisions: decisions.map((d) => ({ id: d.id, ...(d.payload as OfficeEventPayloads["president.decision"]) })),
    children,
    skills: skills.map((s) => s.name),
    budget,
  };
}
export type TaskDirection = Awaited<ReturnType<typeof taskDirection>>;

export async function setTeamDirection(
  organizationId: string,
  teamId: string,
  s: { presidentManaged: boolean; maxActiveTasks: number; taskBudgetMicros: number | null },
) {
  await db
    .update(team)
    .set({ ...s, updatedAt: new Date() })
    .where(and(eq(team.organizationId, organizationId), eq(team.id, teamId)));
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
  input: { name: string; role: string; provider: string; model: string; systemPrompt: string; expertise?: string },
) {
  const t = await getTeam(organizationId, teamId);
  if (!t) throw new Error("Equipo no válido");
  const prompt =
    input.systemPrompt ||
    [
      `Eres ${input.role || input.name} en el equipo «${t.name}». Respondes en el idioma del encargo y eres concreto.`,
      ...(input.expertise ? [input.expertise] : []),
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
  // El agente nace del área del equipo: así aparece como "de esta área" en otros equipos de la misma categoría.
  await db.update(agent).set({ category: t.category }).where(eq(agent.id, agentId));
  const current = await teamMembers(organizationId, teamId);
  await setTeamMembers(
    organizationId,
    teamId,
    [...current.map((m) => ({ agentId: m.agentId, role: m.role })), { agentId, role: input.role }],
    t.leadAgentId,
  );
  return agentId;
}

/** Añade un agente que ya existe al final del equipo. Si no tenía área, toma la del equipo. */
export async function addExistingTeamMember(organizationId: string, teamId: string, agentId: string, role: string) {
  const t = await getTeam(organizationId, teamId);
  if (!t) throw new Error("Equipo no válido");
  const [a] = await db
    .select({ id: agent.id, category: agent.category })
    .from(agent)
    .where(and(eq(agent.organizationId, organizationId), eq(agent.id, agentId)))
    .limit(1);
  if (!a) throw new Error("Agente no válido");
  const current = await teamMembers(organizationId, teamId);
  if (current.some((m) => m.agentId === agentId)) return;
  if (!a.category) await db.update(agent).set({ category: t.category }).where(eq(agent.id, agentId));
  await setTeamMembers(
    organizationId,
    teamId,
    [...current.map((m) => ({ agentId: m.agentId, role: m.role })), { agentId, role }],
    t.leadAgentId,
  );
}

/** Pone el mismo proveedor y modelo a todos los miembros del equipo. Devuelve cuántos agentes cambió. */
export async function setTeamModel(organizationId: string, teamId: string, provider: string, model: string) {
  const ids = (await teamMembers(organizationId, teamId)).map((m) => m.agentId);
  if (ids.length === 0) return 0;
  await db
    .update(agent)
    .set({ provider, model, updatedAt: new Date() })
    .where(and(eq(agent.organizationId, organizationId), inArray(agent.id, ids)));
  return ids.length;
}
