import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agent, task, taskStep } from "@/db/schema";
import { getOrgContext } from "@/lib/org-context";

/**
 * Lo que está haciendo un agente AHORA: su paso en curso (o el último de la última media hora) con el texto
 * completo que lleva escrito. Lo usa el monitor en vivo de la sala, que lo consulta cada poco mientras trabaja.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/office/agents/[agentId]/live">) {
  const org = await getOrgContext(req.headers);
  if (!org) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { agentId } = await ctx.params;
  const [a] = await db
    .select({ id: agent.id })
    .from(agent)
    .where(and(eq(agent.organizationId, org.organizationId), eq(agent.id, agentId)))
    .limit(1);
  if (!a) return Response.json({ error: "not_found" }, { status: 404 });

  const select = {
    stepId: taskStep.id,
    stepTitle: taskStep.title,
    status: taskStep.status,
    output: taskStep.output,
    startedAt: taskStep.startedAt,
    finishedAt: taskStep.finishedAt,
    taskId: task.id,
    taskTitle: task.title,
    teamId: task.teamId,
  };
  const base = and(eq(taskStep.agentId, a.id), eq(task.organizationId, org.organizationId));
  const [active] = await db
    .select(select)
    .from(taskStep)
    .innerJoin(task, eq(task.id, taskStep.taskId))
    .where(and(base, inArray(taskStep.status, ["running", "awaiting_approval"])))
    .orderBy(desc(taskStep.startedAt))
    .limit(1);
  const [recent] = active
    ? [active]
    : await db
        .select(select)
        .from(taskStep)
        .innerJoin(task, eq(task.id, taskStep.taskId))
        .where(and(base, eq(taskStep.status, "completed")))
        .orderBy(desc(taskStep.finishedAt))
        .limit(1);
  const fresh = recent && (active || (recent.finishedAt && Date.now() - recent.finishedAt.getTime() < 30 * 60_000));
  if (!fresh) return Response.json({ step: null }, { headers: { "cache-control": "no-store" } });
  return Response.json(
    {
      step: {
        id: recent.stepId,
        title: recent.stepTitle,
        status: recent.status,
        text: recent.output ?? "",
        startedAt: recent.startedAt?.toISOString() ?? null,
        finishedAt: recent.finishedAt?.toISOString() ?? null,
      },
      task: { id: recent.taskId, title: recent.taskTitle, teamId: recent.teamId },
    },
    { headers: { "cache-control": "no-store" } },
  );
}
