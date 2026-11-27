import "server-only";
import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import postgres from "postgres";
import { PGlite } from "@electric-sql/pglite";
import { mkdirSync } from "node:fs";
import * as schema from "./schema";
import { serverEnv } from "@/env";

/**
 * Conexión a la base de datos.
 *
 * - `postgres://...`  → PostgreSQL real (producción, Docker, Neon, Supabase…).
 * - `pglite://<ruta>` → PGlite: Postgres embebido en un archivo local. Solo para desarrollo:
 *   permite `npm run dev` sin instalar ni levantar Postgres.
 */
function createDb() {
  const url = serverEnv().DATABASE_URL;
  if (url.startsWith("pglite://")) {
    const dataDir = url.slice("pglite://".length);
    // `pglite://memory://` = BD en memoria (tests).
    if (!dataDir.startsWith("memory://")) mkdirSync(dataDir, { recursive: true });
    return drizzlePglite({ client: new PGlite(dataDir), schema, casing: "snake_case" });
  }
  return drizzlePg({ client: postgres(url, { prepare: false }), schema, casing: "snake_case" });
}

export type Db = ReturnType<typeof createDb>;

const globalForDb = globalThis as unknown as { __myoficinaDb?: Db };

/** Una sola instancia por proceso (evita abrir conexiones nuevas en cada recarga de dev). */
function getDb(): Db {
  return (globalForDb.__myoficinaDb ??= createDb());
}

/**
 * Perezosa: la conexión se abre en la primera consulta, no al importar el módulo.
 * Así `next build` (varios workers importando a la vez) no abre la BD; con PGlite eso abortaba,
 * porque un mismo directorio de datos no admite varios procesos.
 */
export const db = new Proxy({} as Db, {
  get(_target, prop) {
    const real = getDb();
    const value = Reflect.get(real, prop, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
});
