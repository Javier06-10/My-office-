import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { getAgent, listConversations } from "@/lib/agents";
import { canManage } from "@/lib/org-context";
import { PROVIDER_LABELS, type ProviderId } from "@/lib/providers/catalog";
import { requireOrg } from "@/lib/session";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { deleteAgentAction, newConversationAction } from "./actions";

type Props = {
  lang: Locale;
  dict: Dictionary;
  agentId: string;
  activeConversationId?: string;
  children: (agent: NonNullable<Awaited<ReturnType<typeof getAgent>>>) => ReactNode;
};

/** Barra lateral del agente (conversaciones) + contenido. Lee la sesión: va dentro de un Suspense. */
export async function AgentShell({ lang, dict, agentId, activeConversationId, children }: Props) {
  const ctx = await requireOrg(lang);
  const agent = await getAgent(ctx.organizationId, agentId);
  if (!agent) notFound();
  const conversations = await listConversations(ctx.organizationId, agent.id, ctx.userId);
  const t = dict.agent;

  return (
    <div className="grid min-h-0 flex-1 gap-6 md:grid-cols-[16rem_1fr]">
      <aside className="flex flex-col gap-4">
        <Link href={`/${lang}/office`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeft aria-hidden className="h-4 w-4" /> {t.backToOffice}
        </Link>
        <div>
          <h1 className="text-xl font-semibold">{agent.name}</h1>
          <p className="text-xs text-muted">
            {PROVIDER_LABELS[agent.provider as ProviderId] ?? agent.provider} · {agent.model}
          </p>
        </div>
        <form action={newConversationAction}>
          <input type="hidden" name="lang" value={lang} />
          <input type="hidden" name="agentId" value={agent.id} />
          <button
            type="submit"
            className="w-full rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-foreground"
          >
            {t.newConversation}
          </button>
        </form>
        <nav aria-label={t.conversations} className="flex flex-col gap-1">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted">{t.conversations}</h2>
          {conversations.length === 0 && <p className="text-sm text-muted">{t.noConversations}</p>}
          {conversations.map((c) => (
            <Link
              key={c.id}
              href={`/${lang}/office/agents/${agent.id}/c/${c.id}`}
              aria-current={c.id === activeConversationId ? "page" : undefined}
              className={`truncate rounded-md px-2 py-1.5 text-sm ${
                c.id === activeConversationId ? "bg-surface font-medium" : "text-muted hover:text-foreground"
              }`}
            >
              {c.title || t.untitled}
            </Link>
          ))}
        </nav>
        {canManage(ctx) && (
          <Link href={`/${lang}/office/agents/${agent.id}/settings`} className="text-sm text-muted underline">
            {dict.agentSettings.link}
          </Link>
        )}
        {canManage(ctx) && (
          <form action={deleteAgentAction} className="mt-auto">
            <input type="hidden" name="lang" value={lang} />
            <input type="hidden" name="agentId" value={agent.id} />
            <ConfirmSubmit message={t.deleteConfirm} className="text-sm text-danger hover:underline">
              {t.delete}
            </ConfirmSubmit>
          </form>
        )}
      </aside>
      <section className="flex min-h-0 flex-col">{children(agent)}</section>
    </div>
  );
}
