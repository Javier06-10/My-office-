import { z } from "zod";

/** Piezas puras del orquestador (sin BD ni red), para poder probarlas. */

export type Member = { agentId: string; name: string; role: string };
export type PlannedStep = { title: string; instructions: string; agentId: string };

export const MAX_PLAN_STEPS = 8;

/** Lo que se le pide al líder. Los ids deben ser de miembros del equipo. */
export const planSchema = z.object({
  steps: z
    .array(
      z.object({
        title: z.string().min(1).max(120),
        instructions: z.string().min(1).max(4000),
        agentId: z.string().min(1),
      }),
    )
    .min(1)
    .max(MAX_PLAN_STEPS),
});

/** Plan por defecto: un paso por miembro, en el orden del equipo. */
export function defaultPlan(members: Member[], brief: string): PlannedStep[] {
  return members.slice(0, MAX_PLAN_STEPS).map((m) => ({
    agentId: m.agentId,
    title: m.role && m.role !== m.name ? `${m.role}: ${m.name}` : m.name,
    instructions: `Haz tu parte del encargo${m.role ? ` como ${m.role}` : ""}:
${brief}`.slice(0, 4000),
  }));
}

/** Valida el plan del líder: descarta pasos asignados a agentes que no son del equipo. Null si no sirve. */
export function sanitizePlan(raw: unknown, members: Member[]): PlannedStep[] | null {
  const parsed = planSchema.safeParse(raw);
  if (!parsed.success) return null;
  const ids = new Set(members.map((m) => m.agentId));
  const steps = parsed.data.steps.filter((s) => ids.has(s.agentId));
  return steps.length ? steps : null;
}

export function planPrompt(brief: string, members: Member[]): string {
  const list = members.map((m) => `- agentId: ${m.agentId} · ${m.name}${m.role ? ` (${m.role})` : ""}`).join("\n");
  return [
    "Eres el líder de un equipo. Reparte este encargo en pasos ordenados (máximo " + MAX_PLAN_STEPS + ").",
    "Cada paso lo hace UN miembro (usa su agentId exacto) y debe tener un título corto e instrucciones claras.",
    "Los pasos se ejecutan en orden y cada uno ve el trabajo de los anteriores.",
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
}): string {
  const plan = o.plan.map((p, i) => `${i + 1}. ${p.title} — ${p.agentName}`).join("\n");
  const prev = o.previous.length
    ? o.previous.map((p, i) => `### Paso ${i + 1}: ${p.title} (${p.agentName})\n${p.output}`).join("\n\n")
    : "(eres el primero)";
  return [
    `Encargo del equipo:\n${o.brief}`,
    `Plan:\n${plan}`,
    `Trabajo de tus compañeros hasta ahora:\n${prev}`,
    `Tu paso (${o.index + 1}): ${o.title}\n${o.instructions}`,
    "Responde solo con el resultado de tu paso.",
  ].join("\n\n");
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
