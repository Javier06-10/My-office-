import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { agent, office } from "@/db/schema";
import { defaultOfficeId } from "@/lib/agents";

/** Agente presidente de la organización, o null si no se ha nombrado. */
export async function getPresident(organizationId: string): Promise<typeof agent.$inferSelect | null> {
  const officeId = await defaultOfficeId(organizationId);
  if (!officeId) return null;
  const [o] = await db.select({ presidentAgentId: office.presidentAgentId }).from(office).where(eq(office.id, officeId)).limit(1);
  if (!o?.presidentAgentId) return null;
  const [a] = await db
    .select()
    .from(agent)
    .where(and(eq(agent.organizationId, organizationId), eq(agent.id, o.presidentAgentId)))
    .limit(1);
  return a ?? null;
}
