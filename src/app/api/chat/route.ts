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
import { appendMessages, getAgent, getConversation, loadMessages, messageText } from "@/lib/agents";
import { getOrgContext } from "@/lib/org-context";
import { getLanguageModel, MissingCredentialError } from "@/lib/providers";

/** Cuántos mensajes previos se envían al modelo como contexto. */
const HISTORY_LIMIT = 50;

const body = z.object({
  conversationId: z.string().uuid(),
  message: z.object({
    role: z.literal("user"),
    parts: z
      .array(z.object({ type: z.literal("text"), text: z.string().min(1).max(20_000) }))
      .min(1)
      .max(10),
  }),
});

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

  // El id del mensaje del usuario lo pone el servidor: no se confía en ids que manda el cliente.
  const userMessage: UIMessage = { id: generateId(), role: "user", parts: parsed.data.message.parts };
  const previous = await loadMessages(conversation.id);
  await appendMessages(conversation.id, [userMessage], messageText(userMessage).slice(0, 80));

  const history = [...previous, userMessage].slice(-HISTORY_LIMIT);
  const result = streamText({
    model,
    instructions: agent.systemPrompt || undefined,
    messages: await convertToModelMessages(history),
    temperature: agent.temperature ?? undefined,
    abortSignal: req.signal,
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: history,
      generateMessageId: createIdGenerator({ prefix: "msg", size: 16 }),
      onError: (error) => {
        // Al cliente solo le llega un código; el detalle (que puede incluir datos del proveedor) va al log.
        console.error("[chat] error del proveedor", { agentId: agent.id, provider: agent.provider, error });
        return "provider_error";
      },
      onEnd: async ({ messages }) => {
        const last = messages.at(-1);
        if (last && last.role === "assistant" && last.parts.length > 0) {
          await appendMessages(conversation.id, [last]);
        }
      },
    }),
  });
}
