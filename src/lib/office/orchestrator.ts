import "server-only";
import { isAlwaysAskTool } from "@/lib/mcp/policy";
import { generateText, Output, type UIMessage } from "ai";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agent as agentTable, officeEvent, task as taskTable, taskStep, team as teamTable } from "@/db/schema";
import { REASONING_DETAIL } from "./details";
import { callSettings, isToolBlocked, parseParams, toolNeedsApproval } from "@/lib/providers/params";
import { approvalSecret, buildAgentToolkit } from "@/lib/agent-tools";
import { applyApprovals, pendingApprovalIds, type ApprovalDecision } from "@/lib/chat/approvals";
import { runAgentTurn, textOf } from "@/lib/chat/run-turn";
import { getLanguageModel } from "@/lib/providers";
import { enqueue, enqueueUnique } from "@/lib/queue";
import { canTransition, type OfficeEventPayloads, type OfficeEventType, type TaskStatus } from "./events";
import {
  defaultPlan,
  MAX_REVIEW_ROUNDS,
  parseReviewFeedback,
  planPrompt,
  planSchema,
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
} from "./plan";
import { teamMembers } from "./teams";
import { connectGitHubMcp, githubMcpInstructions, type GitHubMcp } from "@/lib/github/mcp";
import { captureWorkspace, openTaskPullRequest, prepareWorkspace, type PreparedWorkspace } from "@/lib/workspace";
import { recordUsage } from "@/lib/usage";
import { notifyOrgEvent, taskUrl } from "@/lib/automation/webhooks";

/**
 * Orquestador de tareas de equipo. Cada fase es un trabajo de la cola (`task.plan`, `task.step`,
 * `task.finalize`) para que una tarea larga no dependa de una petición HTTP y sobreviva a reinicios.
 * Contrato de estados y eventos: src/lib/office/events.ts y docs/eventos.md.
 */

type TaskRow = typeof taskTable.$inferSelect;

/** AbortControllers de los pasos en curso en este proceso (para cancelar). */
const running = new Map<string, AbortController>();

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
  const msg = err instanceof Error ? err.message : String(err);
  if (/credential|clave/i.test(msg)) return "Falta la clave del proveedor de algún agente.";
  return "Un agente falló al ejecutar su parte. Revisa su configuración (proveedor, modelo, herramientas).";
}

async function failTask(t: TaskRow, err: unknown, agentId: string | null = null) {
  console.error("[orquestador] tarea fallida", { taskId: t.id, err });
  if (agentId) await emit(t, "agent.state", { state: "error" }, agentId);
  const message = publicError(err);
  if (await transition(t, "failed", { error: message })) {
    void notifyOrgEvent(t.organizationId, {
      type: "task_failed",
      title: `Tarea fallida · ${t.title}`,
      body: message,
      url: taskUrl(t.teamId, t.id),
      taskId: t.id,
    });
  }
}

// ---------------------------------------------------------------------------------------------------------
// API para las acciones del usuario
// ---------------------------------------------------------------------------------------------------------

export async function createTask(organizationId: string, teamId: string, userId: string | null, title: string, brief: string) {
  const id = crypto.randomUUID();
  await db.insert(taskTable).values({ id, organizationId, teamId, createdBy: userId, title, brief, status: "planning" });
  await emit({ id, organizationId }, "task.status", { status: "planning", teamId });
  await enqueue("task.plan", { taskId: id });
  return id;
}

