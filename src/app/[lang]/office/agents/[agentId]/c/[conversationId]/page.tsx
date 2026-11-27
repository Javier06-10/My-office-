import { notFound } from "next/navigation";
import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { getConversation, loadMessages } from "@/lib/agents";
import { requireOrg } from "@/lib/session";
import { AgentShell } from "../../agent-shell";
import { Chat } from "./chat";

export default async function ConversationPage({
  params,
}: PageProps<"/[lang]/office/agents/[agentId]/c/[conversationId]">) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-6 py-8">
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Content lang={lang} dict={dict} params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function Content({
  lang,
  dict,
  params,
}: {
  lang: Locale;
  dict: Dictionary;
  params: Promise<{ agentId: string; conversationId: string }>;
}) {
  const { agentId, conversationId } = await params;
  const ctx = await requireOrg(lang);
  const conversation = await getConversation(ctx.organizationId, conversationId, ctx.userId);
  if (!conversation || conversation.agentId !== agentId) notFound();
  const initialMessages = await loadMessages(conversation.id);

  return (
    <AgentShell lang={lang} dict={dict} agentId={agentId} activeConversationId={conversation.id}>
      {(agent) => (
        <Chat conversationId={conversation.id} agentName={agent.name} initialMessages={initialMessages} t={dict.chat} />
      )}
    </AgentShell>
  );
}
