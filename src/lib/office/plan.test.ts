import { describe, expect, it } from "vitest";
import { canTransition, isTerminal } from "./events";
import { defaultPlan, preview, sanitizePlan, stepPrompt, type Member } from "./plan";

const members: Member[] = [
  { agentId: "a1", name: "Ana", role: "Arquitecta" },
  { agentId: "a2", name: "Dev", role: "Desarrollador" },
];

describe("plan", () => {
  it("plan por defecto: un paso por miembro en orden", () => {
    const p = defaultPlan(members, "Hacer login");
    expect(p.map((s) => s.agentId)).toEqual(["a1", "a2"]);
    expect(p[0].title).toBe("Arquitecta: Ana");
    expect(p[1].instructions).toContain("como Desarrollador");
    // Si el rol coincide con el nombre, no se repite.
    expect(defaultPlan([{ agentId: "x", name: "Dev", role: "Dev" }], "b")[0].title).toBe("Dev");
  });

  it("descarta pasos de agentes ajenos al equipo y rechaza planes vacíos o mal formados", () => {
    const raw = {
      steps: [
        { title: "Diseño", instructions: "x", agentId: "a1" },
        { title: "Intruso", instructions: "x", agentId: "otro" },
      ],
    };
    expect(sanitizePlan(raw, members)?.map((s) => s.title)).toEqual(["Diseño"]);
    expect(sanitizePlan({ steps: [{ title: "x", instructions: "y", agentId: "otro" }] }, members)).toBeNull();
    expect(sanitizePlan({ nada: 1 }, members)).toBeNull();
  });

  it("el prompt de un paso incluye encargo, plan, trabajo previo y su paso", () => {
    const s = stepPrompt({
      brief: "Hacer login",
      plan: [
        { title: "Diseño", agentName: "Ana" },
        { title: "Código", agentName: "Dev" },
      ],
      previous: [{ title: "Diseño", agentName: "Ana", output: "Usar OAuth" }],
      index: 1,
      title: "Código",
      instructions: "Implementa",
    });
    expect(s).toContain("Hacer login");
    expect(s).toContain("2. Código — Dev");
    expect(s).toContain("Usar OAuth");
    expect(s).toContain("Tu paso (2): Código");
  });

  it("preview recorta y aplana espacios", () => {
    expect(preview("a\n\n b", 10)).toBe("a b");
    expect(preview("x".repeat(20), 10)).toHaveLength(10);
  });
});

describe("transiciones de tarea", () => {
  it("solo permite las del contrato", () => {
    expect(canTransition("planning", "awaiting_plan_approval")).toBe(true);
    expect(canTransition("awaiting_plan_approval", "running")).toBe(true);
    expect(canTransition("running", "planning")).toBe(false);
    expect(canTransition("completed", "running")).toBe(false);
    expect(isTerminal("cancelled")).toBe(true);
    expect(isTerminal("running")).toBe(false);
  });
});

describe("seguimiento en vivo", () => {
  it("previewTail se queda con el final de un texto largo", async () => {
    const { previewTail } = await import("./plan");
    expect(previewTail("corto")).toBe("corto");
    const long = "a".repeat(300) + "FIN";
    const tail = previewTail(long, 20);
    expect(tail.startsWith("…")).toBe(true);
    expect(tail.endsWith("FIN")).toBe(true);
    expect(tail.length).toBe(20);
  });

  it("toolSummary muestra el comando de bash o los datos resumidos", async () => {
    const { toolSummary } = await import("./plan");
    expect(toolSummary({ command: "ls -la" })).toBe("ls -la");
    expect(toolSummary({ path: "a.txt" })).toBe('{"path":"a.txt"}');
    expect(toolSummary(undefined)).toBe("{}");
  });
});

describe("DAG paralelo y bucles de revisión", () => {
  it("sanitizePlan remapea dependencias y evita ciclos", async () => {
    const { sanitizePlan } = await import("./plan");
    const plan = sanitizePlan(
      {
        steps: [
          { title: "Base", instructions: "a", agentId: "a1", dependsOn: [2] }, // ciclo descartado
          { title: "Intruso", instructions: "x", agentId: "ajeno" },
          { title: "Rama 1", instructions: "b", agentId: "a1", dependsOn: [0] },
          { title: "Rama 2", instructions: "c", agentId: "a2", dependsOn: [0], reviewTarget: 2 },
        ],
      },
      members,
    );
    expect(plan).toHaveLength(3);
    expect(plan![0].dependsOn).toEqual([]);
    expect(plan![1].dependsOn).toEqual([0]);
    expect(plan![2].dependsOn).toEqual([0]);
    expect(plan![2].reviewTarget).toBe(1);
  });

  it("readySteps lanza ramas paralelas o serializa cuando serial=true", async () => {
    const { readySteps } = await import("./plan");
    const steps = [
      { id: "s0", position: 0, status: "completed", dependsOn: [] },
      { id: "s1", position: 1, status: "pending", dependsOn: [0] },
      { id: "s2", position: 2, status: "pending", dependsOn: [0] },
      { id: "s3", position: 3, status: "pending", dependsOn: [1, 2] },
    ];
    expect(readySteps(steps).map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(readySteps(steps, { serial: true }).map((s) => s.id)).toEqual(["s1"]);
    const withRunning = steps.map((s) => (s.id === "s1" ? { ...s, status: "running" } : s));
    expect(readySteps(withRunning, { serial: true })).toEqual([]);
    expect(readySteps(withRunning).map((s) => s.id)).toEqual(["s2"]);
  });

  it("parseReviewFeedback detecta CAMBIOS_REQUERIDOS / CHANGES_REQUESTED", async () => {
    const { parseReviewFeedback } = await import("./plan");
    expect(parseReviewFeedback("Todo se ve genial.")).toBeNull();
    expect(parseReviewFeedback("Encontré un bug.\n**CAMBIOS_REQUERIDOS:** Falta validar nulos en auth.ts")).toBe(
      "Falta validar nulos en auth.ts",
    );
    expect(parseReviewFeedback("CHANGES_REQUESTED: Fix failing unit test")).toBe("Fix failing unit test");
  });

  it("stepsToResetForReview marca el paso objetivo, el revisor y dependientes", async () => {
    const { stepsToResetForReview } = await import("./plan");
    const steps = [
      { id: "s0", position: 0, dependsOn: [] },
      { id: "s1", position: 1, dependsOn: [0] },
      { id: "s2", position: 2, dependsOn: [1] },
      { id: "s3", position: 3, dependsOn: [2] },
    ];
    expect(stepsToResetForReview(steps, 1, 2).map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
  });
});
