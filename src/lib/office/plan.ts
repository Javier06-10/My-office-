import { z } from "zod";

/** Piezas puras del orquestador (sin BD ni red), para poder probarlas. */

export type Member = { agentId: string; name: string; role: string; skills?: string[] };
export type PlannedStep = {
  title: string;
  instructions: string;
  agentId: string;
  dependsOn?: number[];
  reviewTarget?: number | null;
};

export const MAX_PLAN_STEPS = 8;
/** Máximo de rondas de devolución desde un paso de revisión/testing hacia un paso anterior. */
export const MAX_REVIEW_ROUNDS = 2;

/** Lo que se le pide al líder. Los ids deben ser de miembros del equipo. */
export const planSchema = z.object({
  steps: z
    .array(
      z.object({
        title: z.string().min(1).max(120),
        instructions: z.string().min(1).max(4000),
        agentId: z.string().min(1),
        dependsOn: z.array(z.number().int().min(0).max(MAX_PLAN_STEPS - 1)).max(MAX_PLAN_STEPS).optional(),
        reviewTarget: z.number().int().min(0).max(MAX_PLAN_STEPS - 1).nullable().optional(),
      }),
    )
    .min(1)
    .max(MAX_PLAN_STEPS),
});

/**
 * Forma que se le pide al modelo: sin límites y con todos los campos obligatorios (la salida estructurada de
 * algunos proveedores lo exige). Un título largo de más no debe tirar el plan entero: se recorta en `fitSteps`.
 */
export const modelStepsSchema = z.array(
  z.object({
    title: z.string(),
    instructions: z.string(),
    agentId: z.string(),
    dependsOn: z.array(z.number()),
    reviewTarget: z.number().nullable(),
  }),
);
export const modelPlanSchema = z.object({ steps: modelStepsSchema });

/** Ajusta a los límites lo que devolvió el modelo; `sanitizePlan` valida después agentes y dependencias. */
export function fitSteps(steps: PlannedStep[]): PlannedStep[] {
  const index = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < MAX_PLAN_STEPS;
  return steps.slice(0, MAX_PLAN_STEPS).map((s) => ({
    agentId: s.agentId,
    title: s.title.trim().slice(0, 120) || "Paso",
    instructions: (s.instructions.trim() || s.title).slice(0, 4000) || "Haz tu parte del encargo.",
    ...(s.dependsOn ? { dependsOn: s.dependsOn.filter(index) } : {}),
    reviewTarget: index(s.reviewTarget) ? s.reviewTarget : null,
  }));
}

const REVIEWER_RE = /(revis|review|test|qa|prueb|audit)/i;
const DEV_RE = /(desarroll|dev|implement|program|c[oó]dig|engineer)/i;

/** Plan por defecto: un paso por miembro en orden, enlazando revisores/testers al desarrollador anterior. */
export function defaultPlan(members: Member[], brief: string): PlannedStep[] {
  const slice = members.slice(0, MAX_PLAN_STEPS);
  let lastDevIdx: number | null = null;
  return slice.map((m, i) => {
    const label = `${m.role} ${m.name}`;
    const isReviewer = i > 0 && REVIEWER_RE.test(label);
    const reviewTarget = isReviewer ? (lastDevIdx ?? i - 1) : null;
    if (DEV_RE.test(label)) lastDevIdx = i;
    return {
      agentId: m.agentId,
      title: m.role && m.role !== m.name ? `${m.role}: ${m.name}` : m.name,
      instructions: `Haz tu parte del encargo${m.role ? ` como ${m.role}` : ""}:
${brief}`.slice(0, 4000),
      dependsOn: i > 0 ? [i - 1] : [],
      reviewTarget,
    };
  });
}

/**
 * Valida el plan del líder: descarta pasos de agentes ajenos al equipo, garantiza un DAG sin ciclos
 * (`dependsOn` solo apunta a índices anteriores) y restringe `reviewTarget` a pasos previos. Null si no sirve.
 */
