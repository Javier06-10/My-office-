import { isTerminal, type TaskStatus } from "@/lib/office/events";
import { eventsAfter, getTask } from "@/lib/office/teams";
import { getOrgContext } from "@/lib/org-context";

/**
 * Eventos de una tarea en vivo (Server-Sent Events). Contrato: docs/eventos.md.
 * Sondea la BD cada segundo (vale para PostgreSQL y PGlite). Se cierra al terminar la tarea o a los 5 minutos;
 * el navegador reconecta solo y, con `Last-Event-ID`, continúa donde lo dejó.
 */
const POLL_MS = 1000;
const MAX_MS = 5 * 60_000;

export async function GET(req: Request, ctx: RouteContext<"/api/tasks/[taskId]/events">) {
  const org = await getOrgContext(req.headers);
  if (!org) return new Response("unauthorized", { status: 401 });
  const { taskId } = await ctx.params;
  const task = await getTask(org.organizationId, taskId);
  if (!task) return new Response("not_found", { status: 404 });

  const url = new URL(req.url);
  let after = Number(req.headers.get("last-event-id") ?? url.searchParams.get("after") ?? 0);
  if (!Number.isFinite(after) || after < 0) after = 0;

  const encoder = new TextEncoder();
  const started = Date.now();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (s: string) => controller.enqueue(encoder.encode(s));
      send("retry: 2000\n\n");
      try {
        while (!req.signal.aborted && Date.now() - started < MAX_MS) {
          const rows = await eventsAfter(org.organizationId, taskId, after);
          for (const e of rows) {
            after = e.id;
            const event = {
              id: e.id,
              taskId: e.taskId,
              agentId: e.agentId,
              type: e.type,
              payload: e.payload,
              createdAt: e.createdAt.toISOString(),
            };
            send(`id: ${e.id}\ndata: ${JSON.stringify(event)}\n\n`);
          }
          if (rows.length === 0) {
            const fresh = await getTask(org.organizationId, taskId);
            if (!fresh || isTerminal(fresh.status as TaskStatus)) break;
            send(": ping\n\n");
            await new Promise((r) => setTimeout(r, POLL_MS));
          }
        }
      } catch (err) {
        console.error("[eventos] error en el stream", { taskId, err });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
