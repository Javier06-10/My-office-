/**
 * Contrato del bus de eventos de la oficina (v1). Lo producen el orquestador de tareas y lo consumen la
 * vista de seguimiento (fase 3) y la oficina visual (fase 4). Detalle y ejemplos: docs/eventos.md.
 *
 * Reglas:
 * - Los eventos son inmutables y ordenados por `id` (creciente por organización).
 * - Un consumidor que se reconecta pide `?after=<último id>` y no pierde nada.
 * - Nunca llevan secretos ni el contenido completo de herramientas: solo lo necesario para pintar estado.
 */

/** Estado visible de un agente en la oficina. */
export const AGENT_STATES = [
  "idle", // libre
  "thinking", // el modelo está generando
  "using_tool", // ejecuta una herramienta
  "waiting_approval", // espera permiso humano para una herramienta
  "handing_off", // pasa el trabajo al siguiente
  "done", // terminó su parte
  "error", // falló
] as const;
export type AgentState = (typeof AGENT_STATES)[number];

/** Estados de una tarea de equipo. */
export const TASK_STATUSES = [
  "planning", // el líder prepara el plan
  "awaiting_plan_approval", // el usuario debe aprobar el plan
  "running", // se ejecutan los pasos
  "awaiting_approval", // un paso espera permiso para una herramienta
  "completed",
  "failed",
  "cancelled",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Estados de un paso del plan. */
export const STEP_STATUSES = ["pending", "running", "awaiting_approval", "completed", "failed", "skipped"] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

/** Transiciones permitidas de una tarea (para validar y para la UI). */
export const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  planning: ["awaiting_plan_approval", "failed", "cancelled"],
  awaiting_plan_approval: ["running", "cancelled"],
  running: ["awaiting_approval", "completed", "failed", "cancelled"],
  awaiting_approval: ["running", "cancelled", "failed"],
  completed: [],
  failed: ["running"],
  cancelled: [],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TASK_TRANSITIONS[from].includes(to);
}

/** Estados en los que la tarea está detenida (cierra SSE y oculta Cancelar). */
export function isTerminal(s: TaskStatus): boolean {
  return s === "completed" || s === "failed" || s === "cancelled";
}

/** Tipos de evento y su `payload`. */
export type OfficeEventPayloads = {
  /** `teamId` (desde v1.1, opcional para consumidores antiguos): para juntar al equipo en reuniones. */
  "task.status": { status: TaskStatus; teamId?: string; auto?: boolean };
  "agent.state": { state: AgentState; detail?: string };
  "step.status": { stepId: string; status: StepStatus };
  /** Fragmento corto de lo que produce un agente (para mostrar "está escribiendo…"); no es el resultado. */
  "step.output": { stepId: string; preview: string };
  "tool.called": { stepId: string; tool: string; needsApproval: boolean; summary?: string };
  "handoff": { fromAgentId: string; toAgentId: string; stepId: string };
};
export type OfficeEventType = keyof OfficeEventPayloads;

export type OfficeEvent<T extends OfficeEventType = OfficeEventType> = {
  id: number;
  taskId: string;
  agentId: string | null;
  type: T;
  payload: OfficeEventPayloads[T];
  createdAt: string;
};
