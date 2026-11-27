import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth, type Session } from "./auth";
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
