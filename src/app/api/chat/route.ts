import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStreamResponse,
  generateId,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { approvalSecret, buildAgentToolkit } from "@/lib/agent-tools";
import { getPresident } from "@/lib/board";
import { sensitiveToolPrefixes } from "@/lib/connectors";
import { isAlwaysAskTool } from "@/lib/mcp/policy";
import { PRESIDENT_POWERS_INSTRUCTIONS, presidentToolNeedsApproval, presidentTools } from "@/lib/office/president-tools";
import {
  appendMessages,
  getAgent,
  getConversation,
  loadMessages,
  messageText,
  replaceMessage,
  updateAgentParams,
} from "@/lib/agents";
import { applyApprovals, denyPending, pendingApprovalIds, pendingToolNames } from "@/lib/chat/approvals";
import { ATTACHMENT_LIMITS, checkAttachments, type FilePart } from "@/lib/chat/attachments";
import { isToolCallError, toolErrorText, turnStopConditions } from "@/lib/chat/run-turn";
import { canManage, getOrgContext } from "@/lib/org-context";
import { getLanguageModel, MissingCredentialError } from "@/lib/providers";
import { callSettings, DEFAULTS, parseParams, thinkingDropNotice } from "@/lib/providers/params";
import { agentWork, workContextInstructions } from "@/lib/office/agent-live";
import { assignableTeams, PROPOSE_TASK, proposalInstructions, proposeTaskTool } from "@/lib/chat/task-proposal";
import { recordUsage } from "@/lib/usage";

/** Cuántos mensajes previos se envían al modelo como contexto. */
const HISTORY_LIMIT = DEFAULTS.historyLimit;
/** Máximo de pasos (llamadas a herramientas + respuestas) por turno. */
const MAX_STEPS = DEFAULTS.maxSteps;