/** `auto`: lo aprobó el propio equipo (modo autónomo); la oficina mantiene la reunión visible un rato. */
export async function approvePlan(organizationId: string, taskId: string, auto = false): Promise<boolean> {
  const t = await loadTask(taskId);
  if (!t || t.organizationId !== organizationId) return false;
  if (!(await transition(t, "running", {}, auto))) return false;
  const [team] = await db.select({ workspace: teamTable.workspace }).from(teamTable).where(eq(teamTable.id, t.teamId)).limit(1);
  const steps = await db.select().from(taskStep).where(eq(taskStep.taskId, t.id)).orderBy(asc(taskStep.position));
  const next = readySteps(steps, { serial: Boolean(team?.workspace) });
  if (next.length > 0) {
    for (const s of next) await enqueue("task.step", { stepId: s.id });
  } else {
    await enqueue("task.finalize", { taskId: t.id });
  }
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
 * Reintenta una tarea fallida desde el paso que falló (conservando los pasos ya completados y los archivos del
 * workspace). Permite añadir una nota opcional del usuario para corregir el rumbo.
 */
export async function retryTaskFromFailedStep(organizationId: string, taskId: string, note = ""): Promise<boolean> {
  const t = await loadTask(taskId);
  if (!t || t.organizationId !== organizationId || t.status !== "failed") return false;
  const steps = await db.select().from(taskStep).where(eq(taskStep.taskId, t.id)).orderBy(asc(taskStep.position));
  const target = steps.find((s) => s.status === "failed") ?? steps.find((s) => s.status === "pending");
  if (!target) return false;
  if (!(await transition(t, "running", { error: null }))) return false;

  const extra = note.trim();
  const nextInstructions = extra
    ? `${target.instructions}\n\nNota del usuario para este reintento:\n${extra}`.slice(0, 4000)
    : target.instructions;

  await db
    .update(taskStep)
    .set({ status: "pending", output: null, messages: null, startedAt: null, finishedAt: null, instructions: nextInstructions })
    .where(eq(taskStep.id, target.id));
  await emit(t, "step.status", { stepId: target.id, status: "pending" });
  await enqueue("task.step", { stepId: target.id });
  return true;
}

export async function cancelTask(organizationId: string, taskId: string): Promise<boolean> {
  const t = await loadTask(taskId);
  if (!t || t.organizationId !== organizationId) return false;
  if (!(await transition(t, "cancelled"))) return false;
  running.get(t.id)?.abort();
  await db
    .update(taskStep)
    .set({ status: "skipped" })
    .where(and(eq(taskStep.taskId, t.id), inArray(taskStep.status, ["pending", "awaiting_approval"])));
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
  if (step.status !== "awaiting_approval" || t.status !== "awaiting_approval") return "invalid";

  const messages = (step.messages ?? []) as UIMessage[];
  const last = messages.at(-1);
  if (!last) return "invalid";
  const applied = applyApprovals(last, decisions);
  if (!applied.ok) return "invalid";

  await db
    .update(taskStep)
    .set({ status: "running", messages: [...messages.slice(0, -1), applied.message] })
    .where(and(eq(taskStep.id, step.id), eq(taskStep.status, "awaiting_approval")));
  if (!(await transition(t, "running"))) return "invalid";
  await emit(t, "step.status", { stepId: step.id, status: "running" });
  await enqueue("task.step", { stepId: step.id });
  return "ok";
}

// ---------------------------------------------------------------------------------------------------------
// Trabajos de la cola
// ---------------------------------------------------------------------------------------------------------

export async function handlePlan(taskId: string) {
  const t = await loadTask(taskId);
  if (!t || t.status !== "planning") return;
  const [team] = await db.select().from(teamTable).where(eq(teamTable.id, t.teamId)).limit(1);
  const members: Member[] = (await teamMembers(t.organizationId, t.teamId)).map((m) => ({
    agentId: m.agentId,
    name: m.name,
    role: m.role,
  }));
  if (!team || members.length === 0) {
    await failTask(t, new Error("El equipo no tiene miembros"));
    return;
  }
  const lead = (await loadAgent(t.organizationId, team.leadAgentId)) ?? (await loadAgent(t.organizationId, members[0].agentId));

  let steps = defaultPlan(members, t.brief);
  if (lead && lead.provider !== "demo") {
    // El modelo demo no sabe producir JSON: con él se usa el plan por defecto.
    await emit(t, "agent.state", { state: "thinking", detail: "plan" }, lead.id);
    try {
      const { output, totalUsage } = await generateText({
        model: await getLanguageModel(t.organizationId, lead),
        instructions: lead.systemPrompt || undefined,
        ...callSettings(lead),
        prompt: planPrompt(t.brief, members),
        output: Output.object({ schema: planSchema }),
      });
      await recordUsage({
        organizationId: t.organizationId,
        source: "task_plan",
        provider: lead.provider,
        model: lead.model,
        usage: totalUsage,
        agentId: lead.id,
        teamId: t.teamId,
        taskId: t.id,
        userId: t.createdBy,
      });
      steps = sanitizePlan(output, members) ?? steps;
    } catch (err) {
      console.error("[orquestador] el líder no pudo planificar; se usa el plan por defecto", { taskId, err });
    }
    await emit(t, "agent.state", { state: "idle" }, lead.id);
  }

  await db.insert(taskStep).values(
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
  if (!(await transition(t, "awaiting_plan_approval"))) return;
  // Modo autónomo: el equipo no espera a que el usuario apruebe el plan.
  if (team.autonomous) {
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
  }
}

export async function handleStep(stepId: string) {
  const [step] = await db.select().from(taskStep).where(eq(taskStep.id, stepId)).limit(1);
  if (!step || (step.status !== "pending" && step.status !== "running")) return;
  const t = await loadTask(step.taskId);
  if (!t || t.status !== "running") return;

  const agent = await loadAgent(t.organizationId, step.agentId);
  if (!agent) {
    await db.update(taskStep).set({ status: "failed", finishedAt: new Date() }).where(eq(taskStep.id, step.id));
    await failTask(t, new Error("El agente del paso ya no existe"));
    return;
  }

  const all = await db.select().from(taskStep).where(eq(taskStep.taskId, t.id)).orderBy(asc(taskStep.position));
  const agents = await db
    .select({ id: agentTable.id, name: agentTable.name })
    .from(agentTable)
    .where(eq(agentTable.organizationId, t.organizationId));
  const nameOf = (id: string | null) => agents.find((a) => a.id === id)?.name ?? "—";

  // Reanudación tras aprobación: se continúa la conversación guardada del paso.
  const resuming = Array.isArray(step.messages) && (step.messages as UIMessage[]).length > 0;
  // Reclamo atómico si es un paso nuevo: evita doble ejecución si dos ramas paralelas terminan a la vez.
  if (!resuming) {
    const claimed = await db
      .update(taskStep)
      .set({ status: "running", startedAt: step.startedAt ?? new Date() })
      .where(and(eq(taskStep.id, step.id), eq(taskStep.status, "pending")))
      .returning();
    if (claimed.length === 0) return;
  } else {
    await db
      .update(taskStep)
      .set({ status: "running", startedAt: step.startedAt ?? new Date() })
      .where(eq(taskStep.id, step.id));
  }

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

  if (!resuming) await emit(t, "step.status", { stepId: step.id, status: "running" });
  await emit(t, "agent.state", { state: "thinking" }, agent.id);

  const controller = new AbortController();
  running.set(t.id, controller);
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
  const kit = await buildAgentToolkit(t.organizationId, agent, "Trabajas dentro de un equipo, en un paso de un plan.");
  let lastPreviewAt = 0;
  let textSoFar = "";
  // Captura del espacio de trabajo tras cada herramienta (máx. una a la vez y cada ~2 s): así el monitor ve
  // el archivo que se está escribiendo sin esperar a que acabe el paso.
  let capturing: Promise<unknown> | null = null;
  let lastCaptureAt = 0;
  // El modelo puede pasar minutos razonando sin escribir texto: se avisa (una vez) para que la oficina lo diga.
  let reasoningAnnounced = false;
  try {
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
    const ghTools = Object.fromEntries(Object.entries(gh?.tools ?? {}).filter(([name]) => !isToolBlocked(kit.params, name)));
    const tools = { ...kit.tools, ...ghTools, ...(ws ? { bash: ws.bash } : {}) };
    const requiresApproval = (name: string) => {
      if (ws && name === "bash") return false;
      // Borrar o mover dinero pide permiso SIEMPRE, incluso con modo autónomo + autoApproveTools.
      if (kit.isAlwaysAsk(name)) return true;
      if (gh && name.startsWith("github__")) {
        if (isAlwaysAskTool(name, [])) return true;
        if (team?.autonomous && team.autoApproveTools) return false;
        return toolNeedsApproval(kit.params, name, gh.requiresApproval(name));
      }
      // Modo autónomo con herramientas: el usuario eligió expresamente no aprobar herramientas no destructivas.
      if (team?.autonomous && team.autoApproveTools) return false;
      return kit.requiresApproval(name);
    };
    const messages = await runAgentTurn({
      model: await getLanguageModel(t.organizationId, agent),
      instructions: [kit.instructions, ws?.instructions, gh && team?.repoFullName ? githubMcpInstructions(team.repoFullName) : ""]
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
      onUsage: (usage) =>
        recordUsage({
          organizationId: t.organizationId,
          source: "task_step",
          provider: agent.provider,
          model: agent.model,
          usage,
          agentId: agent.id,
          teamId: t.teamId,
          taskId: t.id,
          userId: t.createdBy,
        }),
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
    if (!fresh || fresh.status !== "running") return; // cancelada mientras trabajaba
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
      await enqueue("task.step", { stepId: targetStep.id });
      return;
    }

    // Plan DAG: encolamos todos los pasos listos sin duplicar los que ya están en cola/curso.
    const nextReady = readySteps(freshSteps, { serial: Boolean(team?.workspace) });
    if (nextReady.length > 0) {
      for (const next of nextReady) {
        const added = await enqueueUnique("task.step", { stepId: next.id });
        if (added && next.agentId) {
          await emit(fresh, "handoff", { fromAgentId: agent.id, toAgentId: next.agentId, stepId: next.id }, agent.id);
        }
      }
    } else if (freshSteps.every((s) => s.status === "completed" || s.status === "skipped")) {
      await enqueueUnique("task.finalize", { taskId: t.id });
    }
  } catch (err) {
    const fresh = await loadTask(t.id);
    if (fresh?.status === "cancelled") return;
    await db.update(taskStep).set({ status: "failed", finishedAt: new Date() }).where(eq(taskStep.id, step.id));
    await emit(t, "step.status", { stepId: step.id, status: "failed" });
    await failTask(fresh ?? t, err, agent.id);
  } finally {
    clearInterval(cancelWatch);
    running.delete(t.id);
    await kit.close();
    await ws?.sandbox.close().catch(() => {});
    await gh?.close().catch(() => {});
  }
}

export async function handleFinalize(taskId: string) {
  const t = await loadTask(taskId);
  if (!t || t.status !== "running") return;
  const [team] = await db.select().from(teamTable).where(eq(teamTable.id, t.teamId)).limit(1);
  const steps = await db.select().from(taskStep).where(eq(taskStep.taskId, t.id)).orderBy(asc(taskStep.position));
  const agents = await db
    .select({ id: agentTable.id, name: agentTable.name })
    .from(agentTable)
    .where(eq(agentTable.organizationId, t.organizationId));
  const done: DoneStep[] = steps
    .filter((s) => s.status === "completed")
    .map((s) => ({ title: s.title, agentName: agents.find((a) => a.id === s.agentId)?.name ?? "—", output: s.output ?? "" }));

  const lead = team ? await loadAgent(t.organizationId, team.leadAgentId) : null;
  let result = done.map((d) => `**${d.title}** (${d.agentName})\n${d.output}`).join("\n\n");
  if (lead && lead.provider !== "demo") {
    await emit(t, "agent.state", { state: "thinking", detail: "resumen" }, lead.id);
    try {
      const { text, totalUsage } = await generateText({
        model: await getLanguageModel(t.organizationId, lead),
        instructions: lead.systemPrompt || undefined,
        ...callSettings(lead),
        prompt: summaryPrompt(t.brief, done),
      });
      await recordUsage({
        organizationId: t.organizationId,
        source: "task_summary",
        provider: lead.provider,
        model: lead.model,
        usage: totalUsage,
        agentId: lead.id,
        teamId: t.teamId,
        taskId: t.id,
        userId: t.createdBy,
      });
      if (text.trim()) result = text.trim();
    } catch (err) {
      console.error("[orquestador] el líder no pudo resumir; se usa la unión de pasos", { taskId, err });
    }
    await emit(t, "agent.state", { state: "done" }, lead.id);
  }
  if (!(await transition(t, "completed", { result }))) return;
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
}
