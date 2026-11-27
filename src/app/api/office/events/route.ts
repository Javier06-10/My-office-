import { orgEventsAfter } from "@/lib/office/snapshot";
import { getOrgContext } from "@/lib/org-context";

/**
 * Eventos de TODA la oficina (organización activa) en vivo, para la oficina visual. Mismo formato que
 * /api/tasks/<id>/events (docs/eventos.md). Sondea la BD cada segundo; se cierra a los 5 minutos y el
 * navegador reconecta solo con Last-Event-ID.
 */
const POLL_MS = 1000;
const MAX_MS = 5 * 60_000;

export async function GET(req: Request) {
  const org = await getOrgContext(req.headers);
  if (!org) return new Response("unauthorized", { status: 401 });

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
          const events = await orgEventsAfter(org.organizationId, after);
          for (const e of events) {
            after = e.id;
            send(`id: ${e.id}\ndata: ${JSON.stringify(e)}\n\n`);
          }
          if (events.length === 0) {
            send(": ping\n\n");
            await new Promise((r) => setTimeout(r, POLL_MS));
          }
        }
      } catch (err) {
        console.error("[eventos-oficina] error en el stream", err);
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