const body = z.union([
  z.object({
    conversationId: z.string().uuid(),
    message: z.object({
      role: z.literal("user"),
      parts: z
        .array(
          z.union([
            z.object({ type: z.literal("text"), text: z.string().min(1).max(ATTACHMENT_LIMITS.maxTextChars + 20_000) }),
            z.object({
              type: z.literal("file"),
              mediaType: z.string().max(100),
              filename: z.string().max(200).optional(),
              url: z.string().max(Math.ceil(ATTACHMENT_LIMITS.maxBytes * 1.4) + 200),
            }),
          ]),
        )
        .min(1)
        .max(14),
    }),
  }),
  z.object({
    conversationId: z.string().uuid(),
    approvals: z
      .array(
        z.object({
          id: z.string().min(1).max(200),
          approved: z.boolean(),
          reason: z.string().max(2000).optional(),
          /** "Permitir siempre": esta herramienta deja de pedir permiso para este agente. */
          remember: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(50),
  }),
]);

/** Errores con un código estable que el cliente traduce (ES/EN). */
function fail(status: number, code: string) {
  return Response.json({ error: code }, { status });
}

export async function POST(req: Request) {
  const ctx = await getOrgContext(req.headers);
  if (!ctx) return fail(401, "unauthorized");

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "invalid_request");

  const conversation = await getConversation(ctx.organizationId, parsed.data.conversationId, ctx.userId);
  if (!conversation) return fail(404, "not_found");
  const agent = await getAgent(ctx.organizationId, conversation.agentId);
  if (!agent) return fail(404, "not_found");

  let model;
  try {
    model = await getLanguageModel(ctx.organizationId, agent);
  } catch (err) {
    if (err instanceof MissingCredentialError) return fail(409, "missing_credential");
    throw err;
  }

  // --- Construir el historial a partir de la BD (nunca del cliente) ---
  const stored = await loadMessages(conversation.id);
  const last = stored.at(-1);
  let history: UIMessage[];
  /** Mensaje del asistente que se continúa (respuesta a aprobaciones) en vez de crear uno nuevo. */
  let continuing: UIMessage | null = null;

  if ("approvals" in parsed.data) {
    if (!last || last.role !== "assistant") return fail(409, "no_pending_approval");
    const applied = applyApprovals(last, parsed.data.approvals);
    if (!applied.ok) return fail(409, applied.error);
    // "Permitir siempre": solo admins/dueños pueden cambiar los permisos globales del agente.
    const names = pendingToolNames(last);
    const sensitive = await sensitiveToolPrefixes(ctx.organizationId);
    const remembered = canManage(ctx)
      ? parsed.data.approvals
          .filter((a) => a.remember && a.approved)
          .map((a) => names.get(a.id))
          .filter((n): n is string => Boolean(n) && !isAlwaysAskTool(n!, sensitive))
      : [];
    if (remembered.length) {
      const current = parseParams(agent.params);
      const toolPolicy = { ...(current.toolPolicy ?? {}), ...Object.fromEntries(remembered.map((n) => [n, "allow" as const])) };
      await updateAgentParams(ctx.organizationId, agent.id, { ...current, toolPolicy });
      agent.params = { ...current, toolPolicy };
    }
    continuing = applied.message;
    await replaceMessage(conversation.id, continuing);
    history = [...stored.slice(0, -1), continuing];
  } else {
    const prefix = [...stored];
    // Si quedaron aprobaciones sin responder y el usuario sigue escribiendo, se dan por denegadas.
    if (last && pendingApprovalIds(last).length > 0) {
      prefix[prefix.length - 1] = denyPending(last);
      await replaceMessage(conversation.id, prefix[prefix.length - 1]);
    }
    const files = parsed.data.message.parts.filter((p): p is FilePart => p.type === "file");
    const check = checkAttachments(files);
    if (!check.ok) return fail(400, `attachment_${check.error}`);
    // El id del mensaje del usuario lo pone el servidor: no se confía en ids que manda el cliente.
    const userMessage: UIMessage = { id: generateId(), role: "user", parts: parsed.data.message.parts };
    await appendMessages(conversation.id, [userMessage], messageText(userMessage).slice(0, 80));
    history = [...prefix, userMessage];
  }
  const params = parseParams(agent.params);
  history = history.slice(-(params.historyLimit ?? HISTORY_LIMIT));

  // --- Herramientas: skills (load_skill) + servidores MCP del agente ---
  // La Presidencia tiene acceso total y herramientas de gestión solo cuando quien chatea es admin/dueño.
  const isPresident = canManage(ctx) && (await getPresident(ctx.organizationId))?.id === agent.id;
  const kit = await buildAgentToolkit(
    ctx.organizationId,
    agent,
    isPresident ? PRESIDENT_POWERS_INSTRUCTIONS : "",
    isPresident
      ? { allConnectors: true, extraTools: presidentTools(ctx.organizationId, ctx.userId), extraRequiresApproval: presidentToolNeedsApproval }
      : {},
  );
  // Si el agente está (o acaba de estar) en una tarea, sabe de qué va para poder contarlo. Y conoce los
  // equipos: puede proponer convertir la charla en una tarea (propose_task no crea nada: lo confirma el usuario).
  const [work, teams] = await Promise.all([agentWork(ctx.organizationId, agent.id), assignableTeams(ctx.organizationId)]);
  const tools = teams.length ? { ...kit.tools, [PROPOSE_TASK]: proposeTaskTool(teams) } : kit.tools;
  const instructions = [kit.instructions, workContextInstructions(work), proposalInstructions(teams)].filter(Boolean).join("\n\n");

  try {
    const hasTools = Object.keys(tools).length > 0;
    const result = streamText({
      model,
      instructions: instructions || undefined,
      messages: await convertToModelMessages(history, { tools, ignoreIncompleteToolCalls: true }),
      ...callSettings(agent),
      abortSignal: req.signal,
      ...(hasTools
        ? {
            tools,
            stopWhen: turnStopConditions(params.maxSteps ?? MAX_STEPS, params.tokenBudget),
            toolApproval: ({ toolCall }) =>
              toolCall.toolName !== PROPOSE_TASK && kit.requiresApproval(toolCall.toolName) ? { type: "user-approval" as const } : "not-applicable",
            experimental_toolApprovalSecret: approvalSecret(),
          }
        : {}),
      onStepEnd: (step) => {
        const drop = thinkingDropNotice(step.response.headers);
        if (drop) console.warn("[chat] Anthropic descartó un bloque de razonamiento (drop_block)", { agentId: agent.id, detail: drop.slice(0, 300) });
      },
      onEnd: async ({ totalUsage }) => {
        await recordUsage({
          organizationId: ctx.organizationId,
          source: "chat",
          provider: agent.provider,
          model: agent.model,
          usage: totalUsage,
          agentId: agent.id,
          userId: ctx.userId,
        });
        await kit.close();
      },
      onAbort: kit.close,
      onError: async ({ error }) => {
        console.error("[chat] error en streamText", { agentId: agent.id, error });
        await kit.close();
      },
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        tools,
        originalMessages: history,
        generateMessageId: createIdGenerator({ prefix: "msg", size: 16 }),
        onError: (error) => {
          // Error de una llamada a herramienta: se le devuelve al modelo para que corrija.
          if (isToolCallError(error)) return toolErrorText(error);
          // Al cliente solo le llega un código; el detalle (que puede incluir datos del proveedor) va al log.
          console.error("[chat] error del proveedor", { agentId: agent.id, provider: agent.provider, error });
          return "provider_error";
        },
        onEnd: async ({ messages }) => {
          const final = messages.at(-1);
          if (!final || final.role !== "assistant" || final.parts.length === 0) return;
          if (continuing && final.id === continuing.id) await replaceMessage(conversation.id, final);
          else await appendMessages(conversation.id, [final]);
        },
      }),
    });
  } catch (err) {
    await kit.close();
    throw err;
  }
}
