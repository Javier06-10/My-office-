/**
 * Circuito completo de una tarea dirigida por la Presidencia, con BD real (PGlite) y cola real. Las respuestas de
 * la Presidencia se simulan; los agentes usan el modelo demo, y un agente sin clave sirve de «paso que falla».
 */
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeliveryVerdict, PlanVerdict, RescueVerdict } from "./direction-rules";

process.env.DATABASE_URL = "pglite://memory://";
process.env.BETTER_AUTH_SECRET = "x".repeat(40);
process.env.BETTER_AUTH_URL = "http://localhost:3000";
process.env.ENCRYPTION_KEY = randomBytes(32).toString("base64url");
process.env.MYOFICINA_DEMO_PROVIDER = "true";
delete process.env.ANTHROPIC_API_KEY;

const say = vi.hoisted(() => ({
  plan: [] as unknown[],
  rescue: [] as unknown[],
  delivery: [] as unknown[],
  asked: [] as string[],
}));
vi.mock("./direction", async (original) => {
  const next = (kind: "plan" | "rescue" | "delivery", fallback: unknown) => {
    say.asked.push(kind);
    return Promise.resolve(say[kind].length ? say[kind].shift() : fallback);
  };
  return {
    ...(await original<typeof import("./direction")>()),
    reviewPlan: () => next("plan", { decision: "approve", reason: "bien", acceptance: ["Funciona"], skills: [] }),
    planRescue: () => next("rescue", { action: "retry", reason: "otra vez", agentId: null, instructions: "", skills: [] }),
    reviewDelivery: () => next("delivery", { accepted: true, reason: "cumple", steps: [] }),
  };
});
const plan = (v: PlanVerdict | null) => say.plan.push(v);
const rescue = (v: RescueVerdict | null) => say.rescue.push(v);
const delivery = (v: DeliveryVerdict | null) => say.delivery.push(v);

const ORG = "org-dir";
let db: typeof import("@/db")["db"];
let s: typeof import("@/db/schema");
let orch: typeof import("./orchestrator");
let queue: typeof import("@/lib/queue");
let teams: typeof import("./teams");
let dispatch: typeof import("./dispatch");
let skills: typeof import("@/lib/skills");
let budget: typeof import("@/lib/usage/budget");

beforeAll(async () => {
  ({ db } = await import("@/db"));
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  s = await import("@/db/schema");
  orch = await import("./orchestrator");
  queue = await import("@/lib/queue");
  teams = await import("./teams");
  dispatch = await import("./dispatch");
  skills = await import("@/lib/skills");
  budget = await import("@/lib/usage/budget");
  await db.insert(s.user).values({ id: "u1", name: "Ana", email: "ana@dir.test", emailVerified: true });
  await db.insert(s.organization).values({ id: ORG, name: "Org", slug: "org-dir", createdAt: new Date() });
  await db.insert(s.office).values({ id: "of1", organizationId: ORG, name: "P", slug: "p" });
  for (const [id, provider] of [["pres", "demo"], ["ana", "demo"], ["bea", "demo"], ["rota", "anthropic"]]) {
    await db.insert(s.agent).values({ id, organizationId: ORG, officeId: "of1", name: id, provider, model: "eco" });
  }
  await db.update(s.office).set({ presidentAgentId: "pres" }).where(eq(s.office.id, "of1"));
}, 60_000);

beforeEach(async () => {
  say.plan.length = say.rescue.length = say.delivery.length = say.asked.length = 0;
  await db.delete(s.job);
  await db.delete(s.task);
});

/** Un trabajo de la cola, como el worker. False si no hay ninguno. */
async function tick(): Promise<boolean> {
  const j = await queue.claimNext();
  if (!j) return false;
  const p = j.payload as Record<string, string>;
  if (j.type === "task.plan") await orch.handlePlan(p.taskId);
  else if (j.type === "task.step") await orch.handleStep(p.stepId, j.attempts);
  else if (j.type === "task.rescue") await orch.handleRescue(p.taskId, p.stepId, p.error);
  else if (j.type === "task.finalize") await orch.handleFinalize(p.taskId);
  await queue.completeJob(j.id);
  return true;
}
async function drain() {
  for (let i = 0; i < 80; i++) if (!(await tick())) return;
  throw new Error("la cola no se vació");
}

