/** Poderes de la Presidencia con BD real (PGlite en memoria): ver todo, dar conectores, encargar tareas. */
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = "pglite://memory://";
process.env.BETTER_AUTH_SECRET = "x".repeat(40);
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64url");

const ORG = "org-pres";
let pt: typeof import("./president-tools");
let connectors: typeof import("@/lib/connectors");
let teams: typeof import("@/lib/office/teams");
let web = "";
let foreignTeam = "";
let conn = "";

type Exec = (input: unknown, opts: unknown) => Promise<unknown>;
const run = (tools: Record<string, unknown>, name: string, input: unknown) =>
  (tools[name] as { execute: Exec }).execute(input, { toolCallId: "x", messages: [] }) as Promise<Record<string, unknown>>;

beforeAll(async () => {
  const { db } = await import("@/db");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  const s = await import("@/db/schema");
  pt = await import("./president-tools");
  connectors = await import("@/lib/connectors");
  teams = await import("@/lib/office/teams");
  await db.insert(s.user).values({ id: "u1", name: "Ana", email: "ana@pres.test", emailVerified: true });
  for (const id of [ORG, "otra"]) {
    await db.insert(s.organization).values({ id, name: id, slug: id, createdAt: new Date() });
    await db.insert(s.office).values({ id: `of-${id}`, organizationId: id, name: "P", slug: "p" });
  }
  const dep = await teams.createDepartment(ORG, "Producto");
  web = await teams.createTeam(ORG, { departmentId: dep, roomName: "", category: "programming", name: "Web", description: "" });
  const depB = await teams.createDepartment("otra", "X");
  foreignTeam = await teams.createTeam("otra", { departmentId: depB, roomName: "", category: "other", name: "Ajeno", description: "" });
  conn = await connectors.createConnector(ORG, "u1", {
    name: "Linear",
    url: "https://mcp.linear.app/mcp",
    headers: {},
    authType: "headers",
    catalogId: "linear",
    approvalMode: "read_only_auto",
    teamIds: [],
  });
}, 60_000);

describe("Presidencia", { timeout: 30_000 }, () => {
  it("consultar no pide permiso; cambiar, sí", () => {
    expect(pt.presidentToolNeedsApproval(pt.PRESIDENT_TOOLS.overview)).toBe(false);
    expect(pt.presidentToolNeedsApproval(pt.PRESIDENT_TOOLS.repos)).toBe(false);
    expect(pt.presidentToolNeedsApproval(pt.PRESIDENT_TOOLS.assignConnector)).toBe(true);
    expect(pt.presidentToolNeedsApproval(pt.PRESIDENT_TOOLS.setRepo)).toBe(true);
    expect(pt.presidentToolNeedsApproval(pt.PRESIDENT_TOOLS.createTask)).toBe(true);
  });

  it("ve toda la organización y da/quita un conector a un equipo", async () => {
    const tools = pt.presidentTools(ORG, "u1");
    const overview = await run(tools, pt.PRESIDENT_TOOLS.overview, {});
    expect((overview.teams as { name: string }[]).map((t) => t.name)).toEqual(["Web"]);
    expect((overview.connectors as { name: string }[]).map((c) => c.name)).toEqual(["Linear"]);

    expect(await run(tools, pt.PRESIDENT_TOOLS.assignConnector, { connectorId: conn, teamId: web })).toMatchObject({ ok: true, action: "assigned" });
    expect((await connectors.listConnectors(ORG))[0].teamIds).toEqual([web]);
    // Repetirlo no duplica; un equipo de otra organización no vale.
    await run(tools, pt.PRESIDENT_TOOLS.assignConnector, { connectorId: conn, teamId: web });
    expect((await connectors.listConnectors(ORG))[0].teamIds).toEqual([web]);
    expect(await run(tools, pt.PRESIDENT_TOOLS.assignConnector, { connectorId: conn, teamId: foreignTeam })).toHaveProperty("error");
    expect(await run(tools, pt.PRESIDENT_TOOLS.assignConnector, { connectorId: conn, teamId: web, remove: true })).toMatchObject({ action: "removed" });
    expect((await connectors.listConnectors(ORG))[0].teamIds).toEqual([]);
  });

  it("sin GitHub App explica qué falta; quitar el repo funciona", async () => {
    const tools = pt.presidentTools(ORG, "u1");
    expect(await run(tools, pt.PRESIDENT_TOOLS.repos, {})).toHaveProperty("error");
    expect(await run(tools, pt.PRESIDENT_TOOLS.setRepo, { teamId: web, repoFullName: "acme/app" })).toHaveProperty("error");
    expect(await run(tools, pt.PRESIDENT_TOOLS.setRepo, { teamId: web, repoFullName: "" })).toMatchObject({ ok: true, repository: null });
  });

  it("encarga una tarea a un equipo de la organización (y no a uno ajeno)", async () => {
    const tools = pt.presidentTools(ORG, "u1");
    const r = await run(tools, pt.PRESIDENT_TOOLS.createTask, { teamId: web, title: "Landing", brief: "Hacer la landing" });
    expect(r).toMatchObject({ ok: true, team: "Web", title: "Landing" });
    expect((await teams.listTasks(ORG, web)).map((t) => t.title)).toEqual(["Landing"]);
    expect(await run(tools, pt.PRESIDENT_TOOLS.createTask, { teamId: foreignTeam, title: "X", brief: "Y" })).toHaveProperty("error");
  });
});
