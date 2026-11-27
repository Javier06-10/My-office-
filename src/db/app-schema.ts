/** Tablas propias de MyOficina (dominio). Las de autenticación viven en `auth-schema.ts`. */
import { index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { organization } from "./auth-schema";

/** Una oficina (espacio de trabajo) dentro de una organización. Fase 0: se crea una por defecto. */
export const office = pgTable(
  "office",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("office_organization_id_idx").on(t.organizationId),
    uniqueIndex("office_org_slug_uq").on(t.organizationId, t.slug),
  ],
);