async function newTeam(members: string[], o: Partial<typeof s.team.$inferInsert> = {}) {
  const dep = await teams.createDepartment(ORG, "D");
  const id = await teams.createTeam(ORG, { departmentId: dep, roomName: "", category: "other", name: `Equipo ${members.join("+")}`, description: "" });
  await teams.setTeamMembers(ORG, id, members.map((agentId) => ({ agentId, role: "" })), members[0]);
  if (Object.keys(o).length) await db.update(s.team).set(o).where(eq(s.team.id, id));
  return id;
}
const create = (teamId: string, title = "T", o?: { priority?: number }) => orch.createTask(ORG, teamId, "u1", title, "Encargo", o);
const get = async (id: string) => (await teams.getTask(ORG, id))!;
const actions = async (id: string) => (await teams.taskDirection(await get(id))).decisions.map((d) => d.action);

describe("tarea dirigida por la Presidencia", { timeout: 30_000 }, () => {
  it("aprueba el plan, valida la entrega y termina sin el usuario", async () => {
    const id = await create(await newTeam(["ana", "bea"]));
    await drain();
    expect(await get(id)).toMatchObject({ status: "completed", acceptance: ["Funciona"], interventions: 0 });
    expect(await actions(id)).toEqual(["approved", "accepted"]);
    expect(say.asked).toEqual(["plan", "delivery"]);
  });

  it("si no responde, decide el usuario: nunca se da por aprobado", async () => {
    plan(null);
    const id = await create(await newTeam(["ana"]));
    await drain();
    expect((await get(id)).status).toBe("awaiting_plan_approval");
    delivery(null);
    await orch.approvePlan(ORG, id);
    await drain();
    expect(await get(id)).toMatchObject({ status: "needs_attention", pauseReason: "delivery" });
    expect(await orch.acceptDelivery("otra", id)).toBe(false);
    expect(await orch.acceptDelivery(ORG, id)).toBe(true);
    expect((await get(id)).status).toBe("completed");
  });

  it("con el interruptor apagado no interviene", async () => {
    const id = await create(await newTeam(["ana"], { presidentManaged: false }));
    await drain();
    expect(await get(id)).toMatchObject({ status: "awaiting_plan_approval", managed: false });
    expect(say.asked).toEqual([]);
  });

  it("un paso que falla pasa a otro agente y la tarea termina", async () => {
    rescue({ action: "retry", reason: "sin clave", agentId: "ana", instructions: "Hazlo tú", skills: [] });
    const id = await create(await newTeam(["rota", "ana"]));
    await drain();
    const steps = await teams.taskSteps(id);
    expect(await get(id)).toMatchObject({ status: "completed", interventions: 1 });
    expect(steps[0]).toMatchObject({ agentId: "ana", status: "completed" });
    expect(steps[0].instructions).toContain("Hazlo tú");
  });

  it("a los dos intentos para y avisa; al continuar se conserva lo hecho", async () => {
    const teamId = await newTeam(["ana", "rota"]);
    const id = await create(teamId);
    await drain();
    expect(await get(id)).toMatchObject({ status: "needs_attention", pauseReason: "stuck", interventions: 2 });
    expect(say.asked.filter((a) => a === "rescue")).toHaveLength(2);
    const before = await teams.taskSteps(id);
    expect(before.map((x) => x.status)).toEqual(["completed", "failed"]);
    await db.update(s.taskStep).set({ agentId: "bea" }).where(eq(s.taskStep.id, before[1].id));
    expect(await orch.retryTaskFromFailedStep(ORG, id, "Ahora sí")).toBe(true);
    await drain();
    const after = await teams.taskSteps(id);
    expect((await get(id)).status).toBe("completed");
    expect(after[0].finishedAt).toEqual(before[0].finishedAt);
    expect(after[1].instructions).toContain("Ahora sí");
  });

  it("rehace lo pendiente conservando lo terminado", async () => {
    rescue({ action: "replan", reason: "otro camino", skills: [], steps: [{ agentId: "bea", title: "Nuevo", instructions: "x", dependsOn: [], reviewTarget: null }] });
    const id = await create(await newTeam(["ana", "rota", "bea"]));
    await drain();
    expect((await get(id)).status).toBe("completed");
    expect((await teams.taskSteps(id)).map((x) => [x.agentId, x.status])).toEqual([["ana", "completed"], ["bea", "completed"]]);
  });

  it("devuelve una entrega que no cumple y, agotados los intentos, pregunta", async () => {
    for (let i = 0; i < 3; i++) delivery({ accepted: false, reason: `falta ${i}`, steps: [] });
    const id = await create(await newTeam(["ana"]));
    await drain();
    const t = await get(id);
    expect(t).toMatchObject({ status: "needs_attention", pauseReason: "delivery", error: "falta 2", interventions: 2 });
    expect(t.result).toBeTruthy();
    expect(await actions(id)).toEqual(["approved", "returned", "returned", "stopped"]);
    expect(await teams.taskSteps(id)).toHaveLength(3);
    await orch.retryTaskFromFailedStep(ORG, id, "añade el pie");
    await drain();
    expect((await get(id)).status).toBe("completed");
    expect((await teams.taskSteps(id))[3].instructions).toContain("añade el pie");
  });

  it("un proceso muerto a mitad de paso cuenta como fallo, no se repite a ciegas", async () => {
    const id = await create(await newTeam(["ana"]));
    await tick(); // plan
    const j = (await queue.claimNext())!;
    await db.update(s.taskStep).set({ status: "running" }).where(eq(s.taskStep.taskId, id));
    await orch.handleStep(String(j.payload.stepId), 2);
    await queue.completeJob(j.id);
    expect((await teams.taskSteps(id))[0].status).toBe("failed");
    await drain();
    expect(await get(id)).toMatchObject({ status: "completed", interventions: 1 });
  });

  it("reparte entre equipos, respeta dependencias y une los resultados", async () => {
    const [a, b] = [await newTeam(["ana"]), await newTeam(["bea"])];
    plan({
      decision: "split",
      reason: "dos especialidades",
      acceptance: ["Todo unido"],
      skills: [],
      subtasks: [
        { teamId: a, title: "Diseño", brief: "diseña", dependsOn: [] },
        { teamId: b, title: "Texto", brief: "escribe", dependsOn: [0] },
      ],
    });
    const id = await create(a);
    await tick();
    const kids = () => db.select().from(s.task).where(eq(s.task.parentTaskId, id)).orderBy(s.task.title);
    expect((await kids()).map((k) => k.status)).toEqual(["planning", "queued"]);
    await drain();
    const [design, text] = await kids();
    expect([design.status, text.status]).toEqual(["completed", "completed"]);
    expect(text.brief).toContain("Resultados de las subtareas anteriores");
    const root = await get(id);
    expect(root.status).toBe("completed");
    expect(root.result).toContain("Diseño");
    expect(root.result).toContain("Texto");
  });

  it("cancelar la principal cancela sus subtareas", async () => {
    const [a, b] = [await newTeam(["ana"]), await newTeam(["bea"])];
    plan({ decision: "split", reason: "", acceptance: [], skills: [], subtasks: [a, b].map((teamId) => ({ teamId, title: teamId, brief: "x", dependsOn: [] })) });
    const id = await create(a);
    await tick();
    await orch.cancelTask(ORG, id);
    await drain();
    expect((await db.select().from(s.task)).map((t) => t.status)).toEqual(["cancelled", "cancelled", "cancelled"]);
  });
});

