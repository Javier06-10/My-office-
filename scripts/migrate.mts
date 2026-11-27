/**
 * Aplica las migraciones de `./drizzle` a la base de datos de DATABASE_URL.
 * Uso: `npm run db:migrate`. Funciona con PostgreSQL (postgres://) y con PGlite (pglite://).
 */
import "dotenv/config";
import { mkdirSync } from "node:fs";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Falta DATABASE_URL (ver .env.example)");
  process.exit(1);
}

const migrationsFolder = "./drizzle";

if (url.startsWith("pglite://")) {
  const dataDir = url.slice("pglite://".length);
  mkdirSync(dataDir, { recursive: true });
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const client = new PGlite(dataDir);
  await migrate(drizzle({ client }), { migrationsFolder });
  await client.close();
} else {
  const postgres = (await import("postgres")).default;
  const { drizzle } = await import("drizzle-orm/postgres-js");
  const { migrate } = await import("drizzle-orm/postgres-js/migrator");
  const client = postgres(url, { max: 1 });
  await migrate(drizzle({ client }), { migrationsFolder });
  await client.end();
}

console.log("Migraciones aplicadas.");
