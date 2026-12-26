"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithApprovalResponses, type FileUIPart, type UIMessage } from "ai";
import { ArrowUp, Check, ClipboardList, Copy, FileText, Loader2, Paperclip, Sparkles, Square, X } from "lucide-react";
import { draftTaskFromChatAction } from "@/app/[lang]/office/actions";
import { TaskProposalCard, type ProposalView } from "@/components/task-proposal-card";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Markdown } from "@/components/markdown";
import { asToolPart, BulkApprovals, ToolCall, type ToolPartView } from "@/components/tool-call";
import { ATTACHMENT_LIMITS, ATTACHMENT_TYPES, TEXT_EXTENSIONS } from "@/lib/chat/attachments";
import { isAlwaysAskTool } from "@/lib/mcp/policy";
import type { Dictionary } from "@/i18n/dictionaries/es";

/** Conversaciones cuyo primer mensaje ya se envió (sobrevive a los remontajes del componente). */
const sentPrompts = new Set<string>();

export type ChatAgent = { name: string; color: string; model: string; provider: string; description: string };

type Props = {
  conversationId: string;
  agent: ChatAgent;
  initialMessages: UIMessage[];
  /** Primer mensaje que llega desde la portada del agente (?q=): se envía solo al abrir. */
  initialPrompt?: string;
  /** Dentro de otro panel (la sala): más bajo y sin cabecera propia. */
  compact?: boolean;
  t: Dictionary["chat"];
  tp: Dictionary["taskProposal"];
  /** Prefijos de conectores sensibles (dinero): sus escrituras no admiten «Permitir siempre». */
  sensitivePrefixes?: string[];
};

type ErrorCode = keyof Dictionary["chat"]["errors"];

/** El servidor responde con `{ error: código }` o, dentro del stream, con el código como texto. */
function errorCode(error: Error | undefined): ErrorCode | null {
  if (!error) return null;
  const known: ErrorCode[] = ["missing_credential", "budget_exceeded", "provider_error", "not_found", "unauthorized", "attachment_type", "attachment_size", "attachment_count"];
  return known.find((c) => error.message.includes(c)) ?? "generic";
}

/** Adjunto preparado en el navegador: binario (imagen/PDF, como data URL) o texto ya leído. */
type Attachment = { id: string; name: string } & ({ kind: "file"; part: FileUIPart } | { kind: "text"; text: string });

const readAs = (file: File, how: "dataUrl" | "text") =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    if (how === "dataUrl") r.readAsDataURL(file);
    else r.readAsText(file);
  });

const initials = (n: string) => n.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