describe("carga y turnos", { timeout: 30_000 }, () => {
  it("respeta el máximo del equipo y da paso por prioridad", async () => {
    const teamId = await newTeam(["ana"], { maxActiveTasks: 1 });
    const first = await create(teamId, "primera");
    const low = await create(teamId, "baja", { priority: 2 });
    const urgent = await create(teamId, "urgente", { priority: 0 });
    expect((await get(first)).status).toBe("planning");
    expect([(await get(low)).status, (await get(urgent)).status]).toEqual(["queued", "queued"]);
    await orch.cancelTask(ORG, first);
    expect([(await get(low)).status, (await get(urgent)).status]).toEqual(["queued", "planning"]);
    await drain();
    expect((await get(low)).status).toBe("completed");
  });

  it("una tarea que espera al usuario deja su sitio libre", async () => {
    const teamId = await newTeam(["ana"], { maxActiveTasks: 1 });
    plan(null);
    const waiting = await create(teamId, "espera");
    const next = await create(teamId, "siguiente");
    await drain();
    expect([(await get(waiting)).status, (await get(next)).status]).toEqual(["awaiting_plan_approval", "completed"]);
  });

  it("un agente hace un solo paso a la vez, aunque esté en dos equipos", async () => {
    const one = await create(await newTeam(["ana"]));
    const two = await create(await newTeam(["ana"]));
    await tick();
    await tick();
    const [s1] = await teams.taskSteps(one);
    const [s2] = await teams.taskSteps(two);
    await db.update(s.taskStep).set({ status: "running" }).where(eq(s.taskStep.id, s1.id));
    await orch.handleStep(s2.id);
    expect((await teams.taskSteps(two))[0].status).toBe("pending");
    const waiting = await db.select().from(s.job).where(and(eq(s.job.status, "queued"), eq(s.job.type, "task.step")));
    expect(waiting.some((j) => (j.payload as { stepId: string }).stepId === s2.id && j.runAfter > new Date())).toBe(true);
  });

  it("la cola atiende antes lo urgente y reparte entre organizaciones", async () => {
    await queue.enqueue("task.plan", { n: 1 }, { organizationId: "A" });
    await queue.enqueue("task.plan", { n: 2 }, { organizationId: "A" });
    await queue.enqueue("task.plan", { n: 3 }, { organizationId: "B" });
    await queue.enqueue("task.plan", { n: 4 }, { organizationId: "A", priority: 0 });
    const order = [];
    for (let i = 0; i < 4; i++) order.push((await queue.claimNext())!.payload.n);
    expect(order).toEqual([4, 3, 1, 2]);
  });

  it("tope por tarea: para, comparte el gasto con las subtareas y sigue al ampliarlo", async () => {
    const teamId = await newTeam(["ana"], { taskBudgetMicros: 1_000_000 });
    const id = await create(teamId);
    await db.insert(s.task).values({ id: "hija", organizationId: ORG, teamId, title: "h", brief: "h", status: "completed", parentTaskId: id });
    await expect(budget.assertTaskBudget(id)).resolves.toBeUndefined();
    await db.insert(s.usageLedger).values({ id: "g1", organizationId: ORG, source: "task_step", taskId: "hija", provider: "anthropic", model: "x", estimatedCostMicros: 1_000_000 });
    await expect(budget.assertTaskBudget(id)).rejects.toThrow("Tope de gasto de la tarea");
    await expect(budget.assertTaskBudget("hija")).rejects.toThrow("Tope de gasto de la tarea");
    await db.update(s.task).set({ status: "needs_attention", pauseReason: "budget" }).where(eq(s.task.id, id));
    expect(await orch.retryTaskFromFailedStep(ORG, id, "", 500_000)).toBe(true);
    expect((await get(id)).budgetMicros).toBe(1_500_000);
    await expect(budget.assertTaskBudget("hija")).resolves.toBeUndefined();
  });

  it("dispatchQueued recupera tareas en cola olvidadas", async () => {
    const teamId = await newTeam(["ana"]);
    await db.insert(s.task).values({ id: "olvidada", organizationId: ORG, teamId, title: "o", brief: "o", status: "queued" });
    await dispatch.dispatchQueued();
    expect((await get("olvidada")).status).toBe("planning");
  });
});

describe("skills", { timeout: 30_000 }, () => {
  it("suma las del agente, las del equipo y las prestadas a la tarea", async () => {
    const mk = (name: string) => skills.upsertSkill(ORG, "u1", { name, description: name, body: name });
    const [own, shared] = [await mk("propia"), await mk("equipo"), await mk("prestada")];
    const teamId = await newTeam(["ana"]);
    await skills.setAgentSkills(ORG, "ana", [own]);
    await skills.setTeamSkills(ORG, teamId, [shared]);
    plan({ decision: "approve", reason: "", acceptance: [], skills: ["prestada"] });
    const id = await create(teamId);
    await tick();
    const names = async (task?: string) => (await skills.effectiveSkills(ORG, "ana", task)).map((x) => x.name);
    expect(await names()).toEqual(["equipo", "propia"]);
    expect(await names(id)).toEqual(["equipo", "prestada", "propia"]);
    expect((await skills.effectiveSkills("otra", "ana", id))).toEqual([]);
    expect((await teams.taskDirection(await get(id))).skills).toEqual(["prestada"]);
  });
});
