/** Tope mensual de gasto con BD real (PGlite en memoria) y modelos falsos: contar, frenar y avisar. */
import { randomBytes } from "node:crypto";
import type { LanguageModelV4, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { dynamicTool, generateText, isStepCount, streamText } from "ai";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { BudgetExceededError, evaluateBudget, isBudgetExceeded, monthStart, nextMonthStart } from "./budget-rules";

process.env.DATABASE_URL = "pglite://memory://";
process.env.BETTER_AUTH_SECRET = "x".repeat(40);
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64url");
process.env.MYOFICINA_DEMO_PROVIDER = "true";

const ORG = "org-tope";
const OTHER = "org-libre";
let db: typeof import("@/db")["db"];
let schema: typeof import("@/db/schema");
let budget: typeof import("./budget");
let meter: typeof import("./meter");
let teamId = "";

const limits = (limitMicros: number | null, tokenLimit: number | null = null, alertPercent = 80) => ({ limitMicros, tokenLimit, alertPercent });
const ledger = (org = ORG) => db.select().from(schema.usageLedger).where(eq(schema.usageLedger.organizationId, org));

/** Gasto ya hecho, en dólares (Sonnet 5.5: 10 $ por millón de tokens de salida). */
async function spend(usd: number, opts: { org?: string; provider?: string; at?: Date } = {}) {
  await db.insert(schema.usageLedger).values({
    id: crypto.randomUUID(),
    organizationId: opts.org ?? ORG,
    source: "chat",
    provider: opts.provider ?? "anthropic",
    model: "claude-sonnet-5-5",
    totalTokens: usd * 100_000,
    estimatedCostMicros: opts.provider === "demo" ? 0 : usd * 1_000_000,
    ...(opts.at ? { createdAt: opts.at } : {}),
  });
}

const usage = (input: number, output: number) => ({
  inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: output, text: output, reasoning: 0 },
});

/** Modelo falso: `calls` cuenta cuántas veces se le llama de verdad. */
function fakeModel(o: { toolCalls?: boolean; chunks?: LanguageModelV4StreamPart[]; failAfter?: number } = {}) {
  const state = { calls: 0 };
  const model = {
    specificationVersion: "v4",
    provider: "falso",
    modelId: "falso",
    supportedUrls: {},
    doGenerate: async () => {
      state.calls++;
      return {
        content: o.toolCalls ? [{ type: "tool-call", toolCallId: `c${state.calls}`, toolName: "eco", input: "{}" }] : [{ type: "text", text: "hola" }],
        finishReason: { unified: o.toolCalls ? "tool-calls" : "stop", raw: undefined },
        usage: usage(0, 100_000),
        warnings: [],
      };
    },
    doStream: async () => {
      state.calls++;
      const chunks = o.chunks ?? [];
      let i = 0;
      return {
        stream: new ReadableStream<LanguageModelV4StreamPart>({
          pull(c) {
            if (o.failAfter === i) return c.error(new Error("conexión cortada"));
            if (i < chunks.length) c.enqueue(chunks[i++]);
            else c.close();
          },
        }),
      };
    },
  } as unknown as LanguageModelV4;
  return { model, state };
}

const metered = (model: LanguageModelV4, provider = "anthropic", modelId = "claude-sonnet-5-5") =>
  meter.withMeter(model, { organizationId: ORG, provider, model: modelId, context: { source: "chat" } });

beforeAll(async () => {
  ({ db } = await import("@/db"));
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  schema = await import("@/db/schema");
  budget = await import("./budget");
  meter = await import("./meter");
  const teams = await import("@/lib/office/teams");
  await db.insert(schema.user).values({ id: "u1", name: "Ana", email: "ana@tope.test", emailVerified: true });
  for (const id of [ORG, OTHER]) {
    await db.insert(schema.organization).values({ id, name: id, slug: id, createdAt: new Date() });
    await db.insert(schema.office).values({ id: `of-${id}`, organizationId: id, name: "P", slug: "p" });
  }
  const dep = await teams.createDepartment(ORG, "Producto");
  teamId = await teams.createTeam(ORG, { departmentId: dep, roomName: "", category: "other", name: "Equipo", description: "" });
}, 60_000);

beforeEach(async () => {
  await db.delete(schema.usageLedger);
  await db.delete(schema.organizationBudget);
});

