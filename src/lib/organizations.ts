import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { office } from "@/db/schema";
import { auth } from "./auth";
import { uniqueSlug } from "./slug";

/**
 * Crea la organización (el usuario queda como dueño y como organización activa)
 * y su primera oficina por defecto.
 */
export async function createOrganizationWithOffice(name: string, requestHeaders: Headers) {
  const org = await auth.api.createOrganization({
    body: { name, slug: uniqueSlug(name) },
    headers: requestHeaders,
  });
  if (!org) throw new Error("createOrganization no devolvió la organización");

  await auth.api.setActiveOrganization({ body: { organizationId: org.id }, headers: requestHeaders });
  await db.insert(office).values({
    id: crypto.randomUUID(),
    organizationId: org.id,
    name,
    slug: "principal",
  });
  return org;
}

/** Oficinas de una organización. Quien llama debe haber comprobado que el usuario es miembro. */
export async function listOffices(organizationId: string) {
  return db.select().from(office).where(eq(office.organizationId, organizationId));
}
