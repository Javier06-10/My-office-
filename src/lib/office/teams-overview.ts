import "server-only";
import { and, asc, eq, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { agent, task, team, teamMember } from "@/db/schema";
import { resolveAppearance } from "./appearance";

const TERMINAL = ["completed", "failed", "cancelled"];

export type TeamOverview = {
  id: string;
  departmentId: string;
  name: string;
  description: string;
  category: string;
  repoFullName: string | null;
  autonomous: boolean;
  workspace: boolean;
  members: { id: string; name: string; role: string; color: string; lead: boolean }[];
  activeTasks: number;
};

/** Equipos de la organización con sus miembros (color y líder) y cuántas tareas tienen en marcha. */
export async function teamsOverview(organizationId: string): Promise<TeamOverview[]> {
  const [teams, members, active] = await Promise.all([
    db.select().from(team).where(eq(team.organizationId, organizationId)).orderBy(asc(team.createdAt)),
    db
      .select({ teamId: teamMember.teamId, id: agent.id, name: agent.name, role: teamMember.role, appearance: agent.appearance })
      .from(teamMember)
      .innerJoin(agent, eq(agent.id, teamMember.agentId))
      .where(eq(agent.organizationId, organizationId))
      .orderBy(asc(teamMember.position)),
    db
      .select({ teamId: task.teamId, n: sql<number>`count(*)::int` })
      .from(task)
      .where(and(eq(task.organizationId, organizationId), notInArray(task.status, TERMINAL)))
      .groupBy(task.teamId),
  ]);
  return teams.map((t) => ({
    id: t.id,
    departmentId: t.departmentId,
    name: t.name,
    description: t.description,
    category: t.category,
    repoFullName: t.repoFullName,
    autonomous: t.autonomous,
    workspace: t.workspace,
    members: members
      .filter((m) => m.teamId === t.id)
      .map((m) => ({
        id: m.id,
        name: m.name,
        role: m.role,
        color: resolveAppearance(m.id, m.appearance).color,
        lead: m.id === t.leadAgentId,
      })),
    activeTasks: Number(active.find((a) => a.teamId === t.id)?.n ?? 0),
  }));
}
