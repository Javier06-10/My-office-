import "server-only";
import { betterAuth } from "better-auth";
import { asc, eq } from "drizzle-orm";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { serverEnv } from "@/env";

export const auth = betterAuth({
  secret: serverEnv().BETTER_AUTH_SECRET,
  baseURL: serverEnv().BETTER_AUTH_URL,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: { enabled: true, minPasswordLength: 10 },
  plugins: [
    organization({ allowUserToCreateOrganization: true }),
    // Debe ir el último: deja que las Server Actions fijen las cookies de sesión.
    nextCookies(),
  ],
  databaseHooks: {
    session: {
      create: {
        // La organización activa vive en la fila de sesión: sin esto, cada login nuevo arrancaba sin
        // organización y mandaba al onboarding a quien ya tenía una (y acababa creando otra).
        before: async (newSession) => {
          const [first] = await db
            .select({ organizationId: schema.member.organizationId })
            .from(schema.member)
            .where(eq(schema.member.userId, newSession.userId))
            .orderBy(asc(schema.member.createdAt))
            .limit(1);
          return { data: { ...newSession, activeOrganizationId: first?.organizationId ?? null } };
        },
      },
    },
  },
  // Proyecto open source: sin telemetría hacia terceros por defecto.
  telemetry: { enabled: false },
});

export type Session = typeof auth.$Infer.Session;
