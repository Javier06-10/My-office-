/** Reglas puras del tope mensual de gasto (sin BD ni red): las comparten servidor, interfaz y tests. */

export const DEFAULT_ALERT_PERCENT = 80;
/** Topes máximos que se pueden fijar (evitan errores de tecleo y desbordes): 1.000.000 USD y 100.000 M de tokens. */
export const MAX_LIMIT_USD = 1_000_000;
export const MAX_LIMIT_TOKENS = 100_000_000_000;

export type BudgetState = "off" | "ok" | "warning" | "reached";

export type BudgetLimits = { limitMicros: number | null; tokenLimit: number | null; alertPercent: number };

/** Inicio del mes natural en UTC: el contador vuelve a cero ese día. */
export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function nextMonthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

/** `2026-12`: identifica el mes en los avisos ya enviados. */
export function monthKey(now: Date): string {
  return monthStart(now).toISOString().slice(0, 7);
}

/**
 * Estado del tope. Con dos límites (dinero y tokens) manda el que esté más cerca. Un límite de 0 bloquea todo
 * a propósito: sirve de interruptor para parar el gasto.
 */
export function evaluateBudget(limits: BudgetLimits, spent: { micros: number; tokens: number }): { state: BudgetState; percent: number } {
  const ratios: number[] = [];
  const ratio = (used: number, limit: number) => (limit <= 0 ? 1 : used / limit);
  if (limits.limitMicros !== null) ratios.push(ratio(spent.micros, limits.limitMicros));
  if (limits.tokenLimit !== null) ratios.push(ratio(spent.tokens, limits.tokenLimit));
  if (ratios.length === 0) return { state: "off", percent: 0 };
  const worst = Math.max(...ratios);
  const state: BudgetState = worst >= 1 ? "reached" : worst * 100 >= limits.alertPercent ? "warning" : "ok";
  // Hacia abajo: nunca se enseña "100 %" si aún queda margen.
  return { state, percent: Math.floor(worst * 100) };
}

/** Se lanza en lugar de llamar al modelo cuando la organización ha llegado a su tope del mes. */
export class BudgetExceededError extends Error {
  constructor() {
    super("Límite mensual de gasto alcanzado");
    this.name = "BudgetExceededError";
  }
}

/** Se lanza en lugar de llamar al modelo cuando una tarea ha llegado a su propio tope de gasto. */
export class TaskBudgetExceededError extends Error {
  constructor() {
    super("Tope de gasto de la tarea alcanzado");
    this.name = "TaskBudgetExceededError";
  }
}

/** Reconoce el error aunque el AI SDK lo haya envuelto (`cause`, `lastError`). */
export function isBudgetExceeded(err: unknown): boolean {
  return wraps(err, "BudgetExceededError");
}

export function isTaskBudgetExceeded(err: unknown): boolean {
  return wraps(err, "TaskBudgetExceededError");
}

function wraps(err: unknown, name: string): boolean {
  let cur: unknown = err;
  for (let i = 0; i < 5 && cur instanceof Error; i++) {
    if (cur.name === name) return true;
    cur = (cur as { lastError?: unknown }).lastError ?? cur.cause;
  }
  return false;
}
