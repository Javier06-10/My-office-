import "server-only";
import { and, asc, desc, eq, gt, gte, inArray, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { agent, department, officeEvent, task, team, teamMember } from "@/db/schema";
import { resolveAppearance, resolveRoomColor, type Appearance } from "./appearance";
import type { OfficeEvent } from "./events";
import { reduceEvents, type LiveMap } from "./live-state";

const TERMINAL = ["completed", "failed", "cancelled"];

export type OfficeAgent = {
  id: string;
  name: string;
  provider: string;
  model: string;
  appearance: Appearance;
  roles: string[];
};

export type OfficeSnapshot = {
  agents: OfficeAgent[];
  departments: { id: string; name: string; color: string; agentIds: string[] }[];
  tasks: { id: string; title: string; teamId: string; status: string }[];
  live: LiveMap;
  lastEventId: number;
};

function toEvent(e: typeof officeEvent.$inferSelect): OfficeEvent {
  return {
    id: e.id,
    taskId: e.taskId,
    agentId: e.agentId,
    type: e.type as OfficeEvent["type"],
    payload: e.payload as OfficeEvent["payload"],
    createdAt: e.createdAt.toISOString(),
  };
}

/** Todo lo que necesita la oficina visual para pintarse, de una organización. */
export async function officeSnapshot(organizationId: string): Promise<OfficeSnapshot> {
  const [agents, departments, teams, members] = await Promise.all([
    db
      .select({ id: agent.id, name: agent.name, provider: agent.provider, model: agent.model, appearance: agent.appearance })
      .from(agent)
      .where(eq(agent.organizationId, organizationId))
      .orderBy(asc(agent.createdAt)),
    db
      .select()
      .from(department)
      .where(eq(department.organizationId, organizationId))
      .orderBy(asc(department.position), asc(department.createdAt)),
    db.select().from(team).where(eq(team.organizationId, organizationId)).orderBy(asc(team.createdAt)),
    db
      .select({ teamId: teamMember.teamId, agentId: teamMember.agentId, role: teamMember.role, position: teamMember.position })
      .from(teamMember)
      .innerJoin(team, eq(team.id, teamMember.teamId))
      .where(eq(team.organizationId, organizationId))
      .orderBy(asc(teamMember.position)),
  ]);

  const rolesByAgent = new Map<string, string[]>();
  for (const m of members) if (m.role) rolesByAgent.set(m.agentId, [...(rolesByAgent.get(m.agentId) ?? []), m.role]);

  const deps = departments.map((d, i) => {
    const ids: string[] = [];
    for (const tm of teams.filter((t) => t.departmentId === d.id)) {
      for (const m of members.filter((x) => x.teamId === tm.id)) if (!ids.includes(m.agentId)) ids.push(m.agentId);
    }
    return { id: d.id, name: d.name, color: resolveRoomColor(i, d.color), agentIds: ids };
  });

  // Estado vivo: eventos de tareas en curso + los de los últimos minutos (para mostrar "terminó su parte").
  const activeTasks = await db
    .select({ id: task.id, title: task.title, teamId: task.teamId, status: task.status })
    .from(task)
    .where(and(eq(task.organizationId, organizationId), notInArray(task.status, TERMINAL)))
    .orderBy(desc(task.createdAt))
    .limit(50);
  const since = new Date(Date.now() - 10 * 60_000);
  const events = await db
    .select()
    .from(officeEvent)
    .where(
      and(
        eq(officeEvent.organizationId, organizationId),
        or(
          activeTasks.length ? inArray(officeEvent.taskId, activeTasks.map((t) => t.id)) : sql`false`,
          gte(officeEvent.createdAt, since),
        ),
      ),
    )
    .orderBy(asc(officeEvent.id))
    .limit(2000);
  const [{ max }] = await db
    .select({ max: sql<number | null>`max(${officeEvent.id})` })
    .from(officeEvent)
    .where(eq(officeEvent.organizationId, organizationId));

  return {
    agents: agents.map((a) => ({
      id: a.id,
      name: a.name,
      provider: a.provider,
      model: a.model,
      appearance: resolveAppearance(a.id, a.appearance),
      roles: rolesByAgent.get(a.id) ?? [],
    })),
    departments: deps,
    tasks: activeTasks,
    live: reduceEvents(events.map(toEvent)),
    lastEventId: Number(max ?? 0),
  };
}

export async function orgEventsAfter(organizationId: string, afterId: number, limit = 200): Promise<OfficeEvent[]> {
  const rows = await db
    .select()
    .from(officeEvent)
    .where(and(eq(officeEvent.organizationId, organizationId), gt(officeEvent.id, afterId)))
    .orderBy(asc(officeEvent.id))
    .limit(limit);
  return rows.map(toEvent);
}
