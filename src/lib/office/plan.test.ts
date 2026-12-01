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
