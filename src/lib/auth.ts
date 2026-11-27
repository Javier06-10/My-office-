import "server-only";
import { betterAuth } from "better-auth";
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
  // Proyecto open source: sin telemetría hacia terceros por defecto.
  telemetry: { enabled: false },
});

export type Session = typeof auth.$Infer.Session;
