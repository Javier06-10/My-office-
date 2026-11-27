"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithApprovalResponses, type UIMessage } from "ai";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { asToolPart, ToolCall, type ToolPartView } from "@/components/tool-call";

type Props = {
  conversationId: string;
  agentName: string;
  initialMessages: UIMessage[];
  t: Dictionary["chat"];
};

type ErrorCode = keyof Dictionary["chat"]["errors"];

/** El servidor responde con `{ error: código }` o, dentro del stream, con el código como texto. */
function errorCode(error: Error | undefined): ErrorCode | null {
  if (!error) return null;
  const known: ErrorCode[] = ["missing_credential", "provider_error", "not_found", "unauthorized"];
  return known.find((c) => error.message.includes(c)) ?? "generic";
}

export function Chat({ conversationId, agentName, initialMessages, t }: Props) {
  const [input, setInput] = useState("");
  const inputId = useId();
  const bottomRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { messages, sendMessage, status, stop, error, addToolApprovalResponse } = useChat({
    id: conversationId,
    messages: initialMessages,
    // Refresca los Server Components (título y orden de la barra lateral) sin perder el estado del chat.
    onFinish: () => router.refresh(),
    // Cuando se responden todas las aprobaciones pendientes, se reanuda solo.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    transport: new DefaultChatTransport({
      api: "/api/chat",
      // Solo viaja lo nuevo: el mensaje del usuario, o las decisiones de aprobación. El historial (y los
      // datos de las herramientas) los carga el servidor de la BD.
      prepareSendMessagesRequest: ({ messages: all }) => {
        const last = all[all.length - 1];
        if (last.role === "assistant") {
          const approvals = last.parts
            .map(asToolPart)
            .filter((p): p is ToolPartView => p?.state === "approval-responded" && !!p.approval)
            .map((p) => ({ id: p.approval!.id, approved: Boolean(p.approval!.approved) }));
          return { body: { conversationId, approvals } };
        }
        return { body: { conversationId, message: { role: last.role, parts: last.parts } } };
      },
    }),
  });
  const busy = status === "submitted" || status === "streaming";
  const code = errorCode(error);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages, status]);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const text = input.trim();
    if (!text || busy) return;
    sendMessage({ text });
    setInput("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  }

  return (
    <div className="flex min-h-[60vh] flex-1 flex-col rounded-xl border border-border bg-surface">
      <div className="flex-1 space-y-4 overflow-y-auto p-5" aria-live="polite">
        {messages.length === 0 && <p className="text-sm text-muted">{t.empty}</p>}
        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div
              className={`max-w-[85%] rounded-xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                m.role === "user" ? "bg-accent text-accent-foreground" : "bg-background"
              }`}
            >
              <span className="mb-1 block text-xs opacity-70">{m.role === "user" ? t.you : agentName}</span>
              {m.parts.map((p, i) => {
                if (p.type === "text") return <span key={i}>{p.text}</span>;
                const tool = asToolPart(p);
                return tool ? (
                  <ToolCall
                    key={tool.toolCallId}
                    part={tool}
                    t={t.tools}
                    busy={busy}
                    onDecide={(id, approved) => addToolApprovalResponse({ id, approved })}
                  />
                ) : null;
              })}
            </div>
          </div>
        ))}
        {status === "submitted" && <p className="text-sm text-muted">{t.thinking}</p>}
        {code && (
          <p role="alert" className="text-sm text-danger">
            {t.errors[code]}
          </p>
        )}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={submit} className="flex items-end gap-2 border-t border-border p-3">
        <label className="sr-only" htmlFor={inputId}>
          {t.placeholder}
        </label>
        <textarea
          id={inputId}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          rows={2}
          maxLength={20_000}
          placeholder={t.placeholder}
          className="flex-1 resize-none rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        {busy ? (
          <button type="button" onClick={() => stop()} className="rounded-md border border-border px-4 py-2 text-sm font-medium">
            {t.stop}
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60"
          >
            {t.send}
          </button>
        )}
      </form>
    </div>
  );
}
