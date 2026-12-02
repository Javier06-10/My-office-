import "server-only";
import { betterAuth } from "better-auth";
import { asc, eq } from "drizzle-orm";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { organization } from "better-auth/plugins";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { serverEnv } from "@/env";
import { readStoredGitHubApp } from "@/lib/github/app-store";

export const auth = betterAuth({
  secret: serverEnv().BETTER_AUTH_SECRET,
  baseURL: serverEnv().BETTER_AUTH_URL,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: { enabled: true, minPasswordLength: 10 },
  // "Continuar con GitHub": usa el OAuth de la propia GitHub App (mismo client id/secret).
  socialProviders: githubSocial(),
  account: {
    // Los tokens de GitHub del usuario se guardan cifrados (sirven para listar sus repos).
    encryptOAuthTokens: true,
    accountLinking: {
      enabled: true,
      // Vincular GitHub desde una sesión ya iniciada aunque el correo de GitHub sea otro.
      allowDifferentEmails: true,
    },
  },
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

/** "Continuar con GitHub": con la App del entorno o la creada con un clic (requiere reiniciar al crearla). */
function githubSocial() {
  const e = serverEnv();
  if (e.GITHUB_APP_CLIENT_ID && e.GITHUB_APP_CLIENT_SECRET) {
    return { github: { clientId: e.GITHUB_APP_CLIENT_ID, clientSecret: e.GITHUB_APP_CLIENT_SECRET } };
  }
  const stored = readStoredGitHubApp();
  return stored ? { github: { clientId: stored.clientId, clientSecret: stored.clientSecret } } : {};
}
