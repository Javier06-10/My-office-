import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { officeEvent, task, team } from "@/db/schema";
import { enqueue } from "@/lib/queue";
import { agedPriority, digest, type TeamLoad } from "./direction-rules";
import { isTerminal, type TaskStatus } from "./events";
import { listTeams, teamMembers } from "./teams";

/**
 * Turnos de un equipo: como mucho `team.maxActiveTasks` tareas a la vez y el resto en cola por prioridad. Solo
 * ocupan sitio las que trabajan; las que esperan al usuario (plan, permiso, atención) lo dejan libre, así que al
 * responderlas se puede pasar del máximo un rato. Una tarea repartida en subtareas tampoco ocupa sitio.
 */
const ACTIVE: TaskStatus[] = ["planning", "running"];
const noChildren = sql`not exists (select 1 from ${task} c where c.parent_task_id = ${task.id})`;

/** Pone en marcha las tareas en cola que quepan. Se puede llamar siempre que algo cambie: es idempotente. */
export async function dispatchTeam(teamId: string, now = new Date()): Promise<string[]> {
  const started = await db.transaction(async (tx) => {
    // El candado sobre el equipo evita que dos workers llenen el mismo hueco.
    const [t] = await tx.select({ max: team.maxActiveTasks }).from(team).where(eq(team.id, teamId)).for("update");
    if (!t) return [];
    const [active] = await tx
      .select({ n: sql`count(*)`.mapWith(Number) })
      .from(task)
      .where(and(eq(task.teamId, teamId), inArray(task.status, ACTIVE), noChildren));
    let free = t.max - (active?.n ?? 0);
    if (free <= 0) return [];
    const queued = await tx.select().from(task).where(and(eq(task.teamId, teamId), eq(task.status, "queued"))).orderBy(asc(task.createdAt)).limit(500);
    queued.sort((a, b) => agedPriority(a.priority, a.createdAt, now) - agedPriority(b.priority, b.createdAt, now) || a.createdAt.getTime() - b.createdAt.getTime());
    const depIds = [...new Set(queued.flatMap((q) => q.dependsOnTaskIds))];
    const deps = depIds.length ? await tx.select({ id: task.id, title: task.title, status: task.status, result: task.result }).from(task).where(inArray(task.id, depIds)) : [];
    const rows: (typeof task.$inferSelect)[] = [];
    for (const q of queued) {
      if (free <= 0) break;
      const mine = deps.filter((d) => q.dependsOnTaskIds.includes(d.id));
      if (mine.some((d) => !isTerminal(d.status as TaskStatus))) continue;
      const previous = mine.map((d) => `## ${d.title}\n${d.status === "completed" ? digest(d.result ?? "") : "(cancelada: no hay resultado)"}`).join("\n\n");
      const [row] = await tx
        .update(task)
        .set({ status: "planning", updatedAt: now, ...(previous ? { brief: `${q.brief}\n\n# Resultados de las subtareas anteriores\n${previous}` } : {}) })
        .where(and(eq(task.id, q.id), eq(task.status, "queued")))
        .returning();
      if (!row) continue;
      rows.push(row);
      free -= 1;
    }
    return rows;
  });
  for (const t of started) {
    await db.insert(officeEvent).values({ organizationId: t.organizationId, taskId: t.id, agentId: null, type: "task.status", payload: { status: "planning", teamId: t.teamId } });
    await enqueue("task.plan", { taskId: t.id }, { priority: t.priority, organizationId: t.organizationId });
  }
  return started.map((t) => t.id);
}

/** Red de seguridad del worker: si un proceso murió entre terminar una tarea y dar el turno, aquí se recupera. */
export async function dispatchQueued(): Promise<void> {
  const rows = await db.selectDistinct({ teamId: task.teamId }).from(task).where(eq(task.status, "queued"));
  for (const r of rows) await dispatchTeam(r.teamId);
}

/** Carga y especialidad de cada equipo con miembros (para que la Presidencia reparta). */
export async function teamLoads(organizationId: string): Promise<TeamLoad[]> {
  const [teams, counts] = await Promise.all([
    listTeams(organizationId),
    db
      .select({ teamId: task.teamId, status: task.status, n: sql`count(*)`.mapWith(Number) })
      .from(task)
      .where(and(eq(task.organizationId, organizationId), inArray(task.status, [...ACTIVE, "queued"]), noChildren))
      .groupBy(task.teamId, task.status),
  ]);
  const loads = await Promise.all(
    teams.map(async (t) => {
      const mine = counts.filter((c) => c.teamId === t.id);
      return {
        id: t.id,
        name: t.name,
        category: t.category,
        description: t.description,
        roles: (await teamMembers(organizationId, t.id)).map((m) => m.role || m.name),
        repoFullName: t.repoFullName,
        running: mine.filter((c) => c.status !== "queued").reduce((s, c) => s + c.n, 0),
        queued: mine.find((c) => c.status === "queued")?.n ?? 0,
        maxActive: t.maxActiveTasks,
      };
    }),
  );
  return loads.filter((l) => l.roles.length > 0);
}
