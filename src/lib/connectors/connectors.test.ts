/** Conectores con BD real (PGlite en memoria): crear, asignar a equipos, aislamiento y prueba sin red (OAuth). */
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = "pglite://memory://";
process.env.BETTER_AUTH_SECRET = "x".repeat(40);
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64url");

let c: typeof import("./index");
let teams: typeof import("@/lib/office/teams");
const ORG = "org-conn";

beforeAll(async () => {
  const { db } = await import("@/db");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  const schema = await import("@/db/schema");
  c = await import("./index");
  teams = await import("@/lib/office/teams");
  await db.insert(schema.user).values({ id: "u1", name: "Ana", email: "ana@conn.test", emailVerified: true });
  for (const id of [ORG, "otra"]) {
    await db.insert(schema.organization).values({ id, name: id, slug: id, createdAt: new Date() });
    await db.insert(schema.office).values({ id: `of-${id}`, organizationId: id, name: "Principal", slug: "principal" });
  }
}, 60_000);

describe("conectores", { timeout: 30_000 }, () => {
  it("crear con equipos, nombres libres y aislamiento entre organizaciones", async () => {
    const dep = await teams.createDepartment(ORG, "Producto");
    const web = await teams.createTeam(ORG, { departmentId: dep, roomName: "", category: "programming", name: "Web", description: "" });
    const depB = await teams.createDepartment("otra", "X");
    const foreign = await teams.createTeam("otra", { departmentId: depB, roomName: "", category: "other", name: "Ajeno", description: "" });

    const base = { headers: { Authorization: "Bearer secreto" }, authType: "headers" as const, catalogId: "linear", approvalMode: "always" as const };
    const id = await c.createConnector(ORG, "u1", { ...base, name: "Linear", url: "https://mcp.linear.app/mcp", teamIds: [web, foreign] });
    expect(await c.freeConnectorName(ORG, "Linear")).toBe("Linear 2");
    expect(await c.connectorNameTaken(ORG, "linear")).toBe(true);

    const [row] = await c.listConnectors(ORG);
    // El equipo de otra organización se ignora; el secreto no sale en el listado.
    expect(row).toMatchObject({ id, status: "connected", teamIds: [web], headerNames: "Authorization" });
    expect(JSON.stringify(row)).not.toContain("secreto");
    expect(await c.listConnectors("otra")).toEqual([]);
    expect(await c.setConnectorTeams("otra", id, [foreign])).toBe(false);

    expect(await c.setConnectorTeams(ORG, id, [])).toBe(true);
    expect((await c.listConnectors(ORG))[0].teamIds).toEqual([]);
  });

  it("OAuth sin sesión queda pendiente y la prueba no sale a la red", async () => {
    const id = await c.createConnector(ORG, "u1", {
      name: "Notion",
      url: "https://mcp.notion.com/mcp",
      headers: {},
      authType: "oauth",
      catalogId: "notion",
      approvalMode: "always",
      teamIds: [],
    });
    expect((await c.listConnectors(ORG)).find((x) => x.id === id)?.status).toBe("needs_auth");
    expect(await c.testConnector(ORG, id)).toEqual({ ok: false, status: "needs_auth", error: "needs_auth" });
    expect(await c.testConnector("otra", id)).toBeNull();
  });

  it("la URL con clave se muestra sin la query", async () => {
    await c.createConnector(ORG, "u1", {
      name: "Tavily",
      url: "https://mcp.tavily.com/mcp/?tavilyApiKey=tvly-secreta",
      headers: {},
      authType: "headers",
      catalogId: "tavily",
      approvalMode: "always",
      teamIds: [],
    });
    const t = (await c.listConnectors(ORG)).find((x) => x.name === "Tavily")!;
    expect(t.url).toBe("https://mcp.tavily.com/mcp/");
  });
});