export function sanitizePlan(raw: unknown, members: Member[]): PlannedStep[] | null {
  const parsed = planSchema.safeParse(raw);
  if (!parsed.success) return null;
  const ids = new Set(members.map((m) => m.agentId));
  const kept: { oldIdx: number; step: (typeof parsed.data.steps)[number] }[] = [];
  parsed.data.steps.forEach((step, oldIdx) => {
    if (ids.has(step.agentId)) kept.push({ oldIdx, step });
  });
  if (kept.length === 0) return null;
  const indexMap = new Map(kept.map((k, newIdx) => [k.oldIdx, newIdx]));

  return kept.map(({ step }, newIdx) => {
    let dependsOn: number[];
    if (Array.isArray(step.dependsOn)) {
      dependsOn = [
        ...new Set(
          step.dependsOn
            .map((old) => indexMap.get(old))
            .filter((idx): idx is number => idx !== undefined && idx >= 0 && idx < newIdx),
        ),
      ].sort((a, b) => a - b);
    } else {
      dependsOn = newIdx > 0 ? [newIdx - 1] : [];
    }
    const mappedTarget = typeof step.reviewTarget === "number" ? indexMap.get(step.reviewTarget) : undefined;
    const reviewTarget = mappedTarget !== undefined && mappedTarget >= 0 && mappedTarget < newIdx ? mappedTarget : null;
    return {
      title: step.title,
      instructions: step.instructions,
      agentId: step.agentId,
      dependsOn,
      reviewTarget,
    };
  });
}

/** Dependencias efectivas de un paso (null = legado lineal respecto al paso anterior). */
export function effectiveDependencies(position: number, dependsOn: number[] | null | undefined): number[] {
  if (Array.isArray(dependsOn)) {
    return [...new Set(dependsOn.filter((d) => Number.isInteger(d) && d >= 0 && d < position))].sort((a, b) => a - b);
  }
  return position > 0 ? [position - 1] : [];
}

/**
 * Pasos pendientes listos para lanzarse porque todas sus dependencias están `completed`.
 * Con `serial: true` (equipos con workspace de código compartido) devuelve como máximo 1 y espera si hay alguno corriendo.
 */
export function readySteps<T extends { position: number; status: string; dependsOn?: number[] | null }>(
  steps: readonly T[],
  opts: { serial?: boolean } = {},
): T[] {
  if (opts.serial && steps.some((s) => s.status === "running" || s.status === "awaiting_approval")) {
    return [];
  }
  const done = new Set(steps.filter((s) => s.status === "completed").map((s) => s.position));
  const ready = steps
    .filter((s) => s.status === "pending" && effectiveDependencies(s.position, s.dependsOn).every((dep) => done.has(dep)))
    .sort((a, b) => a.position - b.position);
  return opts.serial ? ready.slice(0, 1) : ready;
}

/**
 * Extrae una solicitud de corrección emitida por un revisor o tester:
 * `CAMBIOS_REQUERIDOS: <motivo>` o `CHANGES_REQUESTED: <motivo>`.
 */
export function parseReviewFeedback(output: string): string | null {
  const m = /^\s*(?:\*{0,2})(?:CAMBIOS_REQUERIDOS|CHANGES_REQUESTED)(?:\*{0,2})\s*:\s*(.+)$/im.exec(output);
  if (!m) return null;
  const reason = m[1].trim().replace(/^\*+\s*/, "").replace(/\s*\*+$/, "").trim();
  return reason ? reason.slice(0, 1500) : null;
}

/**
 * Dado un paso `targetPos` al que se devuelve trabajo desde `reviewerPos`, devuelve los pasos que deben volver
 * a `pending`: el propio `targetPos`, `reviewerPos` y cualquier paso posterior que dependa transitivamente de `targetPos`.
 */
