import "server-only";
import { isAlwaysAskTool } from "@/lib/mcp/policy";
import { generateText, Output, type UIMessage } from "ai";
import { and, asc, eq, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { agent as agentTable, officeEvent, task as taskTable, taskStep, team as teamTable } from "@/db/schema";
import { REASONING_DETAIL } from "./details";
import { callSettings, isToolBlocked, parseParams, toolNeedsApproval } from "@/lib/providers/params";
import { approvalSecret, buildAgentToolkit } from "@/lib/agent-tools";
import { applyApprovals, pendingApprovalIds, type ApprovalDecision } from "@/lib/chat/approvals";
import { runAgentTurn, textOf } from "@/lib/chat/run-turn";
import { getLanguageModel } from "@/lib/providers";
import { enqueue, enqueueUnique } from "@/lib/queue";
import { effectiveSkills, lendSkills, lentSkills } from "@/lib/skills";
import { canTransition, isTerminal, type OfficeEventPayloads, type OfficeEventType, type TaskStatus } from "./events";
import {
  defaultPlan,
  fitSteps,
  MAX_REVIEW_ROUNDS,
  parseReviewFeedback,
  planPrompt,
  modelPlanSchema,
  preview,
  previewTail,
  readySteps,
  toolSummary,
  sanitizePlan,
  stepPrompt,
  stepsToResetForReview,
  summaryPrompt,
  type DoneStep,
  type Member,
  type PlannedStep,
} from "./plan";
import { teamMembers } from "./teams";
import { directorOf, planRescue, reviewDelivery, reviewPlan, type President } from "./direction";
import { appendSteps, MAX_INTERVENTIONS, type PlanVerdict } from "./direction-rules";
import { dispatchTeam } from "./dispatch";
import { getPresident } from "./president";
import { connectGitHubMcp, githubMcpInstructions, type GitHubMcp } from "@/lib/github/mcp";
import { captureWorkspace, openTaskPullRequest, prepareWorkspace, taskChanges, type PreparedWorkspace } from "@/lib/workspace";
import { assertWithinBudget } from "@/lib/usage/budget";
import { isBudgetExceeded, isTaskBudgetExceeded } from "@/lib/usage/budget-rules";
import { notifyOrgEvent, taskUrl } from "@/lib/automation/webhooks";

/**
 * Orquestador de tareas de equipo. Cada fase es un trabajo de la cola (`task.plan`, `task.step`,
 * `task.finalize`) para que una tarea larga no dependa de una petición HTTP y sobreviva a reinicios.
 * Si el equipo está «dirigido por la Presidencia», ella sustituye al usuario en las decisiones de trabajo (plan,
 * pasos que fallan, entrega) con un máximo de correcciones; los permisos de herramientas y el PR no cambian.
 * Contrato de estados y eventos: src/lib/office/events.ts y docs/eventos.md.
 */

type TaskRow = typeof taskTable.$inferSelect;

/** Pasos en curso en este proceso (para cancelar). Una tarea puede tener varios a la vez. */
const running = new Map<string, { taskId: string; controller: AbortController }>();
/** Estados en los que los pasos avanzan: que uno espere permiso no detiene a los que van en paralelo. */
const isWorking = (status: string) => status === "running" || status === "awaiting_approval";
const jobOf = (t: Pick<TaskRow, "priority" | "organizationId">) => ({ priority: t.priority, organizationId: t.organizationId });
/** Espera antes de volver a intentar un paso cuyo agente está ocupado en otro. */
const BUSY_RETRY_MS = 5000;
/** Tope máximo que se puede fijar a una tarea (1.000 USD). */
export const MAX_TASK_BUDGET_MICROS = 1_000_000_000;

async function emit<T extends OfficeEventType>(
  t: Pick<TaskRow, "id" | "organizationId">,
  type: T,
  payload: OfficeEventPayloads[T],
  agentId: string | null = null,
) {
  await db.insert(officeEvent).values({ organizationId: t.organizationId, taskId: t.id, agentId, type, payload });
}

/** Cambia el estado solo si la transición es válida y nadie lo cambió antes (p. ej. una cancelación). */
async function transition(t: TaskRow, to: TaskStatus, extra: Partial<TaskRow> = {}, auto = false): Promise<boolean> {
  if (!canTransition(t.status as TaskStatus, to)) return false;
  const updated = await db
    .update(taskTable)
    .set({ ...extra, status: to, updatedAt: new Date() })
    .where(and(eq(taskTable.id, t.id), eq(taskTable.status, t.status)))
    .returning();
  if (updated.length === 0) return false;
  t.status = to;
  await emit(t, "task.status", auto ? { status: to, teamId: t.teamId, auto } : { status: to, teamId: t.teamId });
  return true;
}

async function loadTask(taskId: string) {
  const [t] = await db.select().from(taskTable).where(eq(taskTable.id, taskId)).limit(1);
  return t ?? null;
}

async function loadAgent(organizationId: string, agentId: string | null) {
  if (!agentId) return null;
  const [a] = await db
    .select()
    .from(agentTable)
    .where(and(eq(agentTable.organizationId, organizationId), eq(agentTable.id, agentId)))
    .limit(1);
  return a ?? null;
}

/** Mensaje de error para la UI: sin detalles internos del proveedor. */
function publicError(err: unknown): string {
  if (isTaskBudgetExceeded(err)) return "La tarea llegó a su tope de gasto. Amplíalo para continuar: se conserva lo ya hecho.";
  if (isBudgetExceeded(err)) return "Se alcanzó el límite mensual de gasto. Súbelo en Consumo y reintenta: se conserva lo ya hecho.";
  const msg = err instanceof Error ? err.message : String(err);
  if (/credential|clave/i.test(msg)) return "Falta la clave del proveedor de algún agente.";
  return "Un agente falló al ejecutar su parte. Revisa su configuración (proveedor, modelo, herramientas).";
}

/** Para la tarea: si la dirige la Presidencia (o llegó a su tope) queda a la espera del usuario; si no, falla. */
async function stopTask(t: TaskRow, err: unknown, agentId: string | null = null) {
  console.error("[orquestador] tarea detenida", { taskId: t.id, err });
  if (agentId) await emit(t, "agent.state", { state: "error" }, agentId);
  const message = publicError(err);
  if (t.managed || isTaskBudgetExceeded(err)) return pauseTask(t, isTaskBudgetExceeded(err) ? "budget" : "stuck", message);
  if (await transition(t, "failed", { error: message })) {
    void notifyOrgEvent(t.organizationId, {
      type: "task_failed",
      title: `Tarea fallida · ${t.title}`,
      body: message,
      url: taskUrl(t.teamId, t.id),
      taskId: t.id,
    });
    await freeSlot(t);
  }
}

export type PauseReason = "budget" | "stuck" | "delivery";

/** Deja la tarea en manos del usuario, con el motivo. */
async function pauseTask(t: TaskRow, reason: PauseReason, message: string, extra: Partial<TaskRow> = {}) {
  if (!(await transition(t, "needs_attention", { ...extra, error: message, pauseReason: reason }))) return;
  void notifyOrgEvent(t.organizationId, {
    type: "approval_needed",
    title: `Necesita tu atención · ${t.title}`,
    body: message,
    url: taskUrl(t.teamId, t.id),
    taskId: t.id,
  });
  await freeSlot(t);
}

/** La tarea dejó de trabajar: entra la siguiente en cola y, si era una subtarea, avanzan sus hermanas o la principal. */
async function freeSlot(t: TaskRow) {
  try {
    await dispatchTeam(t.teamId);
    if (!t.parentTaskId || !isTerminal(t.status as TaskStatus)) return;
    const siblings = await db.select({ teamId: taskTable.teamId, status: taskTable.status }).from(taskTable).where(eq(taskTable.parentTaskId, t.parentTaskId));
    if (siblings.every((s) => isTerminal(s.status as TaskStatus))) await enqueueUnique("task.finalize", { taskId: t.parentTaskId }, jobOf(t));
    else for (const teamId of new Set(siblings.filter((s) => s.status === "queued").map((s) => s.teamId))) await dispatchTeam(teamId);
  } catch (err) {
    // El worker vuelve a repartir la cola cada 30 s.
    console.error("[orquestador] no se pudo dar el turno a la siguiente tarea", { taskId: t.id, err });
  }
}

/** Encola lo que ya se puede hacer; si no queda nada, cierra la tarea. */
async function scheduleReady(t: TaskRow, fromAgentId: string | null = null) {
  const [team] = await db.select({ workspace: teamTable.workspace }).from(teamTable).where(eq(teamTable.id, t.teamId)).limit(1);
  const steps = await db.select().from(taskStep).where(eq(taskStep.taskId, t.id)).orderBy(asc(taskStep.position));
  const next = readySteps(steps, { serial: Boolean(team?.workspace) });
  for (const s of next) {
    const added = await enqueueUnique("task.step", { stepId: s.id }, jobOf(t));
    if (added && fromAgentId && s.agentId) await emit(t, "handoff", { fromAgentId, toAgentId: s.agentId, stepId: s.id }, fromAgentId);
  }
  if (next.length === 0 && steps.every((s) => s.status === "completed" || s.status === "skipped")) {
    await enqueueUnique("task.finalize", { taskId: t.id }, jobOf(t));
  }
}

async function loadMembers(t: TaskRow): Promise<Member[]> {
  return Promise.all(
    (await teamMembers(t.organizationId, t.teamId)).map(async (m) => ({
      agentId: m.agentId,
      name: m.name,
      role: m.role,
      skills: (await effectiveSkills(t.organizationId, m.agentId, t.id)).map((s) => s.name),
    })),
  );
}

// ---------------------------------------------------------------------------------------------------------
// API para las acciones del usuario
// ---------------------------------------------------------------------------------------------------------

/**
 * Encarga una tarea: empieza ya si el equipo tiene hueco o espera en cola por prioridad.
 * Lanza `BudgetExceededError` si la organización está en su tope de gasto: no se crea una tarea que no puede avanzar.
 */
export async function createTask(
  organizationId: string,
  teamId: string,
  userId: string | null,
  title: string,
  brief: string,
  o: { priority?: number } = {},
) {
  await assertWithinBudget(organizationId);
  const [team] = await db
    .select({ presidentManaged: teamTable.presidentManaged, taskBudgetMicros: teamTable.taskBudgetMicros })
    .from(teamTable)
    .where(and(eq(teamTable.id, teamId), eq(teamTable.organizationId, organizationId)))
    .limit(1);
  if (!team) throw new Error("Equipo no válido");
  const managed = team.presidentManaged && (await getPresident(organizationId)) !== null;
  const id = crypto.randomUUID();
  await db.insert(taskTable).values({
    id,
    organizationId,
    teamId,
    createdBy: userId,
    title,
    brief,
    status: "queued",
    managed,
    priority: o.priority ?? 1,
    budgetMicros: team.taskBudgetMicros,
  });
  const started = await dispatchTeam(teamId);
  if (!started.includes(id)) await emit({ id, organizationId }, "task.status", { status: "queued", teamId });
  return id;
}

/** `auto`: lo aprobó el propio equipo o la Presidencia; la oficina mantiene la reunión visible un rato. */
export async function approvePlan(organizationId: string, taskId: string, auto = false): Promise<boolean> {
  const t = await loadTask(taskId);
  if (!t || t.organizationId !== organizationId || t.status !== "awaiting_plan_approval") return false;
  if (!(await transition(t, "running", {}, auto))) return false;
  await scheduleReady(t);
  return true;
}

/** Edita los pasos de un plan antes de aprobarlo (solo en `awaiting_plan_approval` y con miembros del equipo). */
export async function updateTaskPlan(
  organizationId: string,
  taskId: string,
  steps: { title: string; instructions: string; agentId: string; dependsOn?: number[]; reviewTarget?: number | null }[],
): Promise<boolean> {
  const t = await loadTask(taskId);
  if (!t || t.organizationId !== organizationId || t.status !== "awaiting_plan_approval") return false;
  const members: Member[] = (await teamMembers(organizationId, t.teamId)).map((m) => ({
    agentId: m.agentId,
    name: m.name,
    role: m.role,
  }));
  const clean = sanitizePlan({ steps }, members);
  if (!clean || clean.length !== steps.length) return false;

  const saved = await db.transaction(async (tx) => {
    const [fresh] = await tx
      .select({ status: taskTable.status })
      .from(taskTable)
      .where(and(eq(taskTable.id, t.id), eq(taskTable.organizationId, organizationId)))
      .limit(1);
    if (!fresh || fresh.status !== "awaiting_plan_approval") return false;
    await tx.delete(taskStep).where(eq(taskStep.taskId, t.id));
    await tx.insert(taskStep).values(
      clean.map((s, i) => ({
        id: crypto.randomUUID(),
        taskId: t.id,
        position: i,
        agentId: s.agentId,
        title: s.title,
        instructions: s.instructions,
        dependsOn: s.dependsOn ?? (i > 0 ? [i - 1] : []),
        reviewTarget: s.reviewTarget ?? null,
      })),
    );
    await tx.update(taskTable).set({ updatedAt: new Date() }).where(eq(taskTable.id, t.id));
    return true;
  });
  return saved;
}

/**
 * Reanuda una tarea detenida (fallida o a la espera del usuario) conservando los pasos completados y los archivos
 * del espacio de trabajo. `note` corrige el rumbo; `extraBudgetMicros` amplía el tope de la tarea. Una entrega que
 * la Presidencia no aceptó vuelve al equipo con su motivo y la nota.
 */
export async function retryTaskFromFailedStep(organizationId: string, taskId: string, note = "", extraBudgetMicros = 0): Promise<boolean> {
  const t = await loadTask(taskId);
  if (!t || t.organizationId !== organizationId || (t.status !== "failed" && t.status !== "needs_attention")) return false;
  if (extraBudgetMicros > 0) {
    await db
      .update(taskTable)
      .set({ budgetMicros: sql`least(${taskTable.budgetMicros}::bigint + ${extraBudgetMicros}, ${MAX_TASK_BUDGET_MICROS})::int` })
      .where(and(eq(taskTable.id, t.parentTaskId ?? t.id), isNotNull(taskTable.budgetMicros)));
  }
  const steps = await db.select().from(taskStep).where(eq(taskStep.taskId, t.id)).orderBy(asc(taskStep.position));
  const [child] = await db.select({ id: taskTable.id }).from(taskTable).where(eq(taskTable.parentTaskId, t.id)).limit(1);
  const extra = note.trim();
  const reset = { error: null, pauseReason: null, interventions: 0 };
  const wasDelivery = t.pauseReason === "delivery";
  const why = t.error ?? "";

  if (steps.length === 0 && !child) {
    // Se detuvo antes de tener plan: se planifica de nuevo.
    if (!(await transition(t, "planning", { ...reset, ...(extra ? { brief: `${t.brief}\n\nNota del usuario:\n${extra}` } : {}) }))) return false;
    await enqueue("task.plan", { taskId: t.id }, jobOf(t));
  } else {
    if (!(await transition(t, "running", reset))) return false;
    const targets = steps.filter((s) => s.status === "failed");
    if (targets.length === 0 && !wasDelivery) targets.push(...steps.filter((s) => s.status === "pending").slice(0, 1));
    for (const s of targets) {
      const instructions = extra ? `${s.instructions}\n\nNota del usuario para este reintento:\n${extra}`.slice(0, 6000) : s.instructions;
      await db
        .update(taskStep)
        .set({ status: "pending", output: null, messages: null, startedAt: null, finishedAt: null, instructions })
        .where(eq(taskStep.id, s.id));
      await emit(t, "step.status", { stepId: s.id, status: "pending" });
    }
    if (wasDelivery) await addFixSteps(t, steps, [], [why, extra ? `Indicación del usuario: ${extra}` : ""].filter(Boolean).join("\n"));
    await scheduleReady(t);
  }
  // El tope es común a todo el reparto: al ampliarlo se reanudan las demás partes que esperaban por lo mismo.
  if (extraBudgetMicros > 0) {
    const rootId = t.parentTaskId ?? t.id;
    const others = await db
      .select({ id: taskTable.id })
      .from(taskTable)
      .where(and(or(eq(taskTable.id, rootId), eq(taskTable.parentTaskId, rootId)), ne(taskTable.id, t.id), eq(taskTable.pauseReason, "budget"), eq(taskTable.status, "needs_attention")));
    for (const o of others) await retryTaskFromFailedStep(organizationId, o.id);
  }
  return true;
}

/** El usuario da por buena una entrega que la Presidencia no aceptó (o no pudo revisar). */
export async function acceptDelivery(organizationId: string, taskId: string): Promise<boolean> {
  const t = await loadTask(taskId);
  if (!t || t.organizationId !== organizationId || t.status !== "needs_attention" || t.pauseReason !== "delivery") return false;
  return completeTask(t, t.result ?? "");
}

export async function cancelTask(organizationId: string, taskId: string): Promise<boolean> {
  const t = await loadTask(taskId);
  if (!t || t.organizationId !== organizationId) return false;
  if (!(await transition(t, "cancelled"))) return false;
  for (const r of running.values()) if (r.taskId === t.id) r.controller.abort();
  await db
    .update(taskStep)
    .set({ status: "skipped" })
    .where(and(eq(taskStep.taskId, t.id), inArray(taskStep.status, ["pending", "awaiting_approval"])));
  const children = await db.select({ id: taskTable.id }).from(taskTable).where(eq(taskTable.parentTaskId, t.id));
  for (const c of children) await cancelTask(organizationId, c.id);
  await freeSlot(t);
  return true;
}

/** Respuesta a las aprobaciones de un paso: se aplican sobre la copia guardada y se reanuda en la cola. */
export async function resolveStepApprovals(
  organizationId: string,
  stepId: string,
  decisions: ApprovalDecision[],
): Promise<"ok" | "not_found" | "invalid"> {
  const [step] = await db.select().from(taskStep).where(eq(taskStep.id, stepId)).limit(1);
  if (!step) return "not_found";
  const t = await loadTask(step.taskId);
  if (!t || t.organizationId !== organizationId) return "not_found";
  if (step.status !== "awaiting_approval" || !isWorking(t.status)) return "invalid";

  const messages = (step.messages ?? []) as UIMessage[];
  const last = messages.at(-1);
  if (!last) return "invalid";
  const applied = applyApprovals(last, decisions);
  if (!applied.ok) return "invalid";

  // Vuelve a `pending` con su conversación guardada: el worker lo reclama como a cualquier otro paso.
  const updated = await db
    .update(taskStep)
    .set({ status: "pending", messages: [...messages.slice(0, -1), applied.message] })
    .where(and(eq(taskStep.id, step.id), eq(taskStep.status, "awaiting_approval")))
    .returning();
  if (updated.length === 0) return "invalid";
  await emit(t, "step.status", { stepId: step.id, status: "pending" });
  // Si otro paso en paralelo sigue esperando permiso, la tarea continúa en `awaiting_approval`.
  const [waiting] = await db
    .select({ id: taskStep.id })
    .from(taskStep)
    .where(and(eq(taskStep.taskId, t.id), eq(taskStep.status, "awaiting_approval")))
    .limit(1);
  if (!waiting) await transition(t, "running");
  await enqueue("task.step", { stepId: step.id }, jobOf(t));
  return "ok";
}

// ---------------------------------------------------------------------------------------------------------
// Trabajos de la cola
// ---------------------------------------------------------------------------------------------------------

export async function handlePlan(taskId: string) {
  const t = await loadTask(taskId);
  if (!t || t.status !== "planning") return;
  try {
    await planTask(t);
  } catch (err) {
    await stopTask(t, err);
  }
}

async function planTask(t: TaskRow) {
  const [team] = await db.select().from(teamTable).where(eq(teamTable.id, t.teamId)).limit(1);
  const members = await loadMembers(t);
  if (!team || members.length === 0) throw new Error("El equipo no tiene miembros");
  const lead = (await loadAgent(t.organizationId, team.leadAgentId)) ?? (await loadAgent(t.organizationId, members[0].agentId));

  let steps = defaultPlan(members, t.brief);
  if (lead && lead.provider !== "demo") {
    // El modelo demo no sabe producir JSON: con él se usa el plan por defecto.
    await emit(t, "agent.state", { state: "thinking", detail: "plan" }, lead.id);
    try {
      const { output } = await generateText({
        model: await getLanguageModel(t.organizationId, lead, { source: "task_plan", agentId: lead.id, teamId: t.teamId, taskId: t.id, userId: t.createdBy }),
        instructions: lead.systemPrompt || undefined,
        ...callSettings(lead),
        prompt: planPrompt(t.brief, members),
        output: Output.object({ schema: modelPlanSchema }),
      });
      steps = sanitizePlan({ steps: fitSteps(output.steps) }, members) ?? steps;
    } catch (err) {
      if (isBudgetExceeded(err) || isTaskBudgetExceeded(err)) throw err;
      console.error("[orquestador] el líder no pudo planificar; se usa el plan por defecto", { taskId: t.id, err });
    } finally {
      await emit(t, "agent.state", { state: "idle" }, lead.id);
    }
  }

  const president = await directorOf(t);
  const verdict = president ? await asPresident(t, president, () => reviewPlan(t, president, members, steps)) : null;
  if (president && verdict?.decision === "split") return splitTask(t, president, verdict);
  if (verdict?.decision === "revise") steps = verdict.steps;
  if (verdict) await lendSkills(t.organizationId, t.id, verdict.skills);

  await db.transaction(async (tx) => {
    // Si el worker murió a mitad de planificar, el trabajo se repite: no se duplican pasos.
    await tx.delete(taskStep).where(eq(taskStep.taskId, t.id));
    await tx.insert(taskStep).values(
      steps.map((s, i) => ({
        id: crypto.randomUUID(),
        taskId: t.id,
        position: i,
        agentId: s.agentId,
        title: s.title,
        instructions: s.instructions,
        dependsOn: s.dependsOn ?? (i > 0 ? [i - 1] : []),
        reviewTarget: s.reviewTarget ?? null,
      })),
    );
  });
  if (!(await transition(t, "awaiting_plan_approval", verdict ? { acceptance: verdict.acceptance } : {}))) return;
  if (president && verdict) {
    await emit(t, "president.decision", { action: verdict.decision === "revise" ? "revised" : "approved", reason: verdict.reason, skills: verdict.skills }, president.id);
  }
  // Con el visto bueno de la Presidencia, o en modo autónomo, no se espera a que el usuario apruebe el plan.
  if (verdict || team.autonomous) {
    await approvePlan(t.organizationId, t.id, true);
  } else {
    void notifyOrgEvent(t.organizationId, {
      type: "approval_needed",
      title: `Plan listo para aprobar · ${t.title}`,
      body: `El equipo «${team.name}» propuso un plan de ${steps.length} pasos y espera tu aprobación.`,
      url: taskUrl(t.teamId, t.id),
      taskId: t.id,
      teamName: team.name,
    });
    await freeSlot(t);
  }
}

/** Muestra a la Presidencia pensando mientras decide. */
async function asPresident<T>(t: TaskRow, president: President, decide: () => Promise<T>): Promise<T> {
  await emit(t, "agent.state", { state: "thinking" }, president.id);
  try {
    return await decide();
  } finally {
    await emit(t, "agent.state", { state: "idle" }, president.id);
  }
}

/** Reparte la tarea en subtareas de varios equipos; la principal espera y une los resultados en `handleFinalize`. */
async function splitTask(t: TaskRow, president: President, verdict: Extract<PlanVerdict, { decision: "split" }>) {
  const ids = verdict.subtasks.map(() => crypto.randomUUID());
  const created = await db.transaction(async (tx) => {
    const [ok] = await tx
      .update(taskTable)
      .set({ status: "running", acceptance: verdict.acceptance, updatedAt: new Date() })
      .where(and(eq(taskTable.id, t.id), eq(taskTable.status, "planning")))
      .returning();
    if (!ok) return false; // cancelada mientras se decidía
    await tx.insert(taskTable).values(
      verdict.subtasks.map((s, i) => ({
        id: ids[i],
        organizationId: t.organizationId,
        teamId: s.teamId,
        createdBy: t.createdBy,
        title: s.title,
        brief: s.brief,
        status: "queued",
        managed: true,
        priority: t.priority,
        parentTaskId: t.id,
        dependsOnTaskIds: s.dependsOn.map((d) => ids[d]),
      })),
    );
    return true;
  });
  if (!created) return;
  t.status = "running";
  await emit(t, "task.status", { status: "running", teamId: t.teamId, auto: true });
  await emit(t, "president.decision", { action: "split", reason: verdict.reason, skills: verdict.skills }, president.id);
  // Se prestan a todas: cada agente carga solo las que le sirven.
  for (const id of ids) await lendSkills(t.organizationId, id, verdict.skills);
  const started = new Set<string>();
  // El equipo original va incluido: la tarea principal acaba de dejarle el sitio libre.
  for (const teamId of new Set([t.teamId, ...verdict.subtasks.map((s) => s.teamId)])) for (const id of await dispatchTeam(teamId)) started.add(id);
  for (const [i, id] of ids.entries()) {
    if (!started.has(id)) await emit({ id, organizationId: t.organizationId }, "task.status", { status: "queued", teamId: verdict.subtasks[i].teamId });
  }
}

/** Reclama un paso pendiente. Un agente hace un solo paso a la vez, aunque esté en varios equipos o tareas. */
async function claimStep(stepId: string, agentId: string): Promise<"ok" | "busy" | "taken"> {
  return db.transaction(async (tx) => {
    // El candado sobre el agente ordena a dos workers que quieran darle trabajo a la vez.
    await tx.select({ id: agentTable.id }).from(agentTable).where(eq(agentTable.id, agentId)).for("update");
    const [busy] = await tx
      .select({ id: taskStep.id })
      .from(taskStep)
      .innerJoin(taskTable, eq(taskTable.id, taskStep.taskId))
      .where(
        and(
          eq(taskStep.agentId, agentId),
          eq(taskStep.status, "running"),
          ne(taskStep.id, stepId),
          inArray(taskTable.status, ["running", "awaiting_approval", "needs_attention"]),
        ),
      )
      .limit(1);
    if (busy) return "busy";
    const claimed = await tx
      .update(taskStep)
      .set({ status: "running", startedAt: new Date() })
      .where(and(eq(taskStep.id, stepId), eq(taskStep.status, "pending")))
      .returning();
    return claimed.length ? "ok" : "taken";
  });
}

/** Un paso falló: lo intenta arreglar la Presidencia si dirige la tarea y le quedan intentos; si no, se para. */
async function failStep(taskId: string, stepId: string, err: unknown, agentId: string | null) {
  const t = await loadTask(taskId);
  if (!t) return;
  const cancelled = t.status === "cancelled";
  await db
    .update(taskStep)
    .set({ status: cancelled ? "skipped" : "failed", finishedAt: new Date() })
    .where(eq(taskStep.id, stepId));
  if (cancelled) return;
  await emit(t, "step.status", { stepId, status: "failed" });
  const noMoney = isBudgetExceeded(err) || isTaskBudgetExceeded(err);
  if (!noMoney && isWorking(t.status) && t.interventions < MAX_INTERVENTIONS && (await directorOf(t))) {
    console.error("[orquestador] paso fallido; lo revisa la Presidencia", { taskId, stepId, err });
    if (agentId) await emit(t, "agent.state", { state: "error" }, agentId);
    // Los errores del AI SDK (AI_*) son del proveedor y ayudan a decidir; de los demás no se dan detalles internos.
    const detail = err instanceof Error && err.name.startsWith("AI_") ? ` (${err.message.slice(0, 300)})` : "";
    await enqueue("task.rescue", { taskId, stepId, error: publicError(err) + detail }, jobOf(t));
    return;
  }
  await stopTask(t, err, agentId);
}

/** La Presidencia decide qué hacer con un paso fallido: repetirlo (quizá con otro agente), rehacer el resto o parar. */
export async function handleRescue(taskId: string, stepId: string, error: string) {
  const t = await loadTask(taskId);
  if (!t || !isWorking(t.status)) return;
  const steps = await db.select().from(taskStep).where(eq(taskStep.taskId, t.id)).orderBy(asc(taskStep.position));
  const step = steps.find((s) => s.id === stepId);
  if (!step || step.status !== "failed") return; // otro rescate ya cambió el plan
  const president = await directorOf(t);
  if (!president || t.interventions >= MAX_INTERVENTIONS) return pauseTask(t, "stuck", error);
  try {
    const members = await loadMembers(t);
    const nameOf = (id: string | null) => members.find((m) => m.agentId === id)?.name ?? "—";
    const verdict = await asPresident(t, president, () =>
      planRescue(t, president, {
        members,
        failed: { title: step.title, instructions: step.instructions, agentName: nameOf(step.agentId), output: step.output ?? "" },
        error,
        done: steps.filter((s) => s.status === "completed").map((s) => ({ title: s.title, agentName: nameOf(s.agentId), output: s.output ?? "" })),
        pending: steps.filter((s) => s.status === "pending").map((s) => `${s.title} (${nameOf(s.agentId)})`),
        attemptsLeft: MAX_INTERVENTIONS - t.interventions,
      }),
    );
    if (!verdict) return await pauseTask(t, "stuck", error);
    // Pudo cancelarse mientras decidía.
    const [current] = await db
      .update(taskTable)
      .set({ interventions: sql`${taskTable.interventions} + 1`, updatedAt: new Date() })
      .where(and(eq(taskTable.id, t.id), inArray(taskTable.status, ["running", "awaiting_approval"])))
      .returning();
    if (!current) return;
    await lendSkills(t.organizationId, t.id, verdict.skills);
    const action = verdict.action === "stop" ? "stopped" : verdict.action === "replan" ? "replanned" : "retried";
    await emit(t, "president.decision", { action, reason: verdict.reason, skills: verdict.skills }, president.id);

    if (verdict.action === "stop") return await pauseTask(current, "stuck", verdict.reason);
    if (verdict.action === "replan") {
      const dropped = steps.filter((s) => s.status === "failed" || s.status === "pending").map((s) => s.id);
      await db.transaction(async (tx) => {
        await tx.delete(taskStep).where(inArray(taskStep.id, dropped));
        const kept = await tx.select({ position: taskStep.position }).from(taskStep).where(eq(taskStep.taskId, t.id));
        await tx.insert(taskStep).values(appendSteps(kept, verdict.steps).map((s) => ({ ...s, id: crypto.randomUUID(), taskId: t.id })));
      });
      return await scheduleReady(current);
    }
    await db
      .update(taskStep)
      .set({
        status: "pending",
        output: null,
        messages: null,
        startedAt: null,
        finishedAt: null,
        agentId: verdict.agentId ?? step.agentId,
        instructions: verdict.instructions ? `${step.instructions}\n\nCorrección de la Presidencia:\n${verdict.instructions}`.slice(0, 6000) : step.instructions,
      })
      .where(eq(taskStep.id, step.id));
    await emit(t, "step.status", { stepId: step.id, status: "pending" });
    await enqueue("task.step", { stepId: step.id }, jobOf(t));
  } catch (err) {
    await stopTask((await loadTask(t.id)) ?? t, err);
  }
}

/** `attempts` > 1: el proceso que lo ejecutaba murió. No se repite a ciegas (pudo tener efectos): cuenta como fallo. */
export async function handleStep(stepId: string, attempts = 1) {
  const [step] = await db.select().from(taskStep).where(eq(taskStep.id, stepId)).limit(1);
  if (!step) return;
  if (step.status === "running" && attempts > 1) return failStep(step.taskId, step.id, new Error("Ejecución interrumpida"), step.agentId);
  if (step.status !== "pending") return;
  const t = await loadTask(step.taskId);
  if (!t || !isWorking(t.status)) return;
  const agent = await loadAgent(t.organizationId, step.agentId);
  if (!agent) return failStep(t.id, step.id, new Error("El agente del paso ya no existe"), null);

  const claim = await claimStep(step.id, agent.id);
  if (claim === "taken") return;
  if (claim === "busy") return enqueue("task.step", { stepId: step.id }, { ...jobOf(t), delayMs: BUSY_RETRY_MS });
  try {
    await runStep(t, step, agent);
  } catch (err) {
    await failStep(t.id, step.id, err, agent.id);
  }
}

async function runStep(t: TaskRow, step: typeof taskStep.$inferSelect, agent: typeof agentTable.$inferSelect) {
  const all = await db.select().from(taskStep).where(eq(taskStep.taskId, t.id)).orderBy(asc(taskStep.position));
  const agents = await db
    .select({ id: agentTable.id, name: agentTable.name })
    .from(agentTable)
    .where(eq(agentTable.organizationId, t.organizationId));
  const nameOf = (id: string | null) => agents.find((a) => a.id === id)?.name ?? "—";

  // Reanudación tras aprobación: se continúa la conversación guardada del paso.
  const resuming = Array.isArray(step.messages) && (step.messages as UIMessage[]).length > 0;
  const canRequestChanges = step.reviewTarget !== null && step.reviewRounds < MAX_REVIEW_ROUNDS;
  const history: UIMessage[] = resuming
    ? (step.messages as UIMessage[])
    : [
        {
          id: `step-${step.id}`,
          role: "user",
          parts: [
            {
              type: "text",
              text: stepPrompt({
                brief: t.brief,
                plan: all.map((s) => ({ title: s.title, agentName: nameOf(s.agentId) })),
                previous: all
                  .filter((s) => s.position < step.position && s.status === "completed")
                  .map((s) => ({ title: s.title, agentName: nameOf(s.agentId), output: s.output ?? "" })),
                index: step.position,
                title: step.title,
                instructions: step.instructions,
                canRequestChanges,
              }),
            },
          ],
        },
      ];

  await emit(t, "step.status", { stepId: step.id, status: "running" });
  await emit(t, "agent.state", { state: "thinking" }, agent.id);

  const controller = new AbortController();
  running.set(step.id, { taskId: t.id, controller });
  // Cancelación multi-proceso: si el usuario cancela desde la web mientras corre un worker aparte, abortamos el turno.
  const cancelWatch = setInterval(() => {
    if (controller.signal.aborted) return;
    void db
      .select({ status: taskTable.status })
      .from(taskTable)
      .where(eq(taskTable.id, t.id))
      .limit(1)
      .then(([row]) => {
        if (!row || row.status === "cancelled") controller.abort();
      })
      .catch(() => {});
  }, 3000);
  cancelWatch.unref?.();
  const [team] = await db.select().from(teamTable).where(eq(teamTable.id, t.teamId)).limit(1);
  let ws: PreparedWorkspace | null = null;
  let gh: GitHubMcp | null = null;
  let kit: Awaited<ReturnType<typeof buildAgentToolkit>> | null = null;
  let lastPreviewAt = 0;
  let textSoFar = "";
  // Captura del espacio de trabajo tras cada herramienta (máx. una a la vez y cada ~2 s): así el monitor ve
  // el archivo que se está escribiendo sin esperar a que acabe el paso.
  let capturing: Promise<unknown> | null = null;
  let lastCaptureAt = 0;
  // El modelo puede pasar minutos razonando sin escribir texto: se avisa (una vez) para que la oficina lo diga.
  let reasoningAnnounced = false;
  try {
    const lent = await lentSkills(t.id);
    const tk = (kit = await buildAgentToolkit(
      t.organizationId,
      agent,
      ["Trabajas dentro de un equipo, en un paso de un plan.", lent.length ? `Skills elegidas para esta tarea: ${lent.join(", ")}. Carga con load_skill las que correspondan a tu paso antes de empezar.` : ""].filter(Boolean).join("\n"),
      { taskId: t.id },
    ));
    // Equipo de código: espacio de trabajo en sandbox + herramienta bash (sin permiso: no sale del sandbox).
    if (team?.workspace) ws = await prepareWorkspace(t, team);
    // Repo en GitHub: herramientas del MCP oficial de GitHub en solo lectura (ver src/lib/github/mcp.ts).
    if (team?.repoFullName) {
      gh = await connectGitHubMcp({
        organizationId: t.organizationId,
        installationId: team.githubInstallationId,
        repo: team.repoFullName,
        fallbackUserId: t.createdBy,
      });
    }
    const ghTools = Object.fromEntries(Object.entries(gh?.tools ?? {}).filter(([name]) => !isToolBlocked(tk.params, name)));
    const tools = { ...tk.tools, ...ghTools, ...(ws ? { bash: ws.bash } : {}) };
    const requiresApproval = (name: string) => {
      if (ws && name === "bash") return false;
      // Borrar o mover dinero pide permiso SIEMPRE, incluso con modo autónomo + autoApproveTools.
      if (tk.isAlwaysAsk(name)) return true;
      if (gh && name.startsWith("github__")) {
        if (isAlwaysAskTool(name, [])) return true;
        if (team?.autonomous && team.autoApproveTools) return false;
        return toolNeedsApproval(tk.params, name, gh.requiresApproval(name));
      }
      // Modo autónomo con herramientas: el usuario eligió expresamente no aprobar herramientas no destructivas.
      if (team?.autonomous && team.autoApproveTools) return false;
      return tk.requiresApproval(name);
    };
    const messages = await runAgentTurn({
      model: await getLanguageModel(t.organizationId, agent, { source: "task_step", agentId: agent.id, teamId: t.teamId, taskId: t.id, userId: t.createdBy }),
      instructions: [tk.instructions, ws?.instructions, gh && team?.repoFullName ? githubMcpInstructions(team.repoFullName) : ""]
        .filter(Boolean)
        .join("\n\n"),
      history,
      tools,
      requiresApproval,
      approvalSecret: approvalSecret(),
      settings: callSettings(agent),
      maxSteps: parseParams(agent.params).maxSteps,
      tokenBudget: parseParams(agent.params).tokenBudget,
      abortSignal: controller.signal,
      onChunk: (chunk) => {
        if (chunk.type === "tool-call") {
          const needsApproval = requiresApproval(chunk.toolName);
          void emit(t, "tool.called", { stepId: step.id, tool: chunk.toolName, needsApproval, summary: toolSummary(chunk.input) }, agent.id);
          void emit(t, "agent.state", { state: needsApproval ? "waiting_approval" : "using_tool", detail: chunk.toolName }, agent.id);
        } else if (chunk.type === "tool-result" && ws && !capturing && Date.now() - lastCaptureAt > 2000) {
          lastCaptureAt = Date.now();
          capturing = captureWorkspace(t.id, ws.base, ws.sandbox.session)
            .catch((err) => console.error("[orquestador] captura en vivo", { taskId: t.id, err }))
            .finally(() => (capturing = null));
        } else if (chunk.type === "reasoning-delta" && !reasoningAnnounced && !textSoFar) {
          reasoningAnnounced = true;
          void emit(t, "agent.state", { state: "thinking", detail: REASONING_DETAIL }, agent.id);
        } else if (chunk.type === "text-delta") {
          // Empieza a escribir tras razonar: se quita el "razonando".
          if (reasoningAnnounced && !textSoFar) void emit(t, "agent.state", { state: "thinking" }, agent.id);
          textSoFar += chunk.text;
          const now = Date.now();
          // En vivo: cada ~1,2 s, el final de lo escrito (evento) y el texto completo en el paso (para el monitor).
          if (now - lastPreviewAt > 1200) {
            lastPreviewAt = now;
            void emit(t, "step.output", { stepId: step.id, preview: previewTail(textSoFar) }, agent.id);
            void db
              .update(taskStep)
              .set({ output: textSoFar })
              .where(and(eq(taskStep.id, step.id), eq(taskStep.status, "running")));
          }
        }
      },
    });

    if (capturing) await capturing;
    if (ws) await captureWorkspace(t.id, ws.base, ws.sandbox.session);
    const fresh = await loadTask(t.id);
    if (!fresh) return;
    if (fresh.status === "cancelled") {
      await db.update(taskStep).set({ status: "skipped", finishedAt: new Date() }).where(eq(taskStep.id, step.id));
      return;
    }
    // Si la tarea se paró por otro paso en paralelo, este trabajo se guarda igual y se aprovecha al reanudar.
    const last = messages.at(-1);

    if (pendingApprovalIds(last).length > 0) {
      await db.update(taskStep).set({ status: "awaiting_approval", messages }).where(eq(taskStep.id, step.id));
      await emit(fresh, "step.status", { stepId: step.id, status: "awaiting_approval" });
      await emit(fresh, "agent.state", { state: "waiting_approval" }, agent.id);
      if (await transition(fresh, "awaiting_approval")) {
        void notifyOrgEvent(fresh.organizationId, {
          type: "approval_needed",
          title: `Permiso pendiente · ${fresh.title}`,
          body: `${agent.name} pide permiso para ejecutar una herramienta en el paso «${step.title}».`,
          url: taskUrl(fresh.teamId, fresh.id),
          taskId: fresh.id,
          teamName: team?.name,
        });
        await freeSlot(fresh);
      }
      return;
    }

    const output = textOf(last?.role === "assistant" ? last : undefined) || "(sin respuesta)";
    await db
      .update(taskStep)
      .set({ status: "completed", output, messages, finishedAt: new Date() })
      .where(eq(taskStep.id, step.id));
    await emit(fresh, "step.status", { stepId: step.id, status: "completed" });
    await emit(fresh, "step.output", { stepId: step.id, preview: preview(output) }, agent.id);
    await emit(fresh, "agent.state", { state: "done" }, agent.id);

    const freshSteps = await db.select().from(taskStep).where(eq(taskStep.taskId, t.id)).orderBy(asc(taskStep.position));

    // Bucle de revisión real (Dev ↔ Revisor/Tester): si pide cambios y quedan rondas, devolvemos al paso objetivo.
    const feedback = canRequestChanges ? parseReviewFeedback(output) : null;
    const targetStep = feedback !== null && step.reviewTarget !== null ? freshSteps.find((s) => s.position === step.reviewTarget) : null;
    if (feedback && targetStep) {
      const round = step.reviewRounds + 1;
      const toReset = stepsToResetForReview(freshSteps, targetStep.position, step.position);
      await db.transaction(async (tx) => {
        for (const r of toReset) {
          const isTarget = r.id === targetStep.id;
          const isReviewer = r.id === step.id;
          const nextInstructions = isTarget
            ? `${r.instructions}\n\nRonda de corrección #${round} (feedback de ${agent.name}):\n${feedback}`.slice(0, 4000)
            : r.instructions;
          await tx
            .update(taskStep)
            .set({
              status: "pending",
              messages: null,
              startedAt: null,
              finishedAt: null,
              instructions: nextInstructions,
              ...(isReviewer ? { reviewRounds: round } : {}),
            })
            .where(eq(taskStep.id, r.id));
        }
      });
      for (const r of toReset) await emit(fresh, "step.status", { stepId: r.id, status: "pending" });
      if (targetStep.agentId) {
        await emit(fresh, "handoff", { fromAgentId: agent.id, toAgentId: targetStep.agentId, stepId: targetStep.id }, agent.id);
      }
      await enqueue("task.step", { stepId: targetStep.id }, jobOf(fresh));
      return;
    }

    if (isWorking(fresh.status)) await scheduleReady(fresh, agent.id);
  } finally {
    clearInterval(cancelWatch);
    running.delete(step.id);
    await kit?.close();
    await ws?.sandbox.close().catch(() => {});
    await gh?.close().catch(() => {});
  }
}

/** Añade al final pasos para corregir la entrega; sin pasos concretos, los hace el líder con el motivo. */
async function addFixSteps(t: TaskRow, steps: { position: number }[], fixes: PlannedStep[], reason: string) {
  let added = fixes;
  if (added.length === 0) {
    const [team] = await db.select({ leadAgentId: teamTable.leadAgentId }).from(teamTable).where(eq(teamTable.id, t.teamId)).limit(1);
    const agentId = team?.leadAgentId ?? (await teamMembers(t.organizationId, t.teamId))[0]?.agentId;
    if (!agentId) throw new Error("El equipo no tiene miembros");
    added = [{ agentId, title: "Corregir la entrega", instructions: `La entrega no cumple el encargo. Corrígela y devuelve el resultado completo.\n\n${reason}`.slice(0, 6000) }];
  }
  await db.insert(taskStep).values(appendSteps(steps, added).map((s) => ({ ...s, id: crypto.randomUUID(), taskId: t.id })));
}

export async function handleFinalize(taskId: string) {
  const t = await loadTask(taskId);
  if (!t || t.status !== "running") return;
  try {
    await finalizeTask(t);
  } catch (err) {
    await stopTask(t, err);
  }
}

async function finalizeTask(t: TaskRow) {
  const [team] = await db.select().from(teamTable).where(eq(teamTable.id, t.teamId)).limit(1);
  const steps = await db.select().from(taskStep).where(eq(taskStep.taskId, t.id)).orderBy(asc(taskStep.position));
  const children = await db
    .select({ title: taskTable.title, status: taskTable.status, result: taskTable.result, teamName: teamTable.name })
    .from(taskTable)
    .innerJoin(teamTable, eq(teamTable.id, taskTable.teamId))
    .where(eq(taskTable.parentTaskId, t.id))
    .orderBy(asc(taskTable.createdAt));
  if (children.some((c) => !isTerminal(c.status as TaskStatus)) || steps.some((s) => s.status !== "completed" && s.status !== "skipped")) return;
  const members = await loadMembers(t);
  const done: DoneStep[] = [
    ...children.map((c) => ({ title: c.title, agentName: c.teamName, output: c.status === "completed" ? (c.result ?? "") : "(subtarea cancelada: no hay resultado)" })),
    ...steps
      .filter((s) => s.status === "completed")
      .map((s) => ({ title: s.title, agentName: members.find((m) => m.agentId === s.agentId)?.name ?? "—", output: s.output ?? "" })),
  ];

  const president = await directorOf(t);
  const lead = team ? await loadAgent(t.organizationId, team.leadAgentId) : null;
  // Lo de varios equipos lo une la Presidencia; lo de uno, su líder.
  const writer = children.length > 0 ? (president ?? lead) : lead;
  let result = done.map((d) => `**${d.title}** (${d.agentName})\n${d.output}`).join("\n\n");
  if (writer && writer.provider !== "demo") {
    await emit(t, "agent.state", { state: "thinking", detail: "resumen" }, writer.id);
    try {
      const { text } = await generateText({
        model: await getLanguageModel(t.organizationId, writer, { source: "task_summary", agentId: writer.id, teamId: t.teamId, taskId: t.id, userId: t.createdBy }),
        instructions: writer.systemPrompt || undefined,
        ...callSettings(writer),
        prompt: summaryPrompt(t.brief, done),
      });
      if (text.trim()) result = text.trim();
    } catch (err) {
      if (t.managed && (isBudgetExceeded(err) || isTaskBudgetExceeded(err))) throw err;
      console.error("[orquestador] no se pudo resumir; se usa la unión de pasos", { taskId: t.id, err });
    }
    await emit(t, "agent.state", { state: "done" }, writer.id);
  }

  if (president) {
    const canReturn = t.interventions < MAX_INTERVENTIONS;
    const changes = (await taskChanges(t.id)).map((c) => `${c.path}${c.content === null ? " (borrado)" : c.baseContent === null ? " (nuevo)" : ""}`);
    const verdict = await asPresident(t, president, () => reviewDelivery(t, president, { members, done, result, changes, canReturn }));
    if (!verdict) return pauseTask(t, "delivery", "La Presidencia no pudo revisar la entrega. Decide tú si la aceptas.", { result });
    await emit(t, "president.decision", { action: verdict.accepted ? "accepted" : canReturn ? "returned" : "stopped", reason: verdict.reason }, president.id);
    if (!verdict.accepted) {
      if (!canReturn) return pauseTask(t, "delivery", verdict.reason, { result });
      const [current] = await db
        .update(taskTable)
        .set({ interventions: sql`${taskTable.interventions} + 1`, updatedAt: new Date() })
        .where(and(eq(taskTable.id, t.id), eq(taskTable.status, "running")))
        .returning();
      if (!current) return; // cancelada mientras se revisaba
      await addFixSteps(t, steps, verdict.steps, `Motivo de la Presidencia: ${verdict.reason}`);
      return scheduleReady(current);
    }
  }
  await completeTask(t, result);
}

async function completeTask(t: TaskRow, result: string): Promise<boolean> {
  const taskId = t.id;
  if (!(await transition(t, "completed", { result, error: null, pauseReason: null }))) return false;
  const [team] = await db.select().from(teamTable).where(eq(teamTable.id, t.teamId)).limit(1);
  // PR automático solo si el equipo lo eligió; si no, lo abre el usuario con un botón (aprobación).
  let prUrl: string | undefined;
  if ((team?.autoPr || team?.autonomous) && team.repoFullName) {
    const pr = await openTaskPullRequest(t.organizationId, t.id);
    if (pr.ok) prUrl = pr.url;
    else console.error("[orquestador] no se pudo abrir el PR automático", { taskId, error: pr.error });
  }
  void notifyOrgEvent(t.organizationId, {
    type: "task_completed",
    title: `Tarea completada · ${t.title}`,
    body: prUrl ? `${preview(result, 240)}\nPR: ${prUrl}` : preview(result, 240),
    url: taskUrl(t.teamId, t.id),
    taskId: t.id,
    teamName: team?.name,
  });
  await freeSlot(t);
  return true;
}
