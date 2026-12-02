import "server-only";
import { count } from "drizzle-orm";
import { db } from "@/db";
import { organization } from "@/db/schema";
import { serverEnv } from "@/env";
import { githubConfig } from "./index";

/**
 * ¿Se puede crear la GitHub App con un clic? Solo si aún no hay ninguna y la instancia tiene una sola
 * organización: la App es una por despliegue y la comparten todas, así que en una instancia con varias
 * organizaciones la decide el operador (variables de entorno o MYOFICINA_ALLOW_GITHUB_MANIFEST=true).
 */
export async function canCreateGitHubApp(): Promise<boolean> {
  if (githubConfig()) return false;
  if (serverEnv().MYOFICINA_ALLOW_GITHUB_MANIFEST === "true") return true;
  const [row] = await db.select({ n: count() }).from(organization);
  return (row?.n ?? 0) <= 1;
}