export function AgentAvatar({ agent, size = "md" }: { agent: Pick<ChatAgent, "name" | "color">; size?: "sm" | "md" | "lg" }) {
  const box = size === "lg" ? "h-14 w-14 text-lg" : size === "sm" ? "h-7 w-7 text-[10px]" : "h-9 w-9 text-xs";
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${box}`} style={{ backgroundColor: agent.color }} aria-hidden>
      {initials(agent.name)}
    </span>
  );
}

function CopyButton({ text, t }: { text: string; t: Dictionary["chat"] }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted opacity-0 transition-opacity hover:bg-background hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
    >
      {done ? <Check aria-hidden className="h-3 w-3" /> : <Copy aria-hidden className="h-3 w-3" />}
      {done ? t.copied : t.copy}
    </button>
  );
}

export function Chat({ conversationId, agent, initialMessages, initialPrompt, compact = false, t, tp, sensitivePrefixes = [] }: Props) {
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** Aprobaciones marcadas como "Permitir siempre" (viajan con las decisiones). */
  const remembered = useRef(new Set<string>());
  const inputId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const router = useRouter();
  const pathname = usePathname();
  const lang = pathname.split("/")[1] ?? "es";
  // "Pasar a tarea": borrador que redacta el agente a partir de la conversación.
  const [draft, setDraft] = useState<ProposalView | "loading" | "error" | null>(null);
  async function makeDraft() {
    setDraft("loading");
    const res = await draftTaskFromChatAction(conversationId).catch(() => null);
    setDraft(res ?? "error");
  }
  const { messages, sendMessage, status, stop, error, addToolApprovalResponse } = useChat({
    id: conversationId,
    messages: initialMessages,
    // Refresca los Server Components (título y orden de la barra lateral) sin perder el estado del chat.
    // En la sala no hace falta (y recargaría el plano): el chat ya tiene su estado.
    onFinish: () => {
      if (!compact) router.refresh();
    },
    // Cuando se responden todas las aprobaciones pendientes, se reanuda solo.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    // eslint-disable-next-line react-hooks/refs -- el ref se lee al enviar, no al renderizar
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
            .map((p) => ({
              id: p.approval!.id,
              approved: Boolean(p.approval!.approved),
              ...(p.approval!.reason ? { reason: p.approval!.reason } : {}),
              ...(remembered.current.has(p.approval!.id) ? { remember: true } : {}),
            }));
          return { body: { conversationId, approvals } };
        }
        return { body: { conversationId, message: { role: last.role, parts: last.parts } } };
      },
    }),
  });
  const busy = status === "submitted" || status === "streaming";
  const code = errorCode(error);
  const mdLabels = { copy: t.copy, copied: t.copied, preview: t.preview, hidePreview: t.hidePreview };

  // El primer mensaje que trae la portada del agente se envía una sola vez, ya montado el chat: en desarrollo
  // React monta dos veces y useChat cancela un envío a medio preparar al desmontar (por eso el temporizador,
  // que la limpieza del primer montaje anula). La URL se limpia con history.replaceState (router.replace
  // volvería a renderizar la página).
  useEffect(() => {
    if (!initialPrompt || initialMessages.length > 0 || sentPrompts.has(conversationId)) return;
    const id = setTimeout(() => {
      sentPrompts.add(conversationId);
      void sendMessage({ text: initialPrompt });
      window.history.replaceState(null, "", pathname);
    }, 0);
    return () => clearTimeout(id);
  }, [initialPrompt, initialMessages.length, sendMessage, pathname, conversationId]);

  // Desplaza al final mientras llegan mensajes, salvo que el usuario haya subido a leer.
  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, status]);

  // El cuadro de texto crece con el contenido (hasta un máximo).
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [input]);

  async function addFiles(list: FileList | null) {
    if (!list?.length) return;
    setAttachError(null);
    const next: Attachment[] = [];
    for (const file of Array.from(list)) {
      if (attachments.length + next.length >= ATTACHMENT_LIMITS.maxFiles) {
        setAttachError(t.attach.tooMany.replace("{n}", String(ATTACHMENT_LIMITS.maxFiles)));
        break;
      }
      const id = `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`;
      if ((ATTACHMENT_TYPES as readonly string[]).includes(file.type)) {
        if (file.size > ATTACHMENT_LIMITS.maxBytes) {
          setAttachError(t.attach.tooBig.replace("{name}", file.name));
          continue;
        }
        next.push({ id, name: file.name, kind: "file", part: { type: "file", mediaType: file.type, filename: file.name, url: await readAs(file, "dataUrl") } });
      } else if (file.type.startsWith("text/") || TEXT_EXTENSIONS.test(file.name)) {
        const text = await readAs(file, "text");
        if (text.length > ATTACHMENT_LIMITS.maxTextChars) {
          setAttachError(t.attach.tooBig.replace("{name}", file.name));
          continue;
        }
        next.push({ id, name: file.name, kind: "text", text });
      } else {
        setAttachError(t.attach.badType.replace("{name}", file.name));
      }
    }
    setAttachments((a) => [...a, ...next]);
    if (fileRef.current) fileRef.current.value = "";
  }

  function send(text: string) {
    const clean = text.trim();
    if ((!clean && attachments.length === 0) || busy) return;
    stick.current = true;
    // Los de texto van dentro del mensaje (el modelo los lee como texto); imágenes y PDF, como archivos.
    const texts = attachments.flatMap((a) => (a.kind === "text" ? [`📎 ${a.name}\n\`\`\`\n${a.text}\n\`\`\``] : []));
    const files = attachments.flatMap((a) => (a.kind === "file" ? [a.part] : []));
    const body = [clean || (files.length ? t.attach.defaultPrompt : ""), ...texts].filter(Boolean).join("\n\n");
    void sendMessage(files.length ? { text: body, files } : { text: body });
    setInput("");
    setAttachments([]);
    setAttachError(null);
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    send(input);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  }

  const last = messages.at(-1);
  const writing = status === "streaming" && last?.role === "assistant";
  const pendingApprovals =
    last?.role === "assistant"
      ? last.parts.map(asToolPart).filter((p): p is ToolPartView => p?.state === "approval-requested" && !!p.approval && !p.approval.isAutomatic)
      : [];

  return (
    <div
      className={
        compact
          ? "flex h-[30rem] flex-col overflow-hidden rounded-xl border border-border bg-surface"
          : "flex h-[calc(100vh-11rem)] min-h-[28rem] flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-surface"
      }
    >
      {/* Cabecera: con quién hablas y qué está haciendo */}
      <header className={`flex items-center gap-3 border-b border-border px-5 py-3 ${compact ? "hidden" : ""}`}>
        <AgentAvatar agent={agent} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium leading-tight">{agent.name}</p>
          <p className="truncate text-xs text-muted">
            {busy ? (
              <span className="text-accent">{writing ? (last?.parts.some((p) => p.type === "text" && p.text) ? t.writing : t.reasoning) : t.thinking}</span>
            ) : (
              <>
                {agent.provider} · <span className="font-mono">{agent.model}</span>
              </>
            )}
          </p>
        </div>
      </header>

      <div
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
        className="flex-1 space-y-5 overflow-y-auto px-5 py-5"
        aria-live="polite"
      >
        {messages.length === 0 && !initialPrompt && (
          <div className="mx-auto flex max-w-lg flex-col items-center gap-3 py-8 text-center">
            <AgentAvatar agent={agent} size="lg" />
            <div>
              <p className="text-lg font-semibold">{t.hello.replace("{name}", agent.name)}</p>
              {agent.description && <p className="mt-1 text-sm text-muted">{agent.description}</p>}
            </div>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {t.suggestions.map((s) => (
                <button key={s} type="button" onClick={() => send(s)} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs hover:border-accent hover:text-accent">
                  <Sparkles aria-hidden className="h-3 w-3" />
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => {
          const mine = m.role === "user";
          const text = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
          return (
            <div key={m.id} className={`group flex gap-3 ${mine ? "flex-row-reverse" : ""}`}>
              {!mine && <AgentAvatar agent={agent} size="sm" />}
              <div className={`flex min-w-0 max-w-[85%] flex-col gap-1 ${mine ? "items-end" : "items-start"}`}>
                <div className={`rounded-2xl px-4 py-2.5 ${mine ? "rounded-tr-sm bg-accent text-accent-foreground" : "rounded-tl-sm bg-background"}`}>
                  {m.parts.map((p, i) => {
                    // Razonamiento del modelo: no se muestra su contenido, solo que está pensando.
                    if (p.type === "reasoning") {
                      return p.state === "streaming" && !text ? (
                        <p key={i} className="flex items-center gap-1.5 text-xs italic text-muted">
                          <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> {t.reasoning}
                        </p>
                      ) : null;
                    }
                    if (p.type === "file") {
                      return p.mediaType.startsWith("image/") ? (
                        // eslint-disable-next-line @next/next/no-img-element -- data URL del propio mensaje
                        <img key={i} src={p.url} alt={p.filename ?? ""} className="mb-1.5 max-h-60 max-w-full rounded-lg border border-white/20 object-contain" />
                      ) : (
                        <p key={i} className="mb-1.5 flex items-center gap-1.5 rounded-md bg-black/10 px-2 py-1 text-xs">
                          <FileText aria-hidden className="h-3.5 w-3.5" /> {p.filename ?? "PDF"}
                        </p>
                      );
                    }
                    if (p.type === "text") {
                      return mine ? (
                        <p key={i} className="whitespace-pre-wrap text-sm">
                          {p.text}
                        </p>
                      ) : (
                        <Markdown key={i} text={p.text} labels={mdLabels} />
                      );
                    }
                    const tool = asToolPart(p);
                    // Propuesta del agente de convertir la charla en tarea: tarjeta para confirmarla.
                    if (tool?.toolName === "propose_task") {
                      return tool.state === "output-available" && tool.output ? (
                        <TaskProposalCard key={tool.toolCallId} proposal={tool.output as ProposalView} lang={lang} t={tp} storageKey={tool.toolCallId} />
                      ) : (
                        <p key={tool.toolCallId} className="flex items-center gap-1.5 text-xs text-muted">
                          <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> {tp.preparing}
                        </p>
                      );
                    }
                    return tool ? (
                      <ToolCall
                        key={tool.toolCallId}
                        part={tool}
                        t={t.tools}
                        busy={busy}
                        canRemember={!isAlwaysAskTool(tool.toolName, sensitivePrefixes)}
                        onDecide={(id, approved, opts) => {
                          if (opts?.remember) remembered.current.add(id);
                          void addToolApprovalResponse({ id, approved, ...(opts?.reason ? { reason: opts.reason } : {}) });
                        }}
                      />
                    ) : null;
                  })}
                  {!mine && writing && m.id === last?.id && <span className="ml-0.5 inline-block h-3.5 w-1.5 translate-y-0.5 bg-accent motion-safe:animate-pulse" aria-hidden />}
                </div>
                {!mine && text && !(writing && m.id === last?.id) && <CopyButton text={text} t={t} />}
              </div>
            </div>
          );
        })}

        {status === "submitted" && (
          <div className="flex gap-3">
            <AgentAvatar agent={agent} size="sm" />
            <div className="flex items-center gap-1 rounded-2xl rounded-tl-sm bg-background px-4 py-3" role="status" aria-label={t.thinking}>
              {[0, 150, 300].map((d) => (
                <span key={d} className="h-1.5 w-1.5 rounded-full bg-muted motion-safe:animate-bounce" style={{ animationDelay: `${d}ms` }} />
              ))}
            </div>
          </div>
        )}
        {code && (
          <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
            {t.errors[code]}
          </p>
        )}
      </div>

      {/* Borrador de tarea (Pasar a tarea) */}
      {draft !== null && (
        <div className="max-h-[60%] overflow-y-auto border-t border-border bg-background/60 p-3">
          {draft === "loading" ? (
            <p className="flex items-center gap-2 text-sm text-muted">
              <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> {tp.drafting}
            </p>
          ) : draft === "error" ? (
            <p role="alert" className="flex items-center justify-between gap-2 text-sm text-danger">
              {tp.draftError}
              <button type="button" onClick={() => setDraft(null)} className="text-xs underline">
                {tp.close}
              </button>
            </p>
          ) : (
            <TaskProposalCard proposal={draft} lang={lang} t={tp} onClose={() => setDraft(null)} />
          )}
        </div>
      )}

      {/* Escribir */}
      <form
        onSubmit={submit}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void addFiles(e.dataTransfer.files);
        }}
        className="flex flex-col gap-2 border-t border-border p-3"
      >
        <BulkApprovals
          count={pendingApprovals.length}
          busy={busy}
          t={t.tools}
          onAll={(approved) => pendingApprovals.forEach((p) => void addToolApprovalResponse({ id: p.approval!.id, approved }))}
        />
        {(attachments.length > 0 || attachError) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {attachments.map((a) => (
              <span key={a.id} className="flex max-w-[14rem] items-center gap-1.5 rounded-lg border border-border bg-background py-1 pr-1 pl-1.5 text-xs">
                {a.kind === "file" && a.part.mediaType.startsWith("image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element -- vista previa local
                  <img src={a.part.url} alt="" className="h-6 w-6 rounded object-cover" />
                ) : (
                  <FileText aria-hidden className="h-4 w-4 text-muted" />
                )}
                <span className="truncate">{a.name}</span>
                <button type="button" aria-label={t.attach.remove} onClick={() => setAttachments((x) => x.filter((y) => y.id !== a.id))} className="rounded p-0.5 text-muted hover:bg-surface hover:text-foreground">
                  <X aria-hidden className="h-3 w-3" />
                </button>
              </span>
            ))}
            {attachError && (
              <span role="alert" className="text-xs text-danger">
                {attachError}
              </span>
            )}
          </div>
        )}
        <div className="flex items-end gap-2 rounded-xl border border-border bg-background p-2 focus-within:ring-2 focus-within:ring-accent">
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            accept={[...ATTACHMENT_TYPES, ".txt,.md,.csv,.tsv,.json,.xml,.yaml,.yml,.html,.css,.js,.ts,.tsx,.jsx,.py,.sql,.log,text/*"].join(",")}
            onChange={(e) => void addFiles(e.target.files)}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            aria-label={t.attach.button}
            title={t.attach.hint}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-foreground disabled:opacity-40"
          >
            <Paperclip aria-hidden className="h-4 w-4" />
          </button>
          <label className="sr-only" htmlFor={inputId}>
            {t.placeholder}
          </label>
          <textarea
            id={inputId}
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            maxLength={20_000}
            placeholder={t.placeholderTo.replace("{name}", agent.name)}
            className="max-h-[200px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none"
          />
          {busy ? (
            <button type="button" onClick={() => stop()} aria-label={t.stop} title={t.stop} className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-surface">
              <Square aria-hidden className="h-3.5 w-3.5 fill-current" />
            </button>
          ) : (
            <button type="submit" disabled={!input.trim() && attachments.length === 0} aria-label={t.send} title={t.send} className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-accent-foreground disabled:opacity-40">
              <ArrowUp aria-hidden className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <p className="text-[11px] text-muted">{t.keysHint}</p>
          <button
            type="button"
            onClick={makeDraft}
            disabled={messages.length === 0 || busy || draft === "loading"}
            title={tp.toTaskHint}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:border-accent hover:text-accent disabled:opacity-40"
          >
            <ClipboardList aria-hidden className="h-3.5 w-3.5" />
            {tp.toTask}
          </button>
        </div>
      </form>
    </div>
  );
}
