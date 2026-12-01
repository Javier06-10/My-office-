/**
 * Integración de las juntas con BD real (PGlite en memoria) y cola real: presidente → convocar → apertura,
 * ronda de opiniones y síntesis → intervención del usuario → decisión con tareas. Modelo demo (sin red).
 */
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";

process.env.DATABASE_URL = "pglite://memory://";
process.env.BETTER_AUTH_SECRET = "x".repeat(40);
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64url");
process.env.MYOFICINA_DEMO_PROVIDER = "true";

type Mods = {
  db: typeof import("@/db")["db"];
  schema: typeof import("@/db/schema");
  board: typeof import("./index");
  queue: typeof import("@/lib/queue");
  teams: typeof import("@/lib/office/teams");
};
let m: Mods;
const ORG = "org-junta";

beforeAll(async () => {
  const { db } = await import("@/db");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  m = {
    db,
    schema: await import("@/db/schema"),
    board: await import("./index"),
    queue: await import("@/lib/queue"),
    teams: await import("@/lib/office/teams"),
  };
  const s = m.schema;
  await db.insert(s.user).values({ id: "u1", name: "Ana", email: "ana@junta.test", emailVerified: true });
  await db.insert(s.organization).values({ id: ORG, name: "Org", slug: "org-junta", createdAt: new Date() });
  await db.insert(s.office).values({ id: "of-j", organizationId: ORG, name: "Principal", slug: "principal" });
  for (const [id, name] of [
    ["j-web", "Web"],
    ["j-mkt", "Copy"],
  ]) {
    await db.insert(s.agent).values({ id, organizationId: ORG, officeId: "of-j", name, provider: "demo", model: "eco" });
  }
}, 60_000);

/** Procesa la cola hasta vaciarla (lo que haría el worker). */
async function drain() {
  for (let i = 0; i < 20; i++) {
    const job = await m.queue.claimNext();
    if (!job) return;
    if (job.type === "meeting.run") await m.board.handleMeetingRun(String(job.payload.meetingId));
    else if (job.type === "meeting.reply") await m.board.handleMeetingReply(String(job.payload.meetingId));
    await m.queue.completeJob(job.id);
  }
  throw new Error("la cola no se vació");
}

