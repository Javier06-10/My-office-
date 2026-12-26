import { Suspense } from "react";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { canManage } from "@/lib/org-context";
import { requireOrg } from "@/lib/session";
import Link from "next/link";
import { listTeams } from "@/lib/office/teams";
import { getSkill, listSkills, skillUsage } from "@/lib/skills";
import { skillMarkdown } from "@/lib/skills/parse";
import { deleteSkillAction, saveSkillTeamsAction } from "./actions";
import { SkillForm } from "./skill-form";

export default async function SkillsPage({ searchParams }: PageProps<"/[lang]/office/settings/skills">) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-10">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{dict.skills.title}</h1>
          <p className="mt-1 text-sm text-muted">{dict.skills.subtitle}</p>
        </div>
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Skills lang={lang} t={dict.skills} searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function Skills({ lang, t, searchParams }: { lang: Locale; t: Dictionary["skills"]; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireOrg(lang);
  const manager = canManage(ctx);
  const { edit } = await searchParams;
  const [skills, usage, teams, editing] = await Promise.all([
    listSkills(ctx.organizationId),
    skillUsage(ctx.organizationId),
    listTeams(ctx.organizationId),
    manager && typeof edit === "string" ? getSkill(ctx.organizationId, edit) : null,
  ]);
  return (
    <div className="flex flex-col gap-6">
      {skills.length === 0 ? (
        <p className="text-sm text-muted">{t.empty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {skills.map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-4 rounded-xl border border-border bg-surface p-4">
              <div className="min-w-0 flex-1">
                <code className="break-words font-mono text-sm font-medium">{s.name}</code>
                <p className="mt-1 text-sm text-muted">{s.description}</p>
                <SkillUse t={t} teams={usage.teams.filter((u) => u.skillId === s.id)} agents={usage.agents.filter((u) => u.skillId === s.id)} />
                {manager && teams.length > 0 && (
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer text-muted">{t.assignTeams}</summary>
                    <form action={saveSkillTeamsAction} className="mt-2 flex flex-col gap-2">
                      <input type="hidden" name="lang" value={lang} />
                      <input type="hidden" name="skillId" value={s.id} />
                      {teams.map((tm) => {
                        const on = usage.teams.some((u) => u.skillId === s.id && u.id === tm.id);
                        return (
                          <label key={`${tm.id}-${on}`} className="flex items-center gap-2">
                            <input type="checkbox" name="teamIds" value={tm.id} defaultChecked={on} /> {tm.name}
                          </label>
                        );
                      })}
                      <div>
                        <button type="submit" className="rounded-md border border-border px-3 py-1.5 text-sm">
                          {t.saveTeams}
                        </button>
                      </div>
                    </form>
                  </details>
                )}
              </div>
              {manager && (
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <Link href={`/${lang}/office/settings/skills?edit=${s.id}#skill-form`} className="text-sm text-muted hover:underline">
                    {t.edit}
                  </Link>
                  <form action={deleteSkillAction}>
                    <input type="hidden" name="lang" value={lang} />
                    <input type="hidden" name="skillId" value={s.id} />
                    <ConfirmSubmit message={t.deleteConfirm} className="text-sm text-danger hover:underline">
                      {t.delete}
                    </ConfirmSubmit>
                  </form>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {manager ? (
        <div id="skill-form">
          <SkillForm key={editing?.id ?? "new"} lang={lang} t={t} source={editing ? skillMarkdown(editing) : undefined} />
        </div>
      ) : (
        <p className="text-sm text-muted">{t.readOnly}</p>
      )}
    </div>
  );
}

function SkillUse({ t, teams, agents }: { t: Dictionary["skills"]; teams: { id: string; name: string }[]; agents: { id: string; name: string }[] }) {
  if (teams.length + agents.length === 0) return <p className="mt-2 text-xs text-muted">{t.unused}</p>;
  return (
    <p className="mt-2 text-xs text-muted">
      {teams.length > 0 && `${t.usedByTeams}: ${teams.map((x) => x.name).join(", ")}. `}
      {agents.length > 0 && `${t.usedByAgents}: ${agents.map((x) => x.name).join(", ")}.`}
    </p>
  );
}
