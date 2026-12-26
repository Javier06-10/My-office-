/**
 * Integración del orquestador con BD real (PGlite en memoria) y cola real: encargo → plan → aprobación →
 * pasos en orden → resumen, con eventos; y cancelación. Los agentes usan el modelo demo (sin red).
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
  orch: typeof import("./orchestrator");
  queue: typeof import("@/lib/queue");
  teams: typeof import("./teams");
};
let m: Mods;
const ORG = "org-test";

beforeAll(async () => {
  const { db } = await import("@/db");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  m = {
    db,
    schema: await import("@/db/schema"),
    orch: await import("./orchestrator"),
    queue: await import("@/lib/queue"),
    teams: await import("./teams"),
  };
  const s = m.schema;
  await db.insert(s.user).values({ id: "u1", name: "Ana", email: "ana@example.test", emailVerified: true });
  await db.insert(s.organization).values({ id: ORG, name: "Org", slug: "org", createdAt: new Date() });
  await db.insert(s.office).values({ id: "of1", organizationId: ORG, name: "Principal", slug: "principal" });
  for (const [id, name] of [
    ["ag-lider", "Líder"],
    ["ag-dev", "Dev"],
  ]) {
    await db.insert(s.agent).values({ id, organizationId: ORG, officeId: "of1", name, provider: "demo", model: "eco" });
  }
}, 60_000);

/** Procesa la cola hasta vaciarla (lo que haría el worker). */
async function drain() {
  const handlers = {
    "task.plan": (p: Record<string, unknown>) => m.orch.handlePlan(String(p.taskId)),
    "task.step": (p: Record<string, unknown>) => m.orch.handleStep(String(p.stepId)),
    "task.rescue": (p: Record<string, unknown>) => m.orch.handleRescue(String(p.taskId), String(p.stepId), String(p.error)),
    "task.finalize": (p: Record<string, unknown>) => m.orch.handleFinalize(String(p.taskId)),
    "meeting.run": async () => {},
    "meeting.reply": async () => {},
  };
  for (let i = 0; i < 50; i++) {
    const job = await m.queue.claimNext();
    if (!job) return;
    await handlers[job.type](job.payload);
    await m.queue.completeJob(job.id);
  }
  throw new Error("la cola no se vació");
}

async function newTeam() {
  const depId = await m.teams.createDepartment(ORG, "Programación");
  const teamId = await m.teams.createTeam(ORG, { departmentId: depId, roomName: "", category: "other", name: "Equipo", description: "" });
  await m.teams.setTeamMembers(
    ORG,
    teamId,
    [
      { agentId: "ag-lider", role: "Arquitecta" },
      { agentId: "ag-dev", role: "Desarrollador" },
    ],
    "ag-lider",
  );
  return teamId;
}