describe("juntas de decisión", { timeout: 30_000 }, () => {
  it("sin presidente no se puede convocar", async () => {
    expect(await m.board.startMeeting(ORG, "u1", { title: "X", brief: "Y", teamIds: [] })).toEqual({ ok: false, error: "no_president" });
  });

  it("convocar → ronda → síntesis → intervención → decisión con tareas", async () => {
    const presidentId = await m.board.createPresident(ORG, "u1", { name: "Presidenta", provider: "demo", model: "eco" });
    expect((await m.board.getPresident(ORG))?.id).toBe(presidentId);

    const dep = await m.teams.createDepartment(ORG, "Producto");
    const web = await m.teams.createTeam(ORG, { departmentId: dep, roomName: "", category: "programming", name: "Web", description: "" });
    const mkt = await m.teams.createTeam(ORG, { departmentId: dep, roomName: "", category: "marketing", name: "Mkt", description: "" });
    const empty = await m.teams.createTeam(ORG, { departmentId: dep, roomName: "", category: "other", name: "Vacío", description: "" });
    await m.teams.setTeamMembers(ORG, web, [{ agentId: "j-web", role: "Frontend" }], "j-web");
    await m.teams.setTeamMembers(ORG, mkt, [{ agentId: "j-mkt", role: "Copy" }], "j-mkt");

    const started = await m.board.startMeeting(ORG, "u1", { title: "¿Lanzamos app?", brief: "Decidir si hacemos app móvil", teamIds: [web, mkt, empty] });
    expect(started.ok).toBe(true);
    const id = started.ok ? started.id : "";
    await drain();

    let view = (await m.board.meetingView(ORG, id))!;
    expect(view.meeting.status).toBe("awaiting_decision");
    // El equipo sin miembros no asiste; habla la Presidencia, cada asistente una vez y la Presidencia cierra.
    expect(view.teams.map((t) => t.name)).toEqual(["Web", "Mkt"]);
    expect(view.messages.map((x) => `${x.role}:${x.phase}`)).toEqual(["president:opening", "agent:opinion", "agent:opinion", "president:synthesis"]);
    expect(view.messages.every((x) => x.status === "done" && x.content.length > 0)).toBe(true);

    // El usuario interviene tras la ronda: responde la Presidencia y la junta vuelve a esperar la decisión.
    expect(await m.board.addUserMessage(ORG, "u1", id, "¿Y el coste?")).toBe(true);
    await drain();
    view = (await m.board.meetingView(ORG, id))!;
    expect(view.messages.slice(-2).map((x) => `${x.role}:${x.phase}`)).toEqual(["user:user", "president:reply"]);
    expect(view.meeting.status).toBe("awaiting_decision");

    // Dirigiéndose a un asistente, responde él.
    await m.board.addUserMessage(ORG, "u1", id, "@Copy ¿qué mensaje usarías?");
    await drain();
    view = (await m.board.meetingView(ORG, id))!;
    expect(view.messages.at(-1)).toMatchObject({ role: "agent", agentId: "j-mkt", phase: "reply" });

    // Decisión: solo se crean tareas para equipos de la junta.
    const created = await m.board.decideMeeting(ORG, "u1", id, {
      decision: "Hacemos un prototipo",
      tasks: [
        { teamId: web, title: "Prototipo", brief: "Prototipo de la app" },
        { teamId: "otro-equipo", title: "X", brief: "Y" },
      ],
    });
    expect(created?.map((c) => c.title)).toEqual(["Prototipo"]);
    view = (await m.board.meetingView(ORG, id))!;
    expect(view.meeting).toMatchObject({ status: "closed", decision: "Hacemos un prototipo" });
    expect(view.meeting.createdTasks).toHaveLength(1);
    // Una junta cerrada ya no admite intervenciones ni otra decisión.
    expect(await m.board.addUserMessage(ORG, "u1", id, "hola")).toBe(false);
    expect(await m.board.decideMeeting(ORG, "u1", id, { decision: "otra", tasks: [] })).toBeNull();
  });

  it("instrucciones para todos los agentes salvo la Presidencia", async () => {
    const { eq } = await import("drizzle-orm");
    const { applySuggestedPrompts } = await import("@/lib/office/agent-prompts-server");
    const before = (await m.board.getPresident(ORG))!;
    // Primero solo los vacíos (los dos agentes de prueba no tienen instrucciones).
    expect(await applySuggestedPrompts(ORG, { onlyEmpty: true })).toBe(2);
    expect(await applySuggestedPrompts(ORG, { onlyEmpty: true })).toBe(0);
    const [web] = await m.db.select().from(m.schema.agent).where(eq(m.schema.agent.id, "j-web"));
    expect(web.systemPrompt).toContain("Eres Web, Frontend del equipo «Web» en Org");
    expect(web.systemPrompt).toContain("Estándares de desarrollo de software");
    // Todos: se reescriben, pero la Presidencia conserva las suyas.
    expect(await applySuggestedPrompts(ORG, { onlyEmpty: false })).toBe(2);
    expect((await m.board.getPresident(ORG))!.systemPrompt).toBe(before.systemPrompt);
  });

  it("preajuste para todos los agentes (Presidencia incluida)", async () => {
    const { eq } = await import("drizzle-orm");
    const { applyPresetToAll } = await import("@/lib/office/agent-prompts-server");
    expect(await applyPresetToAll(ORG, "precise")).toBe(3);
    const rows = await m.db.select().from(m.schema.agent).where(eq(m.schema.agent.organizationId, ORG));
    expect(rows.every((r) => (r.params as { effort?: string }).effort === "high")).toBe(true);
    // Los de demo sí llevan la temperatura del preajuste (solo Anthropic la omite).
    expect(rows.every((r) => r.temperature === 0.2)).toBe(true);
    await applyPresetToAll(ORG, "balanced");
  });

  it("no se ven juntas de otra organización", async () => {
    const [any] = await m.board.listMeetings(ORG);
    expect(await m.board.meetingView("otra-org", any.id)).toBeNull();
  });
});