export function stepsToResetForReview<T extends { id: string; position: number; dependsOn?: number[] | null }>(
  steps: readonly T[],
  targetPos: number,
  reviewerPos: number,
): T[] {
  const ordered = [...steps].sort((a, b) => a.position - b.position);
  const affected = new Set<number>([targetPos, reviewerPos]);
  for (const s of ordered) {
    if (s.position <= targetPos) continue;
    const deps = effectiveDependencies(s.position, s.dependsOn);
    if (deps.some((d) => affected.has(d))) affected.add(s.position);
  }
  return ordered.filter((s) => affected.has(s.position));
}

export function planPrompt(brief: string, members: Member[]): string {
  const list = members.map((m) => `- agentId: ${m.agentId} · ${m.name}${m.role ? ` (${m.role})` : ""}${m.skills?.length ? ` · skills: ${m.skills.join(", ")}` : ""}`).join("\n");
  return [
    "Eres el líder de un equipo. Reparte este encargo en pasos ordenados (máximo " + MAX_PLAN_STEPS + ").",
    "Cada paso lo hace UN miembro (usa su agentId exacto) y debe tener un título corto e instrucciones claras.",
    "Puedes indicar `dependsOn` (índices 0..n-1 de pasos previos que deben terminar antes). Pasos independientes con las mismas dependencias pueden ejecutarse en paralelo.",
    "Reparte la carga: da a cada paso el miembro cuyo rol y skills encajen mejor y separa en paralelo lo que no dependa entre sí.",
    "En pasos de revisión o pruebas que puedan pedir correcciones a un paso anterior, indica `reviewTarget` (índice 0-based del paso a corregir).",
    "",
    "Miembros:",
    list,
    "",
    "Encargo:",
    brief,
  ].join("\n");
}

export type DoneStep = { title: string; agentName: string; output: string };

/** Lo que recibe el agente de un paso: encargo, plan y trabajo previo. */
export function stepPrompt(o: {
  brief: string;
  plan: { title: string; agentName: string }[];
  previous: DoneStep[];
  index: number;
  title: string;
  instructions: string;
  canRequestChanges?: boolean;
}): string {
  const plan = o.plan.map((p, i) => `${i + 1}. ${p.title} — ${p.agentName}`).join("\n");
  const prev = o.previous.length
    ? o.previous.map((p, i) => `### Paso ${i + 1}: ${p.title} (${p.agentName})\n${p.output}`).join("\n\n")
    : "(eres el primero)";
  const reviewHint = o.canRequestChanges
    ? "Si encuentras errores graves o pruebas fallidas que deba corregir el compañero anterior, termina tu respuesta con una última línea exacta: `CAMBIOS_REQUERIDOS: <resumen breve y accionable>`. Si todo está bien, NO incluyas esa línea."
    : "";
  return [
    `Encargo del equipo:\n${o.brief}`,
    `Plan:\n${plan}`,
    `Trabajo de tus compañeros hasta ahora:\n${prev}`,
    `Tu paso (${o.index + 1}): ${o.title}\n${o.instructions}`,
    reviewHint,
    "Responde solo con el resultado de tu paso.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function summaryPrompt(brief: string, done: DoneStep[]): string {
  const body = done.map((d, i) => `### Paso ${i + 1}: ${d.title} (${d.agentName})\n${d.output}`).join("\n\n");
  return `Eres el líder del equipo. Resume para el cliente el resultado del encargo, de forma breve y útil.\n\nEncargo:\n${brief}\n\nTrabajo del equipo:\n${body}`;
}

/** Recorta un texto para eventos/vistas previas. */
export function preview(text: string, max = 160): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Lo último que se ha escrito (para seguir en vivo un texto que crece): "…final del texto". */
export function previewTail(text: string, max = 160): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `…${t.slice(t.length - (max - 1))}` : t;
}

/** Resumen corto de los datos con que se llama a una herramienta (el comando de bash, si lo hay). */
export function toolSummary(input: unknown, max = 140): string {
  if (input && typeof input === "object" && "command" in input && typeof (input as { command: unknown }).command === "string") {
    return preview((input as { command: string }).command, max);
  }
  try {
    return preview(JSON.stringify(input ?? {}), max);
  } catch {
    return "";
  }
}
