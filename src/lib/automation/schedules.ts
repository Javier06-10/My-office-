import "server-only";
import { and, desc, eq, lte } from "drizzle-orm";
import { db } from "@/db";
import { taskSchedule, team } from "@/db/schema";
import { createTask } from "@/lib/office/orchestrator";
import { isBudgetExceeded } from "@/lib/usage/budget-rules";
import { nextCronRun } from "./cron";

/**
 * Tareas programadas (Cron UTC) por equipo. El worker llama periódicamente a `dispatchDueSchedules()`, que
 * reclama cada programación vencida de forma atómica (`WHERE next_run_at <= now RETURNING *`) para evitar
 * disparos duplicados con varios workers.
 */

export async function listSchedules(organizationId: string) {
  const rows = await db
    .select({
      id: taskSchedule.id,
      teamId: taskSchedule.teamId,
      teamName: team.name,
      title: taskSchedule.title,
      brief: taskSchedule.brief,
      cron: taskSchedule.cron,
      enabled: taskSchedule.enabled,
      lastRunAt: taskSchedule.lastRunAt,
      nextRunAt: taskSchedule.nextRunAt,
      lastTaskId: taskSchedule.lastTaskId,
      createdAt: taskSchedule.createdAt,
    })
    .from(taskSchedule)
    .innerJoin(team, eq(team.id, taskSchedule.teamId))
    .where(eq(taskSchedule.organizationId, organizationId))
    .orderBy(desc(taskSchedule.createdAt));
  return rows;
}

export async function createSchedule(
  organizationId: string,
  userId: string,
  input: { teamId: string; title: string; brief: string; cron: string },
): Promise<{ ok: true; id: string } | { ok: false; error: "invalid_cron" | "invalid_team" }> {
  const next = nextCronRun(input.cron);
  if (!next) return { ok: false, error: "invalid_cron" };
  const [t] = await db
    .select({ id: team.id })
    .from(team)
    .where(and(eq(team.organizationId, organizationId), eq(team.id, input.teamId)))
    .limit(1);
  if (!t) return { ok: false, error: "invalid_team" };

  const id = crypto.randomUUID();
  await db.insert(taskSchedule).values({
    id,
    organizationId,
    teamId: t.id,
    title: input.title.trim(),
    brief: input.brief.trim(),
    cron: input.cron.trim(),
    enabled: true,
    nextRunAt: next,
    createdBy: userId,
  });
  return { ok: true, id };
}

export async function toggleSchedule(organizationId: string, id: string, enabled: boolean) {
  const [row] = await db
    .select({ id: taskSchedule.id, cron: taskSchedule.cron })
    .from(taskSchedule)
    .where(and(eq(taskSchedule.organizationId, organizationId), eq(taskSchedule.id, id)))
    .limit(1);
  if (!row) return;
  const next = enabled ? nextCronRun(row.cron) : null;
  await db
    .update(taskSchedule)
    .set({ enabled, ...(next ? { nextRunAt: next } : {}), updatedAt: new Date() })
    .where(eq(taskSchedule.id, row.id));
}

export async function deleteSchedule(organizationId: string, id: string) {
  await db.delete(taskSchedule).where(and(eq(taskSchedule.organizationId, organizationId), eq(taskSchedule.id, id)));
}

/**
 * Busca programaciones vencidas (`enabled = true` y `next_run_at <= now`), avanza su `next_run_at` de forma
 * atómica y crea la tarea correspondiente en el orquestador. Devuelve cuántas tareas se dispararon.
 */
export async function dispatchDueSchedules(now: Date = new Date()): Promise<number> {
  const due = await db
    .select()
    .from(taskSchedule)
    .where(and(eq(taskSchedule.enabled, true), lte(taskSchedule.nextRunAt, now)))
    .limit(25);

  let fired = 0;
  for (const s of due) {
    const next = nextCronRun(s.cron, now);
    if (!next) {
      await db.update(taskSchedule).set({ enabled: false, updatedAt: now }).where(eq(taskSchedule.id, s.id));
      continue;
    }
    // Reclamo atómico: solo un worker gana si dos comprueban a la vez.
    const claimed = await db
      .update(taskSchedule)
      .set({ lastRunAt: now, nextRunAt: next, updatedAt: now })
      .where(and(eq(taskSchedule.id, s.id), eq(taskSchedule.enabled, true), lte(taskSchedule.nextRunAt, now)))
      .returning();
    if (claimed.length === 0) continue;

    try {
      const taskId = await createTask(s.organizationId, s.teamId, s.createdBy, s.title, s.brief);
      await db.update(taskSchedule).set({ lastTaskId: taskId }).where(eq(taskSchedule.id, s.id));
      fired += 1;
    } catch (err) {
      if (isBudgetExceeded(err)) {
        // En el tope de gasto se salta esta ejecución (no se acumulan): la siguiente se intentará a su hora.
        await db.update(taskSchedule).set({ lastRunAt: s.lastRunAt }).where(eq(taskSchedule.id, s.id));
        console.warn("[schedules] ejecución saltada: límite mensual de gasto alcanzado", { scheduleId: s.id });
        continue;
      }
      console.error("[schedules] no se pudo crear la tarea programada", { scheduleId: s.id, err });
    }
  }
  return fired;
}
