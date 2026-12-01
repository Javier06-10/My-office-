import { ArrowUp, Sparkles } from "lucide-react";
import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { resolveAppearance } from "@/lib/office/appearance";
import { PROVIDER_LABELS, type ProviderId } from "@/lib/providers/catalog";
import { newConversationAction } from "./actions";
import { AgentShell } from "./agent-shell";
import { AgentAvatar } from "./c/[conversationId]/chat";

export default async function AgentPage({ params }: PageProps<"/[lang]/office/agents/[agentId]">) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-6 py-6">
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Content lang={lang} dict={dict} params={params} />
        </Suspense>
      </main>
    </>
  );
}

/** Portada del agente: escribir aquí (o elegir una sugerencia) abre una conversación nueva con ese mensaje. */
async function Content({
  lang,
  dict,
  params,
}: {
  lang: Locale;
  dict: Dictionary;
  params: Promise<{ agentId: string }>;
}) {
  const { agentId } = await params;
  const t = dict.chat;
  return (
    <AgentShell lang={lang} dict={dict} agentId={agentId}>
      {(agent) => {
        const view = { name: agent.name, color: resolveAppearance(agent.id, agent.appearance).color };
        const hidden = (
          <>
            <input type="hidden" name="lang" value={lang} />
            <input type="hidden" name="agentId" value={agent.id} />
          </>
        );
        return (
          <div className="flex flex-1 flex-col items-center justify-center gap-6 rounded-2xl border border-border bg-surface p-8">
            <div className="flex max-w-lg flex-col items-center gap-3 text-center">
              <AgentAvatar agent={view} size="lg" />
              <div>
                <h2 className="text-xl font-semibold">{t.hello.replace("{name}", agent.name)}</h2>
                {agent.description && <p className="mt-1 text-sm text-muted">{agent.description}</p>}
                <p className="mt-1 text-xs text-muted">
                  {PROVIDER_LABELS[agent.provider as ProviderId] ?? agent.provider} · <span className="font-mono">{agent.model}</span>
                </p>
              </div>
            </div>
            <form action={newConversationAction} className="w-full max-w-2xl">
              {hidden}
              <div className="flex items-end gap-2 rounded-xl border border-border bg-background p-2 focus-within:ring-2 focus-within:ring-accent">
                <textarea
                  name="prompt"
                  required
                  rows={2}
                  maxLength={4000}
                  aria-label={t.placeholder}
                  placeholder={t.placeholderTo.replace("{name}", agent.name)}
                  className="flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none"
                />
                <button type="submit" aria-label={t.send} title={t.send} className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                  <ArrowUp aria-hidden className="h-4 w-4" />
                </button>
              </div>
            </form>
            <div className="flex max-w-2xl flex-wrap justify-center gap-2">
              {t.suggestions.map((s) => (
                <form key={s} action={newConversationAction}>
                  {hidden}
                  <input type="hidden" name="prompt" value={s} />
                  <button type="submit" className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs hover:border-accent hover:text-accent">
                    <Sparkles aria-hidden className="h-3 w-3" />
                    {s}
                  </button>
                </form>
              ))}
            </div>
          </div>
        );
      }}
    </AgentShell>
  );
}
