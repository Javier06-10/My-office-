/** Integración del libro de consumo (`usage_ledger`) en PGlite: registro, agregación y aislamiento por org. */
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = "pglite://memory://";
process.env.BETTER_AUTH_SECRET = "x".repeat(40);
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64url");

let usage: typeof import("./index");
const ORG_A = "org-usage-a";
const ORG_B = "org-usage-b";

beforeAll(async () => {
  const { db } = await import("@/db");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  const schema = await import("@/db/schema");
  usage = await import("./index");

  for (const orgId of [ORG_A, ORG_B]) {
    await db.insert(schema.organization).values({ id: orgId, name: orgId, slug: orgId, createdAt: new Date() });
    await db.insert(schema.office).values({ id: `of-${orgId}`, organizationId: orgId, name: "Oficina", slug: "oficina" });
  }
  await db.insert(schema.agent).values({
    id: "ag-1",
    organizationId: ORG_A,
    officeId: `of-${ORG_A}`,
    name: "Arquitecta",
    provider: "anthropic",
    model: "claude-sonnet-5-5",
  });
}, 60_000);

describe("usage ledger", { timeout: 20_000 }, () => {
  it("registra llamadas, calcula totales y aísla organizaciones", async () => {
    await usage.recordUsage({
      organizationId: ORG_A,
      source: "chat",
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      agentId: "ag-1",
      usage: { inputTokens: 100_000, outputTokens: 10_000, totalTokens: 110_000 },
    });
    await usage.recordUsage({
      organizationId: ORG_A,
      source: "task_step",
      provider: "openai",
      model: "gpt-5.4-mini",
      agentId: "ag-1",
      usage: { inputTokens: 50_000, outputTokens: 5_000, totalTokens: 55_000 },
    });
    await usage.recordUsage({
      organizationId: ORG_B,
      source: "meeting",
      provider: "anthropic",
      model: "claude-opus-5-5",
      usage: { inputTokens: 200_000, outputTokens: 20_000, totalTokens: 220_000 },
    });

    const summaryA = await usage.usageSummary(ORG_A, 30);
    expect(summaryA.totals.calls).toBe(2);
    expect(summaryA.totals.totalTokens).toBe(165_000);
    // Sonnet 5.5: 100k*2 + 10k*10 = 300_000 micros; gpt-5.4-mini: 50k*0.75 + 5k*4.5 = 60_000 micros → 360_000
    expect(summaryA.totals.estimatedCostMicros).toBe(360_000);
    expect(summaryA.recent).toHaveLength(2);
    expect(summaryA.byAgent[0]).toMatchObject({ id: "ag-1", name: "Arquitecta", calls: 2 });
    expect(summaryA.bySource.chat.calls).toBe(1);
    expect(summaryA.bySource.task_step.calls).toBe(1);

    const summaryB = await usage.usageSummary(ORG_B, 30);
    expect(summaryB.totals.calls).toBe(1);
    expect(summaryB.byAgent).toEqual([]);
  });
});
