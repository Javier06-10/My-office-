import { createHmac } from "node:crypto";
import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStreamResponse,
  generateId,
  isStepCount,
  streamText,
  toUIMessageStream,
  type ToolSet,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { serverEnv } from "@/env";
import {
  appendMessages,
  getAgent,
  getConversation,
  loadMessages,
  messageText,
  replaceMessage,
} from "@/lib/agents";
import { applyApprovals, denyPending, pendingApprovalIds } from "@/lib/chat/approvals";
import { connectAgentMcp } from "@/lib/mcp";
import { getOrgContext } from "@/lib/org-context";
import { getLanguageModel, MissingCredentialError } from "@/lib/providers";
import { agentSkills, loadSkillTool } from "@/lib/skills";
import { skillsIndexPrompt } from "@/lib/skills/parse";

/** Cuántos mensajes previos se envían al modelo como contexto. */
const HISTORY_LIMIT = 50;
/** Máximo de pasos (llamadas a herramientas + respuestas) por turno. */
const MAX_STEPS = 8;
const LOAD_SKILL = "load_skill";

const body = z.union([
  z.object({
    conversationId: z.string().uuid(),
    message: z.object({
      role: z.literal("user"),
      parts: z
        .array(z.object({ type: z.literal("text"), text: z.string().min(1).max(20_000) }))
        .min(1)
        .max(10),
    }),
  }),
  z.object({
    conversationId: z.string().uuid(),
    approvals: z.array(z.object({ id: z.string().min(1).max(200), approved: z.boolean() })).min(1).max(50),
  }),
]);

/** Errores con un código estable que el cliente traduce (ES/EN). */
function fail(status: number, code: string) {
  return Response.json({ error: code }, { status });
}

/** Secreto para firmar las peticiones de aprobación (derivado, no reutiliza la clave tal cual). */
function approvalSecret() {
  return createHmac("sha256", serverEnv().ENCRYPTION_KEY).update("myoficina:tool-approval:v1").digest();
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
    // El id del mensaje del usuario lo pone el servidor: no se confía en ids que manda el cliente.
    const userMessage: UIMessage = { id: generateId(), role: "user", parts: parsed.data.message.parts };
    await appendMessages(conversation.id, [userMessage], messageText(userMessage).slice(0, 80));
    history = [...prefix, userMessage];
  }
  history = history.slice(-HISTORY_LIMIT);

  // --- Herramientas: skills (load_skill) + servidores MCP del agente ---
  const [skills, mcp] = await Promise.all([
    agentSkills(ctx.organizationId, agent.id),
    connectAgentMcp(ctx.organizationId, agent.id),
  ]);
  const tools: ToolSet = { ...mcp.tools };
  if (skills.length) tools[LOAD_SKILL] = loadSkillTool(skills);

  const instructions = [
    agent.systemPrompt,
    skillsIndexPrompt(skills),
    mcp.failed.length
      ? `Aviso: no se pudo conectar con estos servidores de herramientas: ${mcp.failed.join(", ")}.`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  let closed = false;
  const closeMcp = async () => {
    if (closed) return;
    closed = true;
    await mcp.close();
  };

  try {
    const hasTools = Object.keys(tools).length > 0;
    const result = streamText({
      model,
      instructions: instructions || undefined,
      messages: await convertToModelMessages(history, { tools, ignoreIncompleteToolCalls: true }),
      temperature: agent.temperature ?? undefined,
      abortSignal: req.signal,
      ...(hasTools
        ? {
            tools,
            stopWhen: isStepCount(MAX_STEPS),
            // Aprobación humana: load_skill es de solo lectura; el resto según la política del servidor MCP.
            toolApproval: ({ toolCall }) =>
              toolCall.toolName === LOAD_SKILL || !mcp.requiresApproval(toolCall.toolName)
                ? "not-applicable"
                : { type: "user-approval" as const },
            experimental_toolApprovalSecret: approvalSecret(),
          }
        : {}),
      onEnd: closeMcp,
      onAbort: closeMcp,
      onError: async ({ error }) => {
        console.error("[chat] error en streamText", { agentId: agent.id, error });
        await closeMcp();
      },
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        tools,
        originalMessages: history,
        generateMessageId: createIdGenerator({ prefix: "msg", size: 16 }),
        onError: (error) => {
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
    await closeMcp();
    throw err;
  }
}
