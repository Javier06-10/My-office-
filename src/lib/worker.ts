import "server-only";
import { serverEnv } from "@/env";
import { claimNext, completeJob, failJob, touchJob, type JobType } from "./queue";
import { handleFinalize, handlePlan, handleStep } from "./office/orchestrator";
import { handleMeetingReply, handleMeetingRun } from "./board";
import { dispatchDueSchedules } from "./automation/schedules";

const IDLE_POLL_MS = 1000;
/** Cada cuánto se renueva el candado de un trabajo en curso (< LOCK_TIMEOUT_MINUTES). */
const HEARTBEAT_MS = 60_000;
/** Cada cuánto se comprueban tareas programadas (Cron). */
const SCHEDULE_POLL_MS = 30_000;

const handlers: Record<JobType, (payload: Record<string, unknown>) => Promise<void>> = {
  "task.plan": (p) => handlePlan(String(p.taskId)),
  "task.step": (p) => handleStep(String(p.stepId)),
  "task.finalize": (p) => handleFinalize(String(p.taskId)),
  "meeting.run": (p) => handleMeetingRun(String(p.meetingId)),
  "meeting.reply": (p) => handleMeetingReply(String(p.meetingId)),
};

const g = globalThis as unknown as { __myoficinaWorker?: { stop: () => void } };

function workerConcurrency(): number {
  const env = serverEnv();
  // PGlite es en proceso y monoconexión: siempre 1 para no pisarse.
  if (env.DATABASE_URL.startsWith("pglite://")) return 1;
  return env.MYOFICINA_WORKER_CONCURRENCY ?? 3;
}

/**
 * Worker de cola en BD. En PGlite corre 1 bucle (monoconexión); en PostgreSQL corre varios en paralelo
 * (`MYOFICINA_WORKER_CONCURRENCY`, por defecto 3) y renueva el candado (heartbeat) en turnos largos.
 * Idempotente: llamarlo dos veces no arranca dos instancias.
 */
export function startWorker() {
  if (g.__myoficinaWorker) return g.__myoficinaWorker;
  let stopped = false;
  const concurrency = workerConcurrency();

  const runSlot = async () => {
    while (!stopped) {
      let next = null;
      try {
        next = await claimNext();
      } catch (err) {
        console.error("[worker] no se pudo leer la cola", err);
      }
      if (!next) {
        await new Promise((r) => setTimeout(r, IDLE_POLL_MS));
        continue;
      }
      const heartbeat = setInterval(() => {
        void touchJob(next.id).catch((err) => console.error("[worker] fallo en heartbeat", { id: next.id, err }));
      }, HEARTBEAT_MS);
      heartbeat.unref?.();
      try {
        await handlers[next.type](next.payload);
        await completeJob(next.id);
      } catch (err) {
        console.error("[worker] trabajo fallido", { id: next.id, type: next.type, err });
        await failJob(next.id, err instanceof Error ? err.message : String(err)).catch(() => {});
      } finally {
        clearInterval(heartbeat);
      }
    }
  };

  for (let i = 0; i < concurrency; i++) void runSlot();
  const scheduleTick = setInterval(() => {
    if (stopped) return;
    void dispatchDueSchedules().catch((err) => console.error("[worker] error al comprobar programaciones", err));
  }, SCHEDULE_POLL_MS);
  scheduleTick.unref?.();
  console.log(`[worker] en marcha (concurrencia: ${concurrency})`);
  g.__myoficinaWorker = {
    stop: () => {
      stopped = true;
      clearInterval(scheduleTick);
      g.__myoficinaWorker = undefined;
    },
  };
  return g.__myoficinaWorker;
}
