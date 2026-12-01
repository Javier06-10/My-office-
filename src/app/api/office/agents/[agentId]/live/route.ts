import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { agent } from "@/db/schema";
import { agentWork } from "@/lib/office/agent-live";
import { getOrgContext } from "@/lib/org-context";

/**
 * Lo que está haciendo un agente AHORA: paso en curso (o el último de la última media hora), el texto que lleva
 * escrito y los archivos de la tarea con el que está tocando. Lo consulta el monitor de la sala mientras trabaja.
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
  const work = await agentWork(org.organizationId, a.id);
  return Response.json(work ?? { step: null }, { headers: { "cache-control": "no-store" } });
}
