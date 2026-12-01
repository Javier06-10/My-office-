import "server-only";
import { claimNext, completeJob, failJob, type JobType } from "./queue";
import { handleFinalize, handlePlan, handleStep } from "./office/orchestrator";
import { handleMeetingReply, handleMeetingRun } from "./board";

const IDLE_POLL_MS = 1000;

const handlers: Record<JobType, (payload: Record<string, unknown>) => Promise<void>> = {
  "task.plan": (p) => handlePlan(String(p.taskId)),
  "task.step": (p) => handleStep(String(p.stepId)),
  "task.finalize": (p) => handleFinalize(String(p.taskId)),
  "meeting.run": (p) => handleMeetingRun(String(p.meetingId)),
  "meeting.reply": (p) => handleMeetingReply(String(p.meetingId)),
};

const g = globalThis as unknown as { __myoficinaWorker?: { stop: () => void } };

/**
 * Worker en el mismo proceso que la app (desarrollo y auto-alojado con un solo contenedor). Procesa un trabajo
 * a la vez: PGlite solo admite un proceso, y así los pasos de un equipo nunca se pisan. Idempotente: llamarlo
 * dos veces no arranca dos bucles.
 */
export function startWorker() {
  if (g.__myoficinaWorker) return g.__myoficinaWorker;
  let stopped = false;

  const loop = async () => {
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
      try {
        await handlers[next.type](next.payload);
        await completeJob(next.id);
      } catch (err) {
        console.error("[worker] trabajo fallido", { id: next.id, type: next.type, err });
        await failJob(next.id, err instanceof Error ? err.message : String(err)).catch(() => {});
      }
    }
  };
  void loop();
  console.log("[worker] en marcha");
  g.__myoficinaWorker = {
    stop: () => {
      stopped = true;
      g.__myoficinaWorker = undefined;
    },
  };
  return g.__myoficinaWorker;
}
