import "server-only";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { agent, agentMcpServer, agentSkill, department, mcpServer, officeEvent, skill, task, team, teamMember, teamSkill } from "@/db/schema";
import { resolveAppearance, resolveRoomColor, type Appearance } from "./appearance";
import { agentScreen, type ScreenKind } from "./categories";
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
  /** Modo enfoque: no se levanta ni le interrumpen. */
  focus: boolean;
  /** Qué muestra su monitor al trabajar (según la categoría de sus equipos). */
  screen: ScreenKind;
  /** Skills y servidores MCP que tiene activos (nombres). */
  skills: string[];
  mcps: string[];
  /** Sus últimos eventos (más reciente primero) para el registro del panel. */
  recent: OfficeEvent[];
};

export type OfficeSnapshot = {
  agents: OfficeAgent[];
  departments: { id: string; name: string; color: string; agentIds: string[] }[];
  /** Equipos y miembros (en orden): para juntar al equipo en reuniones. */
  teams: { id: string; name: string; departmentId: string; agentIds: string[]; repo: string | null; branch: string | null }[];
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
      .select({
        id: agent.id,
        name: agent.name,
        provider: agent.provider,
        model: agent.model,
        appearance: agent.appearance,
        focus: agent.focus,
      })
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

  // Qué se ve en el monitor de cada agente: sale de la categoría de sus equipos (ver categories.ts).
  const screenOf = (agentId: string) =>
    agentScreen(teams.filter((tm) => members.some((m) => m.agentId === agentId && m.teamId === tm.id)));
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

  // Para el panel del agente: skills, MCP y su actividad reciente (aunque sea de hace horas).
  const [skillRows, mcpRows, recentRows] = await Promise.all([
    db
      .select({ agentId: agentSkill.agentId, name: skill.name })
      .from(agentSkill)
      .innerJoin(skill, eq(skill.id, agentSkill.skillId))
      .where(eq(skill.organizationId, organizationId))
      // Las suyas y las de sus equipos, sin repetir.
      .union(
        db
          .select({ agentId: teamMember.agentId, name: skill.name })
          .from(teamSkill)
          .innerJoin(skill, eq(skill.id, teamSkill.skillId))
          .innerJoin(teamMember, eq(teamMember.teamId, teamSkill.teamId))
          .where(eq(skill.organizationId, organizationId)),
      )
      .orderBy(asc(skill.name)),
    db
      .select({ agentId: agentMcpServer.agentId, name: mcpServer.name })
      .from(agentMcpServer)
      .innerJoin(mcpServer, eq(mcpServer.id, agentMcpServer.mcpServerId))
      .where(eq(mcpServer.organizationId, organizationId))
      .orderBy(asc(mcpServer.name)),
    db
      .select()
      .from(officeEvent)
      .where(
        and(
          eq(officeEvent.organizationId, organizationId),
          isNotNull(officeEvent.agentId),
          inArray(officeEvent.type, ["step.output", "tool.called", "handoff", "agent.state"]),
        ),
      )
      .orderBy(desc(officeEvent.id))
      .limit(400),
  ]);
  const recentByAgent = new Map<string, OfficeEvent[]>();
  for (const r of recentRows) {
    const list = recentByAgent.get(r.agentId!) ?? [];
    if (list.length < 6) list.push(toEvent(r));
    recentByAgent.set(r.agentId!, list);
  }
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
      focus: a.focus,
      screen: screenOf(a.id),
      skills: skillRows.filter((r) => r.agentId === a.id).map((r) => r.name),
      mcps: mcpRows.filter((r) => r.agentId === a.id).map((r) => r.name),
      recent: recentByAgent.get(a.id) ?? [],
    })),
    departments: deps,
    teams: teams.map((tm) => ({
      id: tm.id,
      name: tm.name,
      departmentId: tm.departmentId,
      agentIds: members.filter((m) => m.teamId === tm.id).map((m) => m.agentId),
      repo: tm.repoFullName,
      branch: tm.repoFullName ? tm.baseBranch : null,
    })),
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