describe("reglas del tope", () => {
  it("sin límites no hay tope; con dos manda el más cercano; 0 bloquea", () => {
    expect(evaluateBudget(limits(null), { micros: 9e9, tokens: 9e9 }).state).toBe("off");
    expect(evaluateBudget(limits(100), { micros: 79, tokens: 0 })).toEqual({ state: "ok", percent: 79 });
    expect(evaluateBudget(limits(100), { micros: 80, tokens: 0 }).state).toBe("warning");
    expect(evaluateBudget(limits(100), { micros: 100, tokens: 0 }).state).toBe("reached");
    expect(evaluateBudget(limits(100, 10), { micros: 1, tokens: 10 }).state).toBe("reached");
    expect(evaluateBudget(limits(0), { micros: 0, tokens: 0 }).state).toBe("reached");
    // 99,99 % no se redondea a 100 si todavía deja pasar.
    expect(evaluateBudget(limits(10_000), { micros: 9_999, tokens: 0 })).toEqual({ state: "warning", percent: 99 });
  });

  it("el mes es natural en UTC, también en diciembre", () => {
    const d = new Date("2026-12-31T23:59:59Z");
    expect(monthStart(d).toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(nextMonthStart(d).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("reconoce el error aunque venga envuelto", () => {
    expect(isBudgetExceeded(new Error("x", { cause: new BudgetExceededError() }))).toBe(true);
    expect(isBudgetExceeded(Object.assign(new Error("reintentos"), { lastError: new BudgetExceededError() }))).toBe(true);
    expect(isBudgetExceeded(new Error("otro"))).toBe(false);
  });
});

describe("gasto del mes", { timeout: 30_000 }, () => {
  it("cuenta solo esta organización, este mes y proveedores de pago", async () => {
    await budget.saveBudget(ORG, "u1", limits(10_000_000));
    await spend(4);
    await spend(50, { org: OTHER });
    await spend(50, { at: new Date(monthStart(new Date()).getTime() - 1000) });
    await spend(50, { provider: "demo" });
    const s = await budget.budgetStatus(ORG);
    expect(s).toMatchObject({ spentMicros: 4_000_000, spentTokens: 400_000, state: "ok", percent: 40, unpricedModels: [] });
    await expect(budget.assertWithinBudget(ORG)).resolves.toBeUndefined();
    await spend(6);
    await expect(budget.assertWithinBudget(ORG)).rejects.toThrow(BudgetExceededError);
    await expect(budget.assertWithinBudget(OTHER)).resolves.toBeUndefined();
    // Subir el tope desbloquea al momento.
    await budget.saveBudget(ORG, "u1", limits(20_000_000));
    await expect(budget.assertWithinBudget(ORG)).resolves.toBeUndefined();
  });

  it("avisa una vez por nivel y mes, y de nuevo si se cambia el tope", async () => {
    await budget.saveBudget(ORG, "u1", limits(10_000_000));
    await spend(7);
    expect(await budget.alertIfNeeded(ORG)).toBeNull();
    await spend(1);
    expect(await budget.alertIfNeeded(ORG)).toBe("warning");
    expect(await budget.alertIfNeeded(ORG)).toBeNull();
    await spend(2);
    expect(await budget.alertIfNeeded(ORG)).toBe("reached");
    expect(await budget.alertIfNeeded(ORG)).toBeNull();
    await budget.saveBudget(ORG, "u1", limits(12_000_000));
    expect(await budget.alertIfNeeded(ORG)).toBe("warning");
  });
});

describe("contador en el modelo", { timeout: 30_000 }, () => {
  it("frena a mitad de un turno con herramientas: no espera a que acabe", async () => {
    // Cada llamada cuesta 1 $ y el tope son 2,50 $: pasan tres (la tercera empieza con 2 $) y la cuarta no sale.
    await budget.saveBudget(ORG, "u1", limits(2_500_000));
    const { model, state } = fakeModel({ toolCalls: true });
    const eco = dynamicTool({ description: "eco", inputSchema: z.object({}), execute: async () => "ok" });
    await expect(generateText({ model: metered(model), prompt: "x", tools: { eco }, stopWhen: isStepCount(20), maxRetries: 2 })).rejects.toSatisfy(isBudgetExceeded);
    expect(state.calls).toBe(3);
    expect(await ledger()).toHaveLength(3);
  });

  it("con el tope alcanzado ni siquiera llama al proveedor; el demo sigue", async () => {
    await budget.saveBudget(ORG, "u1", limits(0));
    const paid = fakeModel();
    await expect(generateText({ model: metered(paid.model), prompt: "x" })).rejects.toSatisfy(isBudgetExceeded);
    expect(paid.state.calls).toBe(0);
    const demo = fakeModel();
    await generateText({ model: metered(demo.model, "demo", "eco"), prompt: "x" });
    expect(demo.state.calls).toBe(1);
  });

  it("no gasta el modelo de respaldo para esquivar el tope", async () => {
    const { withFallback } = await import("@/lib/providers/fallback");
    await budget.saveBudget(ORG, "u1", limits(0));
    const a = fakeModel();
    const b = fakeModel();
    let fellBack = 0;
    await expect(generateText({ model: withFallback(metered(a.model), metered(b.model, "openai", "gpt-5.4-mini"), () => fellBack++), prompt: "x" })).rejects.toSatisfy(isBudgetExceeded);
    expect([a.state.calls, b.state.calls, fellBack]).toEqual([0, 0, 0]);
  });

  const text = (delta: string): LanguageModelV4StreamPart => ({ type: "text-delta", id: "t", delta });
  const start: LanguageModelV4StreamPart[] = [{ type: "stream-start", warnings: [] }, { type: "text-start", id: "t" }];

  it("en streaming anota lo que informa el proveedor", async () => {
    const chunks: LanguageModelV4StreamPart[] = [
      ...start,
      text("hola"),
      { type: "text-end", id: "t" },
      { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: usage(1000, 500) },
    ];
    const r = streamText({ model: metered(fakeModel({ chunks }).model), prompt: "x" });
    expect(await r.text).toBe("hola");
    expect(await ledger()).toMatchObject([{ inputTokens: 1000, outputTokens: 500, estimatedCostMicros: 7000 }]);
  });

  it("un turno cancelado o cortado a medias también cuenta (estimado)", async () => {
    const chunks = [...start, text("a".repeat(400)), text("b".repeat(400))];
    const cut = streamText({ model: metered(fakeModel({ chunks, failAfter: 3 }).model), prompt: "x".repeat(4000), onError: () => {} });
    await expect(
      (async () => {
        for await (const _ of cut.stream) void _;
      })(),
    ).rejects.toThrow("conexión cortada");
    const [row] = await ledger();
    expect(row.outputTokens).toBe(100);
    expect(row.inputTokens).toBeGreaterThan(1000);

    await db.delete(schema.usageLedger);
    const res = await metered(fakeModel({ chunks }).model).doStream({ prompt: [{ role: "user", content: [{ type: "text", text: "x".repeat(400) }] }] });
    const reader = res.stream.getReader();
    for (let i = 0; i < 3; i++) await reader.read();
    await reader.cancel();
    expect((await ledger())[0]?.outputTokens).toBeGreaterThanOrEqual(100);
  });
});

describe("tareas y programaciones en el tope", { timeout: 30_000 }, () => {
  it("no se crean tareas; la programada se salta sin constar como ejecutada y vuelve a intentarlo a su hora", async () => {
    const { createTask } = await import("@/lib/office/orchestrator");
    const schedules = await import("@/lib/automation/schedules");
    const s = await schedules.createSchedule(ORG, "u1", { teamId, title: "Informe", brief: "Hazlo", cron: "0 9 * * *" });
    const id = s.ok ? s.id : "";
    const due = () => db.update(schema.taskSchedule).set({ nextRunAt: new Date(Date.now() - 1000) }).where(eq(schema.taskSchedule.id, id));
    const tasks = () => db.select().from(schema.task).where(eq(schema.task.organizationId, ORG));

    await budget.saveBudget(ORG, "u1", limits(0));
    await expect(createTask(ORG, teamId, "u1", "X", "Y")).rejects.toThrow(BudgetExceededError);
    await due();
    expect(await schedules.dispatchDueSchedules()).toBe(0);
    expect(await tasks()).toEqual([]);
    const [row] = await schedules.listSchedules(ORG);
    expect(row.enabled).toBe(true);
    expect(row.lastRunAt).toBeNull();
    expect(row.nextRunAt.getTime()).toBeGreaterThan(Date.now());

    await budget.saveBudget(ORG, "u1", limits(null));
    await due();
    expect(await schedules.dispatchDueSchedules()).toBe(1);
    expect(await tasks()).toHaveLength(1);
  });
});
