/** Integración de tareas programadas (Cron) en PGlite: crear, disparar una sola vez al vencer y aislamiento por org. */
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = "pglite://memory://";
process.env.BETTER_AUTH_SECRET = "x".repeat(40);
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64url");
process.env.MYOFICINA_DEMO_PROVIDER = "true";

let schedules: typeof import("./schedules");
let teams: typeof import("@/lib/office/teams");
let db: typeof import("@/db")["db"];
let schema: typeof import("@/db/schema");
const ORG = "org-cron";

beforeAll(async () => {
  db = (await import("@/db")).db;
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  schema = await import("@/db/schema");
  schedules = await import("./schedules");
  teams = await import("@/lib/office/teams");

  await db.insert(schema.user).values({ id: "u1", name: "Ana", email: "ana@cron.test", emailVerified: true });
  await db.insert(schema.organization).values({ id: ORG, name: "Org Cron", slug: "org-cron", createdAt: new Date() });
  await db.insert(schema.office).values({ id: "of-c", organizationId: ORG, name: "Principal", slug: "principal" });
}, 60_000);

describe("tareas programadas", { timeout: 20_000 }, () => {
  it("crea, dispara al vencer una sola vez y avanza nextRunAt", async () => {
    const { eq } = await import("drizzle-orm");
    const dep = await teams.createDepartment(ORG, "Marketing");
    const teamId = await teams.createTeam(ORG, { departmentId: dep, roomName: "", category: "marketing", name: "Mkt", description: "" });

    expect(await schedules.createSchedule(ORG, "u1", { teamId, title: "X", brief: "Y", cron: "mal" })).toEqual({
      ok: false,
      error: "invalid_cron",
    });
    expect(await schedules.createSchedule("otra-org", "u1", { teamId, title: "X", brief: "Y", cron: "0 9 * * *" })).toEqual({
      ok: false,
      error: "invalid_team",
    });

    const created = await schedules.createSchedule(ORG, "u1", {
      teamId,
      title: "Resumen semanal",
      brief: "Genera el resumen de la semana",
      cron: "0 9 * * 1",
    });
    expect(created.ok).toBe(true);
    const id = created.ok ? created.id : "";

    // Aún no venció → 0 disparos
    expect(await schedules.dispatchDueSchedules(new Date())).toBe(0);

    // Forzamos que esté vencida hace 1 minuto
    const past = new Date(Date.now() - 60_000);
    await db.update(schema.taskSchedule).set({ nextRunAt: past }).where(eq(schema.taskSchedule.id, id));

    const now = new Date();
    expect(await schedules.dispatchDueSchedules(now)).toBe(1);
    // Una segunda comprobación inmediata no vuelve a dispararla
    expect(await schedules.dispatchDueSchedules(now)).toBe(0);

    const [row] = await schedules.listSchedules(ORG);
    expect(row.lastTaskId).toBeTruthy();
    expect(row.nextRunAt.getTime()).toBeGreaterThan(now.getTime());
    expect(await schedules.listSchedules("otra-org")).toEqual([]);
  });
});
