import "server-only";
import { and, eq, gte, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { organizationBudget, task, usageLedger } from "@/db/schema";
import { serverEnv } from "@/env";
import { BudgetExceededError, TaskBudgetExceededError, DEFAULT_ALERT_PERCENT, evaluateBudget, monthKey, monthStart, nextMonthStart, type BudgetLimits, type BudgetState } from "./budget-rules";
import { formatUsdFromMicros, isPriced } from "./pricing";

/**
 * Tope mensual de gasto de una organización. Lo comprueba cada llamada a un modelo (ver `meter.ts`), así que
 * vale para chats, tareas, juntas y tareas programadas por igual. El gasto sale del libro de consumo: es una
 * ESTIMACIÓN con tarifas públicas, no la factura del proveedor.
 *
 * Alcance: se comprueba ANTES de cada llamada, de modo que se puede rebasar por lo que cuesten las llamadas
 * que ya estaban en marcha al llegar al tope.
 */
export type BudgetStatus = BudgetLimits & {
  state: BudgetState;
  percent: number;
  spentMicros: number;
  spentTokens: number;
  /** Modelos usados este mes sin tarifa conocida: cuentan en tokens, pero no en dólares. */
  unpricedModels: string[];
  resetsAt: Date;
};

async function limitsOf(organizationId: string): Promise<BudgetLimits | null> {
  const [row] = await db.select().from(organizationBudget).where(eq(organizationBudget.organizationId, organizationId)).limit(1);
  return row ? { limitMicros: row.monthlyLimitMicros, tokenLimit: row.monthlyTokenLimit, alertPercent: row.alertPercent } : null;
}

/** Gasto del mes en curso. El modelo demo no cuenta (no cuesta nada ni sale a la red). */
async function spentThisMonth(organizationId: string, now: Date) {
  const [row] = await db
    .select({
      micros: sql`coalesce(sum(${usageLedger.estimatedCostMicros}), 0)`.mapWith(Number),
      tokens: sql`coalesce(sum(${usageLedger.totalTokens}), 0)`.mapWith(Number),
    })
    .from(usageLedger)
    .where(and(eq(usageLedger.organizationId, organizationId), gte(usageLedger.createdAt, monthStart(now)), ne(usageLedger.provider, "demo")));
  return { micros: row?.micros ?? 0, tokens: row?.tokens ?? 0 };
}

export async function budgetStatus(organizationId: string, now: Date = new Date()): Promise<BudgetStatus> {
  const [limits, spent, used] = await Promise.all([
    limitsOf(organizationId),
    spentThisMonth(organizationId, now),
    db
      .selectDistinct({ provider: usageLedger.provider, model: usageLedger.model })
      .from(usageLedger)
      .where(and(eq(usageLedger.organizationId, organizationId), gte(usageLedger.createdAt, monthStart(now)))),
  ]);
  const effective = limits ?? { limitMicros: null, tokenLimit: null, alertPercent: DEFAULT_ALERT_PERCENT };
  return {
    ...effective,
    ...evaluateBudget(effective, spent),
    spentMicros: spent.micros,
    spentTokens: spent.tokens,
    unpricedModels: used.filter((u) => !isPriced(u.provider, u.model)).map((u) => `${u.provider}/${u.model}`),
    resetsAt: nextMonthStart(now),
  };
}

/** Estado mínimo para el aviso de la cabecera: sin límites, no consulta el gasto. */
export async function budgetAlert(organizationId: string, now: Date = new Date()): Promise<{ state: BudgetState; percent: number }> {
  const limits = await limitsOf(organizationId);
  if (!limits || (limits.limitMicros === null && limits.tokenLimit === null)) return { state: "off", percent: 0 };
  return evaluateBudget(limits, await spentThisMonth(organizationId, now));
}

/** Lanza `BudgetExceededError` si la organización ha llegado a su tope. Sin tope fijado, no hace nada. */
export async function assertWithinBudget(organizationId: string, now: Date = new Date()): Promise<void> {
  if ((await budgetAlert(organizationId, now)).state === "reached") throw new BudgetExceededError();
}

/**
 * Gasto y tope de una tarea. Las subtareas comparten el tope de su tarea principal: repartir el trabajo entre
 * equipos no multiplica el presupuesto.
 */
export async function taskBudget(taskId: string): Promise<{ rootId: string; spentMicros: number; limitMicros: number | null } | null> {
  const [t] = await db.select({ id: task.id, parentTaskId: task.parentTaskId }).from(task).where(eq(task.id, taskId)).limit(1);
  if (!t) return null;
  const rootId = t.parentTaskId ?? t.id;
  const [[root], [spent]] = await Promise.all([
    db.select({ budgetMicros: task.budgetMicros }).from(task).where(eq(task.id, rootId)).limit(1),
    db
      .select({ micros: sql`coalesce(sum(${usageLedger.estimatedCostMicros}), 0)`.mapWith(Number) })
      .from(usageLedger)
      .innerJoin(task, eq(task.id, usageLedger.taskId))
      .where(or(eq(task.id, rootId), eq(task.parentTaskId, rootId))),
  ]);
  return { rootId, spentMicros: spent?.micros ?? 0, limitMicros: root?.budgetMicros ?? null };
}

/** Lanza `TaskBudgetExceededError` si la tarea (con sus subtareas) ha llegado a su tope. */
export async function assertTaskBudget(taskId: string): Promise<void> {
  const b = await taskBudget(taskId);
  if (b && b.limitMicros !== null && b.spentMicros >= b.limitMicros) throw new TaskBudgetExceededError();
}

/** Fija (o quita, con `null`) los topes. Al cambiarlos se permite volver a avisar este mes. */
export async function saveBudget(organizationId: string, userId: string, limits: BudgetLimits): Promise<void> {
  const values = {
    monthlyLimitMicros: limits.limitMicros,
    monthlyTokenLimit: limits.tokenLimit,
    alertPercent: limits.alertPercent,
    lastAlert: null,
    updatedBy: userId,
    updatedAt: new Date(),
  };
  await db
    .insert(organizationBudget)
    .values({ organizationId, ...values })
    .onConflictDoUpdate({ target: organizationBudget.organizationId, set: values });
}

/**
 * Tras anotar un gasto: si se ha cruzado el porcentaje de aviso o el tope, manda el webhook `budget_alert`.
 * Una sola vez por mes y nivel (el UPDATE condicional decide quién avisa si coinciden varios). Nunca lanza.
 */
export async function alertIfNeeded(organizationId: string, now: Date = new Date()): Promise<"warning" | "reached" | null> {
  try {
    const { state, percent } = await budgetAlert(organizationId, now);
    if (state !== "warning" && state !== "reached") return null;
    const warning = `${monthKey(now)}:warning`;
    const reached = `${monthKey(now)}:reached`;
    const already = state === "warning" ? [warning, reached] : [reached];
    const claimed = await db
      .update(organizationBudget)
      .set({ lastAlert: state === "warning" ? warning : reached })
      .where(
        and(
          eq(organizationBudget.organizationId, organizationId),
          or(isNull(organizationBudget.lastAlert), notInArray(organizationBudget.lastAlert, already)),
        ),
      )
      .returning();
    if (claimed.length === 0) return null;
    const limit = claimed[0].monthlyLimitMicros;
    const of = limit === null ? "" : ` (${formatUsdFromMicros(limit)} al mes)`;
    // Import diferido: webhooks → mcp → … acabaría importando este módulo en círculo.
    const { notifyOrgEvent } = await import("@/lib/automation/webhooks");
    void notifyOrgEvent(organizationId, {
      type: "budget_alert",
      title: state === "reached" ? "Límite de gasto alcanzado" : `Gasto al ${percent} % del límite`,
      body:
        state === "reached"
          ? `Tus agentes están en pausa hasta que subas el límite${of} o empiece el mes que viene.`
          : `Tu organización ha usado el ${percent} % de su límite mensual${of}. Al llegar al 100 % los agentes se pausan.`,
      url: `${serverEnv().BETTER_AUTH_URL.replace(/\/$/, "")}/es/office/usage`,
    });
    return state;
  } catch (err) {
    console.error("[budget] no se pudo comprobar el aviso de gasto", { organizationId, err });
    return null;
  }
}
