/**
 * Arranque del servidor: pone en marcha el worker de tareas en el mismo proceso, salvo que se desactive con
 * `MYOFICINA_WORKER=off` (p. ej. si el worker corre aparte con `npm run worker`, o en un despliegue serverless).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.MYOFICINA_WORKER === "off") return;
  const { startWorker } = await import("./lib/worker");
  startWorker();
}
