import { notFound } from "next/navigation";
import { sensitiveToolPrefixes } from "@/lib/connectors";
import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { getConversation, loadMessages } from "@/lib/agents";
import { resolveAppearance } from "@/lib/office/appearance";
import { PROVIDER_LABELS, type ProviderId } from "@/lib/providers/catalog";
import { requireOrg } from "@/lib/session";
import { AgentShell } from "../../agent-shell";
import { Chat } from "./chat";

export default async function ConversationPage({
  params,
  searchParams,
}: PageProps<"/[lang]/office/agents/[agentId]/c/[conversationId]">) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-6 py-6">
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Content lang={lang} dict={dict} params={params} searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function Content({
  lang,
  dict,
  params,
  searchParams,
}: {
  lang: Locale;
  dict: Dictionary;
  params: Promise<{ agentId: string; conversationId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ agentId, conversationId }, q] = await Promise.all([params, searchParams]);
  const ctx = await requireOrg(lang);
  const conversation = await getConversation(ctx.organizationId, conversationId, ctx.userId);
  if (!conversation || conversation.agentId !== agentId) notFound();
  const [initialMessages, sensitivePrefixes] = await Promise.all([loadMessages(conversation.id), sensitiveToolPrefixes(ctx.organizationId)]);
  const initialPrompt = typeof q.q === "string" ? q.q.slice(0, 4000) : undefined;

  return (
    <AgentShell lang={lang} dict={dict} agentId={agentId} activeConversationId={conversation.id}>
      {(agent) => (
        <Chat
          conversationId={conversation.id}
          agent={{
            name: agent.name,
            color: resolveAppearance(agent.id, agent.appearance).color,
            model: agent.model,
            provider: PROVIDER_LABELS[agent.provider as ProviderId] ?? agent.provider,
            description: agent.description,
          }}
          initialMessages={initialMessages}
          initialPrompt={initialPrompt}
          t={dict.chat}
          tp={dict.taskProposal}
          sensitivePrefixes={sensitivePrefixes}
        />
      )}
    </AgentShell>
  );
}