// PGlite en un proceso y el modelo de demo: las tareas completas rondan los 5 s en máquinas lentas.
describe("orquestador de tareas", { timeout: 20_000 }, () => {
  it("planifica, espera aprobación, ejecuta los pasos en orden y resume", async () => {
    const teamId = await newTeam();
    const taskId = await m.orch.createTask(ORG, teamId, "u1", "Login", "Añadir inicio de sesión");

    await drain();
    let task = await m.teams.getTask(ORG, taskId);
    expect(task?.status).toBe("awaiting_plan_approval");
    let steps = await m.teams.taskSteps(taskId);
    expect(steps.map((s) => s.agentId)).toEqual(["ag-lider", "ag-dev"]);
    expect(steps.every((s) => s.status === "pending")).toBe(true);

    expect(await m.orch.approvePlan(ORG, taskId)).toBe(true);
    expect(await m.orch.approvePlan(ORG, taskId)).toBe(false); // no se aprueba dos veces
    await drain();

    task = await m.teams.getTask(ORG, taskId);
    steps = await m.teams.taskSteps(taskId);
    expect(task?.status).toBe("completed");
    expect(steps.every((s) => s.status === "completed")).toBe(true);
    expect(steps[1].output).toContain("Dev · demo");
    expect(task?.result).toContain("Arquitecta: Líder");

    const events = await m.teams.eventsAfter(ORG, taskId, 0);
    const statuses = events.filter((e) => e.type === "task.status").map((e) => (e.payload as { status: string }).status);
    expect(statuses).toEqual(["planning", "awaiting_plan_approval", "running", "completed"]);
    expect(events.some((e) => e.type === "handoff" && e.agentId === "ag-lider")).toBe(true);
    // Los ids de evento crecen: un consumidor puede reanudar con ?after=
    expect(events.map((e) => e.id)).toEqual([...events.map((e) => e.id)].sort((a, b) => a - b));
  });

  it("cancelar antes de empezar omite los pasos y no ejecuta nada", async () => {
    const teamId = await newTeam();
    const taskId = await m.orch.createTask(ORG, teamId, "u1", "Otra", "Algo");
    await drain();
    expect(await m.orch.cancelTask(ORG, taskId)).toBe(true);
    expect(await m.orch.approvePlan(ORG, taskId)).toBe(false);
    await drain();
    const task = await m.teams.getTask(ORG, taskId);
    const steps = await m.teams.taskSteps(taskId);
    expect(task?.status).toBe("cancelled");
    expect(steps.every((s) => s.status === "skipped")).toBe(true);
  });

  it("equipo de código: cada paso trabaja en el sandbox y los cambios se acumulan y guardan", async () => {
    const teamId = await newTeam();
    const { eq } = await import("drizzle-orm");
    await m.db.update(m.schema.team).set({ workspace: true }).where(eq(m.schema.team.id, teamId));
    // Cada miembro (demo) ejecuta el comando: añade una línea a notas.txt.
    const brief = '/bash {"command":"echo paso >> notas.txt"}';
    const taskId = await m.orch.createTask(ORG, teamId, "u1", "Código", brief);
    await drain();
    await m.orch.approvePlan(ORG, taskId);
    await drain();

    expect((await m.teams.getTask(ORG, taskId))?.status).toBe("completed");
    const { taskChanges } = await import("@/lib/workspace");
    const changes = await taskChanges(taskId);
    // Dos pasos → dos líneas: el segundo paso vio el archivo que dejó el primero.
    expect(changes).toEqual([{ path: "notas.txt", content: "paso\npaso\n", baseContent: null }]);
  }, 60_000);

  it("crear un miembro nuevo lo añade al final del equipo sin cambiar al líder", async () => {
    const teamId = await newTeam();
    const id = await m.teams.createTeamMember(ORG, "u1", teamId, {
      name: "Diseñadora",
      role: "Diseño",
      provider: "demo",
      model: "eco",
      systemPrompt: "",
    });
    const members = await m.teams.teamMembers(ORG, teamId);
    expect(members.map((x) => x.agentId)).toEqual(["ag-lider", "ag-dev", id]);
    expect(members[2].role).toBe("Diseño");
    expect((await m.teams.getTeam(ORG, teamId))?.leadAgentId).toBe("ag-lider");
    const { eq } = await import("drizzle-orm");
    const [created] = await m.db.select().from(m.schema.agent).where(eq(m.schema.agent.id, id));
    expect(created.systemPrompt).toContain("Diseño");
    await expect(
      m.teams.createTeamMember("otra-org", "u1", teamId, { name: "x", role: "", provider: "demo", model: "eco", systemPrompt: "" }),
    ).rejects.toThrow();
  });

  it("los agentes toman el área del equipo y se pueden añadir los que ya existen", async () => {
    const { eq } = await import("drizzle-orm");
    const depId = await m.teams.createDepartment(ORG, "Marketing");
    const teamId = await m.teams.createTeam(ORG, { departmentId: depId, roomName: "", category: "marketing", name: "Mkt", description: "" });
    const id = await m.teams.createTeamMember(ORG, "u1", teamId, {
      name: "Copywriter",
      role: "Redacción",
      provider: "demo",
      model: "eco",
      systemPrompt: "",
      expertise: "Escribe textos persuasivos.",
    });
    const [created] = await m.db.select().from(m.schema.agent).where(eq(m.schema.agent.id, id));
    expect(created.category).toBe("marketing");
    expect(created.systemPrompt).toContain("Escribe textos persuasivos.");

    // Un agente existente sin área se une y toma la del equipo; añadirlo dos veces no lo duplica.
    await m.teams.addExistingTeamMember(ORG, teamId, "ag-dev", "SEO");
    await m.teams.addExistingTeamMember(ORG, teamId, "ag-dev", "SEO");
    const members = await m.teams.teamMembers(ORG, teamId);
    expect(members.map((x) => x.agentId)).toEqual([id, "ag-dev"]);
    const [dev] = await m.db.select().from(m.schema.agent).where(eq(m.schema.agent.id, "ag-dev"));
    expect(dev.category).toBe("marketing");
    await expect(m.teams.addExistingTeamMember("otra-org", teamId, "ag-dev", "")).rejects.toThrow();
  });

  it("cambiar el modelo de un equipo y la configuración de un agente", async () => {
    const { eq } = await import("drizzle-orm");
    const { updateAgent } = await import("@/lib/agents");
    const teamId = await newTeam();
    expect(await m.teams.setTeamModel(ORG, teamId, "anthropic", "claude-sonnet-5-5")).toBe(2);
    const rows = await m.db.select().from(m.schema.agent).where(eq(m.schema.agent.organizationId, ORG));
    for (const id of ["ag-lider", "ag-dev"]) {
      expect(rows.find((r) => r.id === id)).toMatchObject({ provider: "anthropic", model: "claude-sonnet-5-5" });
    }
    // Otra organización no puede tocar estos agentes.
    expect(await m.teams.setTeamModel("otra-org", teamId, "demo", "eco")).toBe(0);
    await updateAgent("otra-org", "ag-dev", { name: "X", description: "", provider: "demo", model: "eco", systemPrompt: "", temperature: null });
    await updateAgent(ORG, "ag-lider", { name: "Líder", description: "Dirige", provider: "demo", model: "eco", systemPrompt: "Eres el líder.", temperature: 0.3 });
    const after = await m.db.select().from(m.schema.agent).where(eq(m.schema.agent.organizationId, ORG));
    expect(after.find((r) => r.id === "ag-lider")).toMatchObject({ provider: "demo", model: "eco", systemPrompt: "Eres el líder.", temperature: 0.3 });
    expect(after.find((r) => r.id === "ag-dev")).toMatchObject({ name: "Dev", provider: "anthropic" });
    // Los demás tests usan el modelo de demo.
    await m.teams.setTeamModel(ORG, teamId, "demo", "eco");
  });

  it("modo autónomo: el plan se aprueba solo y la tarea llega al final sin intervención", async () => {
    const teamId = await newTeam();
    const { eq } = await import("drizzle-orm");
    await m.db.update(m.schema.team).set({ autonomous: true }).where(eq(m.schema.team.id, teamId));
    const taskId = await m.orch.createTask(ORG, teamId, "u1", "Sola", "Hazlo sin preguntar");
    await drain();
    expect((await m.teams.getTask(ORG, taskId))?.status).toBe("completed");
    const statuses = (await m.teams.eventsAfter(ORG, taskId, 0))
      .filter((e) => e.type === "task.status")
      .map((e) => (e.payload as { status: string }).status);
    expect(statuses).toEqual(["planning", "awaiting_plan_approval", "running", "completed"]);
  });

  it("no deja tocar tareas de otra organización", async () => {
    const teamId = await newTeam();
    const taskId = await m.orch.createTask(ORG, teamId, "u1", "Ajena", "x");
    await drain();
    expect(await m.orch.approvePlan("otra-org", taskId)).toBe(false);
    expect(await m.orch.cancelTask("otra-org", taskId)).toBe(false);
    expect(await m.teams.getTask("otra-org", taskId)).toBeNull();
  });

  it("permite editar el plan antes de aprobarlo y rechaza agentes fuera del equipo", async () => {
    const teamId = await newTeam();
    const taskId = await m.orch.createTask(ORG, teamId, "u1", "Plan editable", "Encargo inicial");
    await drain();

    // Agente inexistente o ajeno al equipo → rechazado
    expect(
      await m.orch.updateTaskPlan(ORG, taskId, [{ title: "Mal", instructions: "x", agentId: "no-existe" }]),
    ).toBe(false);

    // Edición válida: solo 1 paso asignado a ag-dev
    expect(
      await m.orch.updateTaskPlan(ORG, taskId, [{ title: "Paso único", instructions: "Haz esto concreto", agentId: "ag-dev" }]),
    ).toBe(true);

    const steps = await m.teams.taskSteps(taskId);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ title: "Paso único", instructions: "Haz esto concreto", agentId: "ag-dev" });

    expect(await m.orch.approvePlan(ORG, taskId)).toBe(true);
    await drain();
    expect((await m.teams.getTask(ORG, taskId))?.status).toBe("completed");
    // Una vez completada ya no se puede editar el plan
    expect(await m.orch.updateTaskPlan(ORG, taskId, [{ title: "Tarde", instructions: "x", agentId: "ag-dev" }])).toBe(false);
  });

  it("permite reintentar una tarea fallida desde el paso que falló sin repetir los completados", async () => {
    const { eq } = await import("drizzle-orm");
    const teamId = await newTeam();
    const taskId = await m.orch.createTask(ORG, teamId, "u1", "Reintento", "Construir módulo");
    await drain();
    const steps = await m.teams.taskSteps(taskId);
    // Simulamos paso 0 completado y paso 1 fallido
    await m.db
      .update(m.schema.taskStep)
      .set({ status: "completed", output: "Arquitectura lista" })
      .where(eq(m.schema.taskStep.id, steps[0].id));
    await m.db
      .update(m.schema.taskStep)
      .set({ status: "failed" })
      .where(eq(m.schema.taskStep.id, steps[1].id));
    await m.db
      .update(m.schema.task)
      .set({ status: "failed", error: "Fallo temporal" })
      .where(eq(m.schema.task.id, taskId));

    expect(await m.orch.retryTaskFromFailedStep("otra-org", taskId, "Nota")).toBe(false);
    expect(await m.orch.retryTaskFromFailedStep(ORG, taskId, "Usa el enfoque simple")).toBe(true);
    await drain();

    const finalTask = await m.teams.getTask(ORG, taskId);
    const finalSteps = await m.teams.taskSteps(taskId);
    expect(finalTask?.status).toBe("completed");
    expect(finalTask?.error).toBeNull();
    // El paso 0 conservó su output original y el paso 1 recibió la nota del usuario y terminó bien
    expect(finalSteps[0].output).toBe("Arquitectura lista");
    expect(finalSteps[1].status).toBe("completed");
    expect(finalSteps[1].instructions).toContain("Usa el enfoque simple");
  });

  it("ejecuta ramas independientes en paralelo (DAG) y converge en el paso final", async () => {
    const teamId = await newTeam();
    const taskId = await m.orch.createTask(ORG, teamId, "u1", "DAG", "Análisis paralelo");
    await drain();
    expect(
      await m.orch.updateTaskPlan(ORG, taskId, [
        { title: "Rama A", instructions: "Investiga A", agentId: "ag-lider", dependsOn: [] },
        { title: "Rama B", instructions: "Investiga B", agentId: "ag-dev", dependsOn: [] },
        { title: "Síntesis", instructions: "Une A y B", agentId: "ag-lider", dependsOn: [0, 1] },
      ]),
    ).toBe(true);
    await m.orch.approvePlan(ORG, taskId);
    // Ambas ramas sin dependencias quedan encoladas inmediatamente
    const j1 = await m.queue.claimNext();
    const j2 = await m.queue.claimNext();
    expect(j1?.type).toBe("task.step");
    expect(j2?.type).toBe("task.step");
    expect(j1?.payload.stepId).not.toBe(j2?.payload.stepId);
    await m.orch.handleStep(String(j1!.payload.stepId));
    await m.queue.completeJob(j1!.id);
    // Tras completar solo Rama A, Síntesis aún no debe lanzarse
    expect(await m.queue.claimNext()).toBeNull();
    await m.orch.handleStep(String(j2!.payload.stepId));
    await m.queue.completeJob(j2!.id);
    // Ahora sí se lanza Síntesis y finaliza
    await drain();
    const finalTask = await m.teams.getTask(ORG, taskId);
    const finalSteps = await m.teams.taskSteps(taskId);
    expect(finalTask?.status).toBe("completed");
    expect(finalSteps.every((s) => s.status === "completed")).toBe(true);
  });

  it("bucle de revisión (Dev ↔ Revisor): devuelve feedback y respeta MAX_REVIEW_ROUNDS", async () => {
    const teamId = await newTeam();
    // El modelo demo hace eco del brief (primeros 200 caracteres), así el revisor dispara CAMBIOS_REQUERIDOS.
    const brief = "Implementar login\nCAMBIOS_REQUERIDOS: Falta validar email";
    const taskId = await m.orch.createTask(ORG, teamId, "u1", "Revisión", brief);
    await drain();
    expect(
      await m.orch.updateTaskPlan(ORG, taskId, [
        { title: "Desarrollo", instructions: "Programa el login", agentId: "ag-dev", dependsOn: [] },
        { title: "Revisión", instructions: "Revisa el login", agentId: "ag-lider", dependsOn: [0], reviewTarget: 0 },
      ]),
    ).toBe(true);
    await m.orch.approvePlan(ORG, taskId);
    await drain();

    const finalTask = await m.teams.getTask(ORG, taskId);
    const finalSteps = await m.teams.taskSteps(taskId);
    expect(finalTask?.status).toBe("completed");
    // Alcanza el tope de 2 rondas de corrección sin bucle infinito y el Dev recibió el feedback.
    expect(finalSteps[1].reviewRounds).toBe(2);
    expect(finalSteps[0].instructions).toContain("Ronda de corrección #1");
    expect(finalSteps[0].instructions).toContain("Ronda de corrección #2");
    expect(finalSteps[0].instructions).toContain("Falta validar email");
  });
});
