"use client";

import { BookOpen, Brain, Loader2, Plus, ShieldCheck, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { KNOWLEDGE_LIMITS, MEMORY_LIMITS } from "@/lib/agent-memory-limits";
import { classifyTool, isAlwaysAskTool } from "@/lib/mcp/policy";
import type { ToolPolicy } from "@/lib/providers/params";
import { humanizeTool } from "@/components/tool-call";
import { addKnowledgeAction, addMemoryAction, deleteKnowledgeAction, deleteMemoryAction, saveToolPolicyAction } from "./actions";

type T = Dictionary["agentCapabilities"];
type Group = { serverId: string; serverName: string; viaTeam: boolean; tools: { name: string; raw: string }[] };

const field =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent";

function Section({ icon, title, hint, children }: { icon: ReactNode; title: string; hint: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
      <div>
        <h3 className="flex items-center gap-2 font-medium">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-background text-accent">{icon}</span>
          {title}
        </h3>
        <p className="mt-1 text-xs text-muted">{hint}</p>
      </div>
      {children}
    </section>
  );
}

const KIND_CLS = { read: "bg-[#e0f2fe] text-[#075985]", write: "bg-[#fef3c7] text-[#92400e]", destructive: "bg-[#fee2e2] text-[#991b1b]" } as const;

/** Permiso por herramienta: por defecto (lee solo, pregunta al escribir), permitir siempre, preguntar o bloquear. */
export function ToolPermissions({
  lang,
  agentId,
  groups,
  policy,
  sensitivePrefixes,
  t,
}: {
  lang: Locale;
  agentId: string;
  groups: Group[];
  policy: Record<string, ToolPolicy>;
  sensitivePrefixes: string[];
  t: T;
}) {
  const router = useRouter();
  const [value, setValue] = useState<Record<string, ToolPolicy>>(policy);
  const [saved, setSaved] = useState<"idle" | "ok" | "error">("idle");
  const [pending, start] = useTransition();
  const total = groups.reduce((n, g) => n + g.tools.length, 0);
  const setOne = (name: string, v: ToolPolicy | "") =>
    setValue((cur) => {
      const next = { ...cur };
      if (v) next[name] = v;
      else delete next[name];
      return next;
    });

  return (
    <Section icon={<ShieldCheck aria-hidden className="h-4 w-4" />} title={t.permissions} hint={t.permissionsHint}>
      <p className="-mt-2 text-xs text-muted">{t.lockedNote}</p>
      {groups.length === 0 ? (
        <p className="text-sm text-muted">{t.noConnectors}</p>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map((g) => (
            <div key={g.serverId} className="flex flex-col gap-1.5">
              <p className="text-sm font-medium">
                {g.serverName} {g.viaTeam && <span className="text-xs font-normal text-muted">· {t.viaTeam}</span>}
              </p>
              {g.tools.length === 0 ? (
                <p className="text-xs text-muted">{t.noToolList}</p>
              ) : (
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {g.tools.map((tool) => {
                    const kind = classifyTool(tool.raw);
                    return (
                      <li key={tool.name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] ${KIND_CLS[kind]}`}>{t.kind[kind]}</span>
                          <span className="truncate" title={tool.raw}>
                            {humanizeTool(tool.raw).action}
                          </span>
                        </span>
                        <select
                          aria-label={tool.raw}
                          value={value[tool.name] ?? ""}
                          onChange={(e) => setOne(tool.name, e.target.value as ToolPolicy | "")}
                          className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                        >
                          <option value="">{kind === "read" ? t.policyDefaultRead : t.policyDefaultWrite}</option>
                          <option value="allow" disabled={isAlwaysAskTool(tool.name, sensitivePrefixes)}>
                            {isAlwaysAskTool(tool.name, sensitivePrefixes) ? t.policyLocked : t.policy.allow}
                          </option>
                          <option value="ask">{t.policy.ask}</option>
                          <option value="block">{t.policy.block}</option>
                        </select>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
          {total > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    // Solo las de herramientas que siguen existiendo (las de conectores retirados se descartan).
                    const known = new Set(groups.flatMap((g) => g.tools.map((x) => x.name)));
                    const clean = Object.fromEntries(Object.entries(value).filter(([k]) => known.has(k)));
                    setSaved((await saveToolPolicyAction({ lang, agentId, policy: clean })) ? "ok" : "error");
                    router.refresh();
                  })
                }
                className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60"
              >
                {t.save}
              </button>
              {saved !== "idle" && <span className={`text-sm ${saved === "ok" ? "text-muted" : "text-danger"}`}>{saved === "ok" ? t.saved : t.error}</span>}
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

type Memory = { id: string; content: string; source: string; createdAt: string };

export function MemoryPanel({ lang, agentId, memories, t }: { lang: Locale; agentId: string; memories: Memory[]; t: T }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Section icon={<Brain aria-hidden className="h-4 w-4" />} title={`${t.memory} (${memories.length}/${MEMORY_LIMITS.maxItems})`} hint={t.memoryHint}>
      {memories.length === 0 ? (
        <p className="text-sm text-muted">{t.memoryEmpty}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {memories.map((m) => (
            <li key={m.id} className="flex items-start justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
              <span className="min-w-0">
                {m.content}
                <span className="ml-2 text-xs text-muted">· {m.source === "user" ? t.byYou : t.byAgent}</span>
              </span>
              <button
                type="button"
                aria-label={t.delete}
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    await deleteMemoryAction({ lang, agentId, id: m.id });
                    router.refresh();
                  })
                }
                className="shrink-0 rounded p-1 text-muted hover:bg-danger/5 hover:text-danger"
              >
                <Trash2 aria-hidden className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          start(async () => {
            const r = await addMemoryAction({ lang, agentId, content: text });
            if (r.ok) setText("");
            setError(r.ok ? null : r.error === "full" ? t.memoryFull : t.error);
            router.refresh();
          });
        }}
        className="flex gap-2"
      >
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={MEMORY_LIMITS.maxChars} placeholder={t.memoryPlaceholder} className={field} />
        <button type="submit" disabled={pending || !text.trim()} className="flex shrink-0 items-center gap-1 rounded-md border border-border px-3 text-sm hover:border-accent hover:text-accent disabled:opacity-50">
          {pending ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Plus aria-hidden className="h-4 w-4" />} {t.add}
        </button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </Section>
  );
}

type Knowledge = { id: string; title: string; chars: number };

export function KnowledgePanel({ lang, agentId, items, t }: { lang: Locale; agentId: string; items: Knowledge[]; t: T }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const used = items.reduce((n, k) => n + k.chars, 0);

  async function load(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    if (text.length > KNOWLEDGE_LIMITS.maxChars) {
      setError(t.tooBig);
      return;
    }
    setContent(text);
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, "").slice(0, KNOWLEDGE_LIMITS.maxTitle));
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <Section
      icon={<BookOpen aria-hidden className="h-4 w-4" />}
      title={`${t.knowledge} (${items.length}/${KNOWLEDGE_LIMITS.maxItems})`}
      hint={t.knowledgeHint.replace("{used}", used.toLocaleString(lang)).replace("{max}", KNOWLEDGE_LIMITS.maxTotalChars.toLocaleString(lang))}
    >
      {items.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {items.map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
              <span className="min-w-0 truncate">
                <span className="font-medium">{k.title}</span>
                <span className="ml-2 text-xs text-muted">{t.chars.replace("{n}", k.chars.toLocaleString(lang))}</span>
              </span>
              <button
                type="button"
                aria-label={t.delete}
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    await deleteKnowledgeAction({ lang, agentId, id: k.id });
                    router.refresh();
                  })
                }
                className="shrink-0 rounded p-1 text-muted hover:bg-danger/5 hover:text-danger"
              >
                <Trash2 aria-hidden className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await addKnowledgeAction({ lang, agentId, title, content });
            if (r.ok) {
              setTitle("");
              setContent("");
            }
            setError(r.ok ? null : r.error === "full" ? t.knowledgeFull : r.error === "too_big" ? t.tooBig : t.error);
            router.refresh();
          });
        }}
        className="flex flex-col gap-2"
      >
        <div className="flex gap-2">
          <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={KNOWLEDGE_LIMITS.maxTitle} placeholder={t.titlePlaceholder} className={field} />
          <input ref={fileRef} type="file" accept=".txt,.md,.markdown,.csv,.tsv,.json,.xml,.yaml,.yml,.html,text/*" className="hidden" onChange={(e) => void load(e.target.files?.[0])} />
          <button type="button" onClick={() => fileRef.current?.click()} className="flex shrink-0 items-center gap-1 rounded-md border border-border px-3 text-sm hover:border-accent hover:text-accent">
            <Upload aria-hidden className="h-4 w-4" /> {t.upload}
          </button>
        </div>
        <textarea value={content} onChange={(e) => setContent(e.target.value)} required rows={5} maxLength={KNOWLEDGE_LIMITS.maxChars} placeholder={t.contentPlaceholder} className={`${field} font-mono text-xs`} />
        <div className="flex items-center gap-3">
          <button type="submit" disabled={pending || !title.trim() || !content.trim()} className="flex items-center gap-1 rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-50">
            {pending ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Plus aria-hidden className="h-4 w-4" />} {t.addDoc}
          </button>
          {error && (
            <span role="alert" className="text-sm text-danger">
              {error}
            </span>
          )}
        </div>
      </form>
    </Section>
  );
}
