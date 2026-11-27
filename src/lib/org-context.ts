import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { member } from "@/db/schema";
import { auth, type Session } from "./auth";

export type OrgContext = {
  session: Session;
  userId: string;
  organizationId: string;
  role: string;
};

/**
 * Usuario + organización activa, comprobando en la BD que sigue siendo miembro (y con qué rol).
 * Toda lectura o escritura de datos de una organización debe pasar por aquí y filtrar por
 * `organizationId`. Devuelve null si no hay sesión, organización activa o membresía.
 */
export async function getOrgContext(requestHeaders: Headers): Promise<OrgContext | null> {
  const session = await auth.api.getSession({ headers: requestHeaders });
  const organizationId = session?.session.activeOrganizationId;
  if (!session || !organizationId) return null;

  const [membership] = await db
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, organizationId), eq(member.userId, session.user.id)))
    .limit(1);
  if (!membership) return null;

  return { session, userId: session.user.id, organizationId, role: membership.role };
}

/** Dueño o admin: pueden gestionar claves de proveedor y agentes. */
export function canManage(ctx: OrgContext): boolean {
  return ctx.role.split(",").some((r) => r.trim() === "owner" || r.trim() === "admin");
}
