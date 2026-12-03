/** Memoria y conocimiento de un agente con BD real (PGlite en memoria) + modelo de respaldo. */
import { randomBytes } from "node:crypto";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = "pglite://memory://";
process.env.BETTER_AUTH_SECRET = "x".repeat(40);
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64url");

let mem: typeof import("./agent-memory");
const ORG = "org-mem";

beforeAll(async () => {
  const { db } = await import("@/db");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  const s = await import("@/db/schema");
  mem = await import("./agent-memory");
  for (const id of [ORG, "otra"]) {
    await db.insert(s.organization).values({ id, name: id, slug: id, createdAt: new Date() });
    await db.insert(s.office).values({ id: `of-${id}`, organizationId: id, name: "P", slug: "p" });
  }
  await db.insert(s.agent).values({ id: "ag1", organizationId: ORG, officeId: `of-${ORG}`, name: "Ana", provider: "demo", model: "eco" });
}, 60_000);

describe("memoria del agente", { timeout: 30_000 }, () => {
  it("remember / forget como herramientas, aisladas por organización", async () => {
    const tools = mem.memoryTools(ORG, "ag1");
    const exec = (name: string, input: unknown) =>
      (tools as Record<string, { execute: (i: unknown, o: unknown) => Promise<unknown> }>)[name].execute(input, { toolCallId: "x", messages: [] });
    const saved = (await exec("remember", { content: "Prefiere informes cortos" })) as { saved: boolean; id: string };
    expect(saved.saved).toBe(true);
    expect((await mem.listMemories(ORG, "ag1")).map((m) => m.content)).toEqual(["Prefiere informes cortos"]);
    // Otra organización no la ve ni la borra.
    expect(await mem.listMemories("otra", "ag1")).toEqual([]);
    expect(await mem.deleteMemory("otra", "ag1", saved.id)).toBe(false);
    expect(await exec("forget", { id: saved.id })).toEqual({ deleted: true });
    expect(await mem.listMemories(ORG, "ag1")).toEqual([]);
  });

  it("conocimiento fijo con límites y bloque de instrucciones", async () => {
    expect(await mem.addKnowledge(ORG, "ag1", { title: "Guía", content: "Tono cercano." })).toMatchObject({ ok: true });
    expect(await mem.addKnowledge(ORG, "ag1", { title: "", content: "x" })).toEqual({ ok: false, error: "invalid" });
    expect(await mem.addKnowledge(ORG, "ag1", { title: "Grande", content: "x".repeat(mem.KNOWLEDGE_LIMITS.maxChars + 1) })).toEqual({ ok: false, error: "invalid" });
    const prompt = mem.memoryAndKnowledgePrompt([{ id: "m1", content: "Usa euros" }], await mem.listKnowledge(ORG, "ag1"));
    expect(prompt).toContain('<documento titulo="Guía">');
    expect(prompt).toContain("- [m1] Usa euros");
  });
});

describe("modelo de respaldo", () => {
  const fake = (id: string, fail: boolean): LanguageModelV4 =>
    ({
      specificationVersion: "v4",
      provider: id,
      modelId: id,
      supportedUrls: {},
      doGenerate: async () => {
        if (fail) throw new Error("529 overloaded");
        return { content: [{ type: "text", text: id }] } as never;
      },
      doStream: async () => {
        if (fail) throw new Error("529 overloaded");
        return { stream: new ReadableStream() } as never;
      },
    }) as LanguageModelV4;

  it("si el principal falla al llamarlo, responde el de respaldo; si el usuario cancela, no", async () => {
    const { withFallback } = await import("@/lib/providers/fallback");
    let fellBack = 0;
    const m = withFallback(fake("principal", true), fake("respaldo", false), () => fellBack++);
    const r = (await m.doGenerate({ prompt: [] } as never)) as unknown as { content: { text: string }[] };
    expect(r.content[0].text).toBe("respaldo");
    expect(fellBack).toBe(1);
    const ac = new AbortController();
    ac.abort();
    await expect(m.doGenerate({ prompt: [], abortSignal: ac.signal } as never)).rejects.toThrow("529");
    // Si el principal funciona, ni se toca el respaldo.
    const ok = withFallback(fake("principal", false), fake("respaldo", false));
    expect(((await ok.doGenerate({ prompt: [] } as never)) as unknown as { content: { text: string }[] }).content[0].text).toBe("principal");
  });
});
