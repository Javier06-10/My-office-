import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { getAgent } from "@/lib/agents";
import { agentMcpServerIds, agentToolCatalog, listMcpServers } from "@/lib/mcp";
import { listKnowledge, listMemories } from "@/lib/agent-memory";
import { getPresident } from "@/lib/board";
import { sensitiveToolPrefixes } from "@/lib/connectors";
import { KnowledgePanel, MemoryPanel, ToolPermissions } from "./agent-capabilities";
import { canManage } from "@/lib/org-context";
import { requireOrg } from "@/lib/session";
import { agentSkills, listSkills } from "@/lib/skills";
import { AgentShell } from "../agent-shell";
import { AgentConfigForm } from "./agent-config-form";
import { AgentToolsForm } from "./agent-tools-form";
import { availableProviders } from "@/lib/providers";
import { parseParams } from "@/lib/providers/params";
import { AppearanceForm } from "./appearance-form";
import { resolveAppearance } from "@/lib/office/appearance";

export default async function AgentSettingsPage({ params }: PageProps<"/[lang]/office/agents/[agentId]/settings">) {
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
  const ctx = await requireOrg(lang);
  const agent = await getAgent(ctx.organizationId, agentId);
  if (!agent) notFound();
  if (!canManage(ctx)) redirect(`/${lang}/office/agents/${agent.id}`);

  const [skills, linkedSkills, servers, linkedServers, providers, toolGroups, memories, knowledge, sensitivePrefixes] = await Promise.all([
    listSkills(ctx.organizationId),
    agentSkills(ctx.organizationId, agent.id),
    listMcpServers(ctx.organizationId),
    agentMcpServerIds(ctx.organizationId, agent.id),
    availableProviders(ctx.organizationId),
    getPresident(ctx.organizationId).then((p) => agentToolCatalog(ctx.organizationId, agent.id, { allConnectors: p?.id === agent.id })),
    listMemories(ctx.organizationId, agent.id),
    listKnowledge(ctx.organizationId, agent.id),
    sensitiveToolPrefixes(ctx.organizationId),
  ]);
  const linkedSkillIds = new Set(linkedSkills.map((s) => s.id));

  return (
    <AgentShell lang={lang} dict={dict} agentId={agent.id}>
      {() => (
        <div className="flex flex-col gap-4">
          <h2 className="text-2xl font-semibold tracking-tight">{dict.agentSettings.title}</h2>
          <AgentConfigForm
            lang={lang}
            providers={providers}
            t={dict.agentConfig}
            agent={{
              id: agent.id,
              name: agent.name,
              description: agent.description,
              provider: agent.provider,
              model: agent.model,
              systemPrompt: agent.systemPrompt,
              temperature: agent.temperature,
              params: parseParams(agent.params),
            }}
          />
          <AppearanceForm
            lang={lang}
            agentId={agent.id}
            current={resolveAppearance(agent.id, agent.appearance)}
            t={dict.appearance}
          />
          <AgentToolsForm
            lang={lang}
            agentId={agent.id}
            t={dict.agentSettings}
            skills={skills.map((s) => ({
              id: s.id,
              label: s.name,
              detail: s.description,
              checked: linkedSkillIds.has(s.id),
            }))}
            servers={servers.map((s) => ({
              id: s.id,
              label: s.name,
              detail: s.url,
              checked: linkedServers.includes(s.id),
            }))}
          />
          <ToolPermissions lang={lang} agentId={agent.id} groups={toolGroups} policy={parseParams(agent.params).toolPolicy ?? {}} sensitivePrefixes={sensitivePrefixes} t={dict.agentCapabilities} />
          <MemoryPanel
            lang={lang}
            agentId={agent.id}
            memories={memories.map((m) => ({ id: m.id, content: m.content, source: m.source, createdAt: m.createdAt.toISOString() }))}
            t={dict.agentCapabilities}
          />
          <KnowledgePanel lang={lang} agentId={agent.id} items={knowledge.map((k) => ({ id: k.id, title: k.title, chars: k.content.length }))} t={dict.agentCapabilities} />
        </div>
      )}
    </AgentShell>
  );
}
