import { describe, expect, it } from "vitest";
import {
  agedPriority,
  appendSteps,
  digest,
  pickSkills,
  sanitizeDelivery,
  sanitizePlanReview,
  sanitizeRescue,
  sanitizeSubtasks,
  type TeamLoad,
} from "./direction-rules";

const members = [
  { agentId: "a", name: "Ana", role: "Dev" },
  { agentId: "b", name: "Bea", role: "QA" },
];
const team = (id: string, repoFullName: string | null = null): TeamLoad => ({ id, name: id, category: "other", description: "", roles: ["x"], repoFullName, running: 0, queued: 0, maxActive: 2 });
const library = [{ name: "seo", description: "SEO" }];
const base = { reason: "ok", acceptance: [], skills: [], steps: [], subtasks: [] };
const sub = (teamId: string, dependsOn: number[] = []) => ({ teamId, title: teamId, brief: "haz", dependsOn });

describe("decisiones de la Presidencia", () => {
  it("solo presta skills que existen, sin repetir", () => {
    expect(pickSkills(["seo", " seo ", "inventada"], library)).toEqual(["seo"]);
  });

  it("reparte entre equipos existentes y distintos, sin dependencias hacia delante", () => {
    const teams = [team("web"), team("mkt")];
    expect(sanitizeSubtasks([sub("web", [0, 1]), sub("mkt", [0, 0, 7])], teams)?.map((s) => s.dependsOn)).toEqual([[], [0]]);
    expect(sanitizeSubtasks([sub("web"), sub("web")], teams)).toBeNull();
    expect(sanitizeSubtasks([sub("web"), sub("ajeno")], teams)).toBeNull();
    expect(sanitizeSubtasks([sub("web")], teams)).toBeNull();
  });

  it("no reparte entre equipos con el mismo repositorio", () => {
    expect(sanitizeSubtasks([sub("web"), sub("api")], [team("web", "acme/app"), team("api", "Acme/App")])).toBeNull();
    expect(sanitizeSubtasks([sub("web"), sub("api")], [team("web", "acme/app"), team("api", "acme/api")])).not.toBeNull();
  });

  it("una subtarea no se vuelve a repartir y un reparto inválido se queda en su equipo", () => {
    const teams = [team("web"), team("mkt")];
    const raw = { ...base, decision: "split" as const, subtasks: [sub("web"), sub("mkt")] };
    expect(sanitizePlanReview(raw, { members, teams, library, canSplit: true }).decision).toBe("split");
    expect(sanitizePlanReview(raw, { members, teams, library, canSplit: false }).decision).toBe("approve");
  });

  it("un plan corregido solo puede usar miembros del equipo", () => {
    const o = { members, teams: [], library, canSplit: false };
    const step = (agentId: string) => ({ title: "t", instructions: "i", agentId });
    expect(sanitizePlanReview({ ...base, decision: "revise", steps: [step("ajeno")] }, o).decision).toBe("approve");
    expect(sanitizePlanReview({ ...base, decision: "revise", steps: [step("a"), step("ajeno")] }, o)).toMatchObject({ decision: "revise", steps: [{ agentId: "a" }] });
  });

  it("un título o una dependencia fuera de rango no tiran el plan", () => {
    const steps = [{ title: "x".repeat(300), instructions: "y".repeat(9000), agentId: "a", dependsOn: [99, -1, 0.5], reviewTarget: 40 }];
    const v = sanitizePlanReview({ ...base, decision: "revise", steps }, { members, teams: [], library, canSplit: false });
    expect(v.decision === "revise" && v.steps[0]).toMatchObject({ title: "x".repeat(120), dependsOn: [], reviewTarget: null });
  });

  it("rescate: ignora agentes ajenos y un plan vacío se queda en reintento", () => {
    const raw = { action: "retry" as const, reason: "r", agentId: "ajeno", instructions: "x", skills: [], steps: [] };
    expect(sanitizeRescue(raw, { members, library })).toMatchObject({ action: "retry", agentId: null });
    expect(sanitizeRescue({ ...raw, agentId: "b" }, { members, library })).toMatchObject({ agentId: "b" });
    expect(sanitizeRescue({ ...raw, action: "replan" }, { members, library }).action).toBe("retry");
  });

  it("una entrega aceptada no arrastra pasos", () => {
    const steps = [{ title: "t", instructions: "i", agentId: "a" }];
    expect(sanitizeDelivery({ accepted: true, reason: "", steps }, members).steps).toEqual([]);
    expect(sanitizeDelivery({ accepted: false, reason: "", steps }, members).steps).toHaveLength(1);
  });

  it("los pasos nuevos van detrás y esperan a lo conservado", () => {
    const added = [
      { title: "x", instructions: "i", agentId: "a", dependsOn: [] },
      { title: "y", instructions: "i", agentId: "b", dependsOn: [0], reviewTarget: 0 },
    ];
    expect(appendSteps([{ position: 0 }, { position: 3 }], added)).toMatchObject([
      { position: 4, dependsOn: [0, 3], reviewTarget: null },
      { position: 5, dependsOn: [4], reviewTarget: 4 },
    ]);
    expect(appendSteps([], added)[0]).toMatchObject({ position: 0, dependsOn: [] });
  });

  it("la prioridad sube con la espera y el resumen conserva los extremos", () => {
    const now = new Date("2026-01-01T03:00:00Z");
    expect(agedPriority(2, new Date("2026-01-01T00:30:00Z"), now)).toBe(0);
    expect(agedPriority(1, now, now)).toBe(1);
    const d = digest(`INICIO${"x".repeat(9000)}FIN`, 100);
    expect(d.startsWith("INICIO") && d.endsWith("FIN") && d.length < 200).toBe(true);
  });
});
