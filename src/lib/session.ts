import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, type Session } from "./auth";
import { getOrgContext, type OrgContext } from "./org-context";
import type { Locale } from "@/i18n/config";

/** Sesión de la petición actual, o null. Lee cabeceras: llamarla dentro de un <Suspense>. */
export async function getSession(): Promise<Session | null> {
  return auth.api.getSession({ headers: await headers() });
}

/** Igual que getSession pero manda al login si no hay sesión. */
export async function requireSession(lang: Locale): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(`/${lang}/login`);
  return session;
}

/** Contexto de organización verificado; sin sesión → login, sin organización → onboarding. */
export async function requireOrg(lang: Locale): Promise<OrgContext> {
  const ctx = await getOrgContext(await headers());
  if (ctx) return ctx;
  const session = await getSession();
  redirect(session ? `/${lang}/onboarding` : `/${lang}/login`);
}
