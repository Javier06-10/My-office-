/**
 * Worker de tareas como proceso aparte (para despliegues con varias réplicas de la app o serverless).
 * En ese caso, arranca la app con MYOFICINA_WORKER=off y este proceso con:  npm run worker
 * No usar con PGlite mientras corre `npm run dev`: PGlite solo admite un proceso.
 */
import "dotenv/config";
const { startWorker } = await import("../src/lib/worker");
startWorker();
