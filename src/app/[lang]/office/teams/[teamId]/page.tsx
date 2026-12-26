import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { listAgents } from "@/lib/agents";
import type { TaskStatus } from "@/lib/office/events";
import { getTeam, listTasks, teamMembers } from "@/lib/office/teams";
import { canManage } from "@/lib/org-context";
import { PROVIDER_LABELS, type ProviderId } from "@/lib/providers/catalog";
import { requireOrg } from "@/lib/session";
import { deleteTeamAction, setTeamCategoryAction } from "../actions";
import { isTeamCategory, TEAM_CATEGORIES } from "@/lib/office/categories";
import { TaskForm } from "../forms";
import { getPresident } from "@/lib/office/president";
import { listSkills, teamSkills } from "@/lib/skills";
import { DirectionForm, TeamSkillsForm } from "./direction-form";
import { MembersForm } from "./members-form";
import { NewMemberForm } from "./new-member-form";
import { SuggestedAgents } from "./suggested-agents";
import { TeamModelForm } from "./team-model-form";
import { availableProviders } from "@/lib/providers";
import { TeamCodeForm } from "../code-forms";
import { sandboxKind } from "@/lib/workspace";
import { StatusBadge } from "@/components/status-badge";

export default async function TeamPage({ params }: PageProps<"/[lang]/office/teams/[teamId]">) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 py-10">
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Content lang={lang} dict={dict} params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function Content({ lang, dict, params }: { lang: Locale; dict: Dictionary; params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  const ctx = await requireOrg(lang);
  const team = await getTeam(ctx.organizationId, teamId);
  if (!team) notFound();
  const [members, agents, tasks, providers, president, skills, linkedSkills] = await Promise.all([
    teamMembers(ctx.organizationId, team.id),
    listAgents(ctx.organizationId),
    listTasks(ctx.organizationId, team.id),
    availableProviders(ctx.organizationId),
    getPresident(ctx.organizationId),
    listSkills(ctx.organizationId),
    teamSkills(ctx.organizationId, team.id),
  ]);
  const manager = canManage(ctx);
  const t = dict.teams;

  const memberIds = members.map((m) => m.agentId);
  const category = isTeamCategory(team.category) ? team.category : "other";
  const area = dict.teamCategories[category];
  const areaOf = new Map(agents.map((a) => [a.id, a.category]));
  const others = agents.filter((a) => !memberIds.includes(a.id));
  // Miembros primero (en su orden), luego los agentes de esta área y al final el resto.
  const rows = [
    ...members.map((m) => ({ agentId: m.agentId, name: m.name, member: true, role: m.role, provider: m.provider, model: m.model, sameArea: areaOf.get(m.agentId) === category })),
    ...[...others.filter((a) => a.category === category), ...others.filter((a) => a.category !== category)].map((a) => ({
      agentId: a.id,
      name: a.name,
      member: false,
      role: "",
      provider: a.provider,
      model: a.model,
      sameArea: a.category === category,
    })),
  ].map((r) => ({ ...r, detail: `${PROVIDER_LABELS[r.provider as ProviderId] ?? r.provider} · ${r.model}` }));
  const sameAreaAvailable = others.filter((a) => a.category === category).map((a) => ({ id: a.id, name: a.name, role: a.description }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href={`/${lang}/office/teams`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
            <ArrowLeft aria-hidden className="h-4 w-4" /> {t.back}
          </Link>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">{team.name}</h1>
          {team.description && <p className="text-sm text-muted">{team.description}</p>}
          {manager ? (
            <form action={setTeamCategoryAction} className="mt-2 flex items-center gap-2 text-sm">
              <input type="hidden" name="lang" value={lang} />
              <input type="hidden" name="teamId" value={team.id} />
              <label className="flex items-center gap-2 text-muted">
                {t.category}
                <select
                  name="category"
                  defaultValue={isTeamCategory(team.category) ? team.category : "other"}
                  className="rounded-md border border-border bg-background px-2 py-1 text-foreground"
                >
                  {TEAM_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {dict.teamCategories[c]}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="rounded-md border border-border px-2 py-1 text-xs">
                {t.changeCategory}
              </button>
            </form>
          ) : (
            <p className="mt-2 text-sm text-muted">
              {t.category}: {dict.teamCategories[isTeamCategory(team.category) ? team.category : "other"]}
            </p>
          )}
        </div>
        {manager && (
          <form action={deleteTeamAction}>
            <input type="hidden" name="lang" value={lang} />
            <input type="hidden" name="teamId" value={team.id} />
            <ConfirmSubmit message={t.deleteConfirm} className="text-sm text-danger hover:underline">
              {t.delete}
            </ConfirmSubmit>
          </form>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          {members.length > 0 ? (
            <TaskForm lang={lang} teamId={team.id} t={t} />
          ) : (
            <p className="rounded-xl border border-border bg-surface p-5 text-sm text-muted">{t.needMembers}</p>
          )}
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-medium uppercase tracking-wide text-muted">{t.tasks}</h2>
            {tasks.length === 0 && <p className="text-sm text-muted">{t.noTasks}</p>}
            <ul className="flex flex-col gap-2">
              {tasks.map((tk) => (
                <li key={tk.id}>
                  <Link
                    href={`/${lang}/office/teams/${team.id}/tasks/${tk.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3 hover:border-accent"
                  >
                    <span className="min-w-0 truncate text-sm font-medium">
                      {tk.title}
                      {tk.priority !== 1 && <span className="ml-2 text-xs font-normal text-muted">{t.priorities[tk.priority === 0 ? "0" : "2"]}</span>}
                      {tk.parentTaskId && <span className="ml-2 text-xs font-normal text-muted">{dict.direction.subtask}</span>}
                    </span>
                    <StatusBadge status={tk.status} label={dict.task.status[tk.status as TaskStatus] ?? tk.status} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
        {manager ? (
          <div className="flex flex-col gap-6">
            <SuggestedAgents
              lang={lang}
              teamId={team.id}
              area={area}
              catalog={dict.categoryAgents[category]}
              existing={sameAreaAvailable}
              memberNames={members.map((m) => m.name)}
              providers={providers}
              t={dict.suggested}
              tm={dict.newMember}
            />
            <MembersForm lang={lang} teamId={team.id} rows={rows} leadAgentId={team.leadAgentId} t={t} ts={dict.suggested} />
            <DirectionForm
              lang={lang}
              teamId={team.id}
              presidentName={president?.name ?? null}
              current={{ managed: team.presidentManaged, maxActiveTasks: team.maxActiveTasks, budgetUsd: team.taskBudgetMicros === null ? null : team.taskBudgetMicros / 1_000_000 }}
              t={dict.direction}
              tm={t}
            />
            <TeamSkillsForm
              lang={lang}
              teamId={team.id}
              skills={skills.map((s) => ({ id: s.id, name: s.name, description: s.description, checked: linkedSkills.some((l) => l.id === s.id) }))}
              t={dict.direction}
              tm={t}
            />
            {providers.length > 0 && members.length > 0 && (
              <TeamModelForm
                lang={lang}
                teamId={team.id}
                members={members.map((m) => ({ provider: m.provider, model: m.model }))}
                providers={providers}
                t={dict.teamModel}
              />
            )}
            {providers.length > 0 && <NewMemberForm lang={lang} teamId={team.id} providers={providers} t={dict.newMember} />}
            <TeamCodeForm
              lang={lang}
              teamId={team.id}
              current={{ workspace: team.workspace, repoFullName: team.repoFullName, baseBranch: team.baseBranch, autoPr: team.autoPr }}
              sandbox={sandboxKind()}
              t={dict.repo}
              ti={dict.importRepo}
            />
          </div>
        ) : (
          <section className="rounded-xl border border-border bg-surface p-5">
            <h2 className="mb-2 font-medium">{t.members}</h2>
            <ul className="text-sm">
              {members.map((m) => (
                <li key={m.agentId}>
                  {m.name}
                  {m.role && <span className="text-muted"> · {m.role}</span>}
                  {m.agentId === team.leadAgentId && <span className="text-muted"> · {t.lead}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
