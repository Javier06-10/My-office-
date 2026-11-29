import "server-only";
import type { UIMessage } from "ai";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { department, task, taskStep, team } from "@/db/schema";

/** Todo lo de una sala (departamento) para la vista "dentro de la oficina". Filtra por organización. */
export type RoomData = NonNullable<Awaited<ReturnType<typeof roomData>>>;

export async function roomData(organizationId: string, departmentId: string) {
  const [dep] = await db
    .select()
    .from(department)
    .where(and(eq(department.organizationId, organizationId), eq(department.id, departmentId)))
    .limit(1);
  if (!dep) return null;

  const teams = await db
    .select({
      id: team.id,
      name: team.name,
      autonomous: team.autonomous,
      autoApproveTools: team.autoApproveTools,
      autoPr: team.autoPr,
      repoFullName: team.repoFullName,
      workspace: team.workspace,
    })
    .from(team)
    .where(and(eq(team.organizationId, organizationId), eq(team.departmentId, dep.id)));
  const teamIds = teams.map((t) => t.id);
  if (teamIds.length === 0) return { department: dep, teams, recentTasks: [], work: [], planApprovals: [], toolApprovals: [] };

  const recentTasks = await db
    .select({ id: task.id, title: task.title, status: task.status, teamId: task.teamId, prUrl: task.prUrl })
    .from(task)
    .where(and(eq(task.organizationId, organizationId), inArray(task.teamId, teamIds)))
    .orderBy(desc(task.createdAt))
    .limit(8);

  const active = await db
    .select({
      stepId: taskStep.id,
      agentId: taskStep.agentId,
      stepTitle: taskStep.title,
      stepStatus: taskStep.status,
      messages: taskStep.messages,
      taskId: task.id,
      taskTitle: task.title,
      teamId: task.teamId,
    })
    .from(taskStep)
    .innerJoin(task, eq(task.id, taskStep.taskId))
    .where(
      and(
        eq(task.organizationId, organizationId),
        inArray(task.teamId, teamIds),
        inArray(taskStep.status, ["running", "awaiting_approval"]),
      ),
    );

  return {
    department: dep,
    teams,
    recentTasks,
    /** En qué trabaja cada agente ahora mismo. */
    work: active.map((a) => ({
      agentId: a.agentId,
      taskId: a.taskId,
      taskTitle: a.taskTitle,
      teamId: a.teamId,
      stepTitle: a.stepTitle,
      stepStatus: a.stepStatus,
    })),
    planApprovals: recentTasks.filter((t) => t.status === "awaiting_plan_approval"),
    toolApprovals: active
      .filter((a) => a.stepStatus === "awaiting_approval" && Array.isArray(a.messages) && a.messages.length > 0)
      .map((a) => ({
        stepId: a.stepId,
        agentId: a.agentId,
        taskId: a.taskId,
        taskTitle: a.taskTitle,
        teamId: a.teamId,
        stepTitle: a.stepTitle,
        message: (a.messages as UIMessage[]).at(-1)!,
      })),
  };
}

export async function setTeamAutonomy(
  organizationId: string,
  teamId: string,
  s: { autonomous: boolean; autoApproveTools: boolean },
) {
  await db
    .update(team)
    .set({ autonomous: s.autonomous, autoApproveTools: s.autonomous && s.autoApproveTools, updatedAt: new Date() })
    .where(and(eq(team.organizationId, organizationId), eq(team.id, teamId)));
}
