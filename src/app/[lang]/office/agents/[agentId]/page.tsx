import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { AgentShell } from "./agent-shell";

export default async function AgentPage({ params }: PageProps<"/[lang]/office/agents/[agentId]">) {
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
  params: Promise<{ agentId: string }>;
}) {
  const { agentId } = await params;
  return (
    <AgentShell lang={lang} dict={dict} agentId={agentId}>
      {(agent) => (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-surface p-10 text-center">
          {agent.description && <p className="max-w-md text-sm">{agent.description}</p>}
          <p className="max-w-md text-sm text-muted">{dict.chat.empty}</p>
        </div>
      )}
    </AgentShell>
  );
}
