/** Tablas propias de MyOficina (dominio). Las de autenticación viven en `auth-schema.ts`. */
import {
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth-schema";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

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
    ...timestamps,
  },
  (t) => [
    index("office_organization_id_idx").on(t.organizationId),
    uniqueIndex("office_org_slug_uq").on(t.organizationId, t.slug),
  ],
);

/**
 * Clave de API de un proveedor de modelos, propia de la organización (modo "trae tu clave").
 * `encryptedKey` va cifrada con AES-256-GCM (ver `src/lib/crypto.ts`); nunca sale al navegador.
 */
export const providerCredential = pgTable(
  "provider_credential",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    encryptedKey: text("encrypted_key").notNull(),
    /** Últimos 4 caracteres, para reconocer la clave en pantalla sin descifrarla. */
    keyHint: text("key_hint").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [uniqueIndex("provider_credential_org_provider_uq").on(t.organizationId, t.provider)],
);

/** Un agente: rol + proveedor + modelo + instrucciones. Fase 1: agentes sueltos dentro de una oficina. */
export const agent = pgTable(
  "agent",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    officeId: text("office_id")
      .notNull()
      .references(() => office.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    systemPrompt: text("system_prompt").notNull().default(""),
    temperature: real("temperature"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    index("agent_organization_id_idx").on(t.organizationId),
    index("agent_office_id_idx").on(t.officeId),
    index("agent_created_by_idx").on(t.createdBy),
  ],
);

/** Conversación de un usuario con un agente. Por ahora es privada de quien la crea. */
export const conversation = pgTable(
  "conversation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => agent.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    ...timestamps,
  },
  (t) => [
    index("conversation_organization_id_idx").on(t.organizationId),
    index("conversation_agent_user_idx").on(t.agentId, t.userId, t.updatedAt),
    index("conversation_user_id_idx").on(t.userId),
  ],
);

/** Mensaje en formato UIMessage del AI SDK (`parts` tal cual), para restaurar la conversación fiel. */
export const message = pgTable(
  "message",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    role: text("role").notNull(),
    parts: jsonb("parts").notNull(),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("message_conversation_position_uq").on(t.conversationId, t.position)],
);
