import "server-only";
import { generateText, Output } from "ai";
import type { z } from "zod";
import type { task as taskTable } from "@/db/schema";
import { getLanguageModel } from "@/lib/providers";
import { callSettings } from "@/lib/providers/params";
import { listSkills } from "@/lib/skills";
import { isBudgetExceeded, isTaskBudgetExceeded } from "@/lib/usage/budget-rules";
import {
  deliveryPrompt,
  deliverySchema,
  planReviewPrompt,
  planReviewSchema,
  rescuePrompt,
  rescueSchema,
  sanitizeDelivery,
  sanitizePlanReview,
  sanitizeRescue,
  type DeliveryVerdict,
  type PlanVerdict,
  type RescueVerdict,
} from "./direction-rules";
import { teamLoads } from "./dispatch";
import type { DoneStep, Member, PlannedStep } from "./plan";
import { getPresident } from "./president";

/**
 * Las tres consultas a la Presidencia (plan, rescate y entrega). Aquí solo se pregunta y se depura la respuesta;
 * quien cambia el estado de la tarea es el orquestador. Devuelven null si no hay Presidencia o no respondió algo
 * utilizable: entonces decide el usuario, nunca se da por aprobado. Los topes de gasto sí se propagan.
 */
type TaskRow = typeof taskTable.$inferSelect;
export type President = NonNullable<Awaited<ReturnType<typeof getPresident>>>;

/** La Presidencia que dirige esta tarea, o null si no la dirige nadie. */
export async function directorOf(t: TaskRow): Promise<President | null> {
  return t.managed ? getPresident(t.organizationId) : null;
}

async function ask<S extends z.ZodType>(t: TaskRow, president: President, schema: S, prompt: string): Promise<z.infer<S> | null> {
  try {
    const { output } = await generateText({
      model: await getLanguageModel(t.organizationId, president, { source: "president", agentId: president.id, teamId: t.teamId, taskId: t.id, userId: t.createdBy }),
      instructions: president.systemPrompt || undefined,
      ...callSettings(president),
      prompt,
      output: Output.object({ schema }),
    });
    return output as z.infer<S>;
  } catch (err) {
    if (isBudgetExceeded(err) || isTaskBudgetExceeded(err)) throw err;
    console.error("[presidencia] no pudo decidir; queda en manos del usuario", { taskId: t.id, err });
    return null;
  }
}

/** El modelo demo no produce JSON: da el visto bueno para poder probar el circuito sin claves. */
const isDemo = (p: President) => p.provider === "demo";

export async function reviewPlan(t: TaskRow, president: President, members: Member[], plan: PlannedStep[]): Promise<PlanVerdict | null> {
  if (isDemo(president)) return { decision: "approve", reason: "Plan aprobado (modelo demo: no se ha evaluado).", acceptance: [], skills: [] };
  const [library, teams] = await Promise.all([listSkills(t.organizationId), teamLoads(t.organizationId)]);
  // Un solo nivel de reparto: una subtarea no se vuelve a dividir.
  const canSplit = !t.parentTaskId && teams.length > 1;
  const raw = await ask(t, president, planReviewSchema, planReviewPrompt({ title: t.title, brief: t.brief, teamId: t.teamId, members, plan, teams, library, canSplit }));
  return raw && sanitizePlanReview(raw, { members, teams, library, canSplit });
}

export async function planRescue(
  t: TaskRow,
  president: President,
  o: Omit<Parameters<typeof rescuePrompt>[0], "brief" | "acceptance" | "library">,
): Promise<RescueVerdict | null> {
  if (isDemo(president)) return { action: "retry", reason: "Se repite el paso (modelo demo).", agentId: null, instructions: "", skills: [] };
  const library = await listSkills(t.organizationId);
  const raw = await ask(t, president, rescueSchema, rescuePrompt({ ...o, brief: t.brief, acceptance: t.acceptance, library }));
  return raw && sanitizeRescue(raw, { members: o.members, library });
}

export async function reviewDelivery(
  t: TaskRow,
  president: President,
  o: { members: Member[]; done: DoneStep[]; result: string; changes: string[]; canReturn: boolean },
): Promise<DeliveryVerdict | null> {
  if (isDemo(president)) return { accepted: true, reason: "Entrega aceptada (modelo demo: no se ha evaluado).", steps: [] };
  const raw = await ask(t, president, deliverySchema, deliveryPrompt({ ...o, brief: t.brief, acceptance: t.acceptance }));
  return raw && sanitizeDelivery(raw, o.members);
}
