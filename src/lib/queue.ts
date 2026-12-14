import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { job } from "@/db/schema";

/**
 * Cola de trabajos sobre la propia BD (PostgreSQL o PGlite, sin servicios extra).
 * - Se reclama un trabajo con `FOR UPDATE SKIP LOCKED`: varios workers no cogen el mismo.
 * - Un trabajo `running` con el candado más viejo que LOCK_TIMEOUT se considera abandonado (el proceso murió)
 *   y vuelve a estar disponible.
 * - Sin reintentos automáticos: un paso de agente puede tener efectos (herramientas), repetirlo a ciegas no
 *   es seguro. El orquestador decide qué hacer con un fallo.
 */
export const LOCK_TIMEOUT_MINUTES = 15;

export type JobType = "task.plan" | "task.step" | "task.finalize" | "meeting.run" | "meeting.reply";
export type QueuedJob = { id: string; type: JobType; payload: Record<string, unknown>; attempts: number };

export async function enqueue(type: JobType, payload: Record<string, unknown>) {
  await db.insert(job).values({ id: crypto.randomUUID(), type, payload });
}

/** Encola solo si no hay ya un trabajo `queued` o `running` idéntico (evita duplicados en pasos paralelos). */
export async function enqueueUnique(type: JobType, payload: Record<string, unknown>): Promise<boolean> {
  const serialized = JSON.stringify(payload);
  const existing = await db.execute(sql`
    select id from ${job}
     where type = ${type}
       and status in ('queued', 'running')
       and payload = ${serialized}::jsonb
     limit 1`);
  if (rowsOf(existing).length > 0) return false;
  await enqueue(type, payload);
  return true;
}

type Row = { id: string; type: string; payload: unknown; attempts: number };

/** Filas de `db.execute`: postgres-js devuelve un array; PGlite, `{ rows }`. */
function rowsOf(result: unknown): Row[] {
  if (Array.isArray(result)) return result as Row[];
  return ((result as { rows?: Row[] }).rows ?? []) as Row[];
}

export async function claimNext(): Promise<QueuedJob | null> {
  const result = await db.execute(sql`
    update ${job}
       set status = 'running', locked_at = now(), attempts = ${job.attempts} + 1
     where ${job.id} = (
       select id from ${job}
        where (status = 'queued' and run_after <= now())
           or (status = 'running' and locked_at < now() - make_interval(mins => ${LOCK_TIMEOUT_MINUTES}))
        order by created_at
        for update skip locked
        limit 1)
    returning id, type, payload, attempts`);
  const [row] = rowsOf(result);
  if (!row) return null;
  const payload = typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload;
  return { id: row.id, type: row.type as JobType, payload: payload as Record<string, unknown>, attempts: row.attempts };
}

export async function completeJob(id: string) {
  await db.update(job).set({ status: "done", lockedAt: null }).where(eq(job.id, id));
}

/** Renueva el candado de un trabajo en curso (heartbeat) para que turnos largos no se reclamen dos veces. */
export async function touchJob(id: string) {
  await db
    .update(job)
    .set({ lockedAt: new Date() })
    .where(sql`${job.id} = ${id} and ${job.status} = 'running'`);
}

export async function failJob(id: string, error: string) {
  await db
    .update(job)
    .set({ status: "failed", lockedAt: null, lastError: error.slice(0, 2000) })
    .where(eq(job.id, id));
}
