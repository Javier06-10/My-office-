import { ArrowDown, ArrowUp, Bot, Check, Crown, DoorOpen, GitBranch, Plus, Sparkles } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { CategoryIcon } from "@/components/category-icon";
import { CreateMenu } from "@/components/create-menu";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { resolveRoomColor } from "@/lib/office/appearance";
import { isTeamCategory } from "@/lib/office/categories";
import { listDepartments } from "@/lib/office/teams";
import { teamsOverview, type TeamOverview } from "@/lib/office/teams-overview";
import { canManage } from "@/lib/org-context";
import { availableProviders } from "@/lib/providers";
import { requireOrg } from "@/lib/session";
import { departmentColorAction, moveDepartmentAction } from "./actions";
import { CreateModals } from "./create-modals";
import { PromptsCard } from "./prompts-card";

export default async function TeamsPage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-8 px-6 py-8">
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Teams lang={lang} dict={dict} />
        </Suspense>
      </main>
    </>
  );
}

const iconButton = "inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-muted hover:bg-background hover:text-foreground disabled:opacity-40";

async function Teams({ lang, dict }: { lang: Locale; dict: Dictionary }) {
  const t = dict.teams;
  const a = dict.appearance;
  const ctx = await requireOrg(lang);
  const [departments, teams, providers] = await Promise.all([
    listDepartments(ctx.organizationId),
    teamsOverview(ctx.organizationId),
    availableProviders(ctx.organizationId),
  ]);
  const manager = canManage(ctx);
  const agentsInTeams = new Set(teams.flatMap((tm) => tm.members.map((m) => m.id))).size;
  const stats = [
    { label: t.statDepartments, value: departments.length },
    { label: t.statTeams, value: teams.length },
    { label: t.statAgents, value: agentsInTeams },
    { label: t.statActive, value: teams.reduce((n, tm) => n + tm.activeTasks, 0) },
  ];

  return (
    <>
      {/* Cabecera */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-semibold tracking-tight">{t.title}</h1>
          <p className="mt-1 text-sm text-muted">{t.subtitle}</p>
        </div>
        {manager && (
          <CreateMenu
            label={dict.office.create}
            options={[
              { href: "?new=team", label: dict.office.createTeam, hint: dict.office.createTeamHint, icon: "team" },
              { href: "?new=department", label: dict.office.createDepartment, hint: dict.office.createDepartmentHint, icon: "department" },
            ]}
          />
        )}
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border border-border bg-surface px-4 py-3">
            <dt className="text-xs text-muted">{s.label}</dt>
            <dd className="mt-0.5 text-2xl font-semibold tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>

      {manager && <PromptsCard lang={lang} t={t} />}

      {departments.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-surface p-10 text-center">
          <Sparkles aria-hidden className="h-6 w-6 text-accent" />
          <p className="font-medium">{t.emptyTitle}</p>
          <p className="max-w-md text-sm text-muted">{t.emptyBody}</p>
          {manager && (
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <Link href="?new=department" scroll={false} className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground">
                {dict.office.createDepartment}
              </Link>
              <Link href="?new=team" scroll={false} className="rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-background">
                {dict.office.createTeam}
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Departamentos con sus equipos */}
      <div className="flex flex-col gap-6">
        {departments.map((d, index) => {
          const own = teams.filter((tm) => tm.departmentId === d.id);
          const color = resolveRoomColor(index, d.color);
          const agents = new Set(own.flatMap((tm) => tm.members.map((m) => m.id))).size;
          return (
            <section key={d.id} className="overflow-hidden rounded-2xl border border-border bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3" style={{ borderLeft: `4px solid ${color}` }}>
                <div className="flex min-w-0 items-center gap-3">
                  <span className="h-3 w-3 shrink-0 rounded-full border border-border" style={{ backgroundColor: color }} aria-hidden />
                  <div className="min-w-0">
                    <h2 className="truncate font-semibold">{d.name}</h2>
                    <p className="text-xs text-muted">
                      {own.length === 1 ? t.oneTeam : t.nTeams.replace("{n}", String(own.length))} ·{" "}
                      {agents === 1 ? t.oneAgent : t.nAgents.replace("{n}", String(agents))}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <Link
                    href={`/${lang}/office/rooms/${d.id}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 font-medium hover:bg-background"
                  >
                    <DoorOpen aria-hidden className="h-3.5 w-3.5" />
                    {t.enterRoom}
                  </Link>
                  {manager && (
                    <>
                      <form action={departmentColorAction} className="flex items-center gap-1">
                        <input type="hidden" name="lang" value={lang} />
                        <input type="hidden" name="departmentId" value={d.id} />
                        <input type="color" name="color" defaultValue={color} aria-label={a.roomColor} title={a.roomColor} className="h-7 w-8 cursor-pointer rounded border border-border bg-surface" />
                        <button type="submit" aria-label={a.roomColor} title={a.roomColor} className={iconButton}>
                          <Check aria-hidden className="h-3.5 w-3.5" />
                        </button>
                      </form>
                      {[-1, 1].map((dir) => (
                        <form key={dir} action={moveDepartmentAction}>
                          <input type="hidden" name="lang" value={lang} />
                          <input type="hidden" name="departmentId" value={d.id} />
                          <input type="hidden" name="direction" value={dir} />
                          <button
                            type="submit"
                            disabled={(dir === -1 && index === 0) || (dir === 1 && index === departments.length - 1)}
                            aria-label={dir === -1 ? a.moveUp : a.moveDown}
                            title={dir === -1 ? a.moveUp : a.moveDown}
                            className={iconButton}
                          >
                            {dir === -1 ? <ArrowUp aria-hidden className="h-3.5 w-3.5" /> : <ArrowDown aria-hidden className="h-3.5 w-3.5" />}
                          </button>
                        </form>
                      ))}
                    </>
                  )}
                </div>
              </div>
              <ul className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
                {own.map((tm) => (
                  <li key={tm.id}>
                    <TeamCard lang={lang} team={tm} dict={dict} />
                  </li>
                ))}
                {manager && (
                  <li>
                    <Link
                      href={`?new=team&department=${d.id}`}
                      scroll={false}
                      className="flex h-full min-h-36 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border text-sm text-muted transition-colors hover:border-accent hover:text-accent"
                    >
                      <Plus aria-hidden className="h-5 w-5" />
                      {t.addTeam}
                    </Link>
                  </li>
                )}
                {!manager && own.length === 0 && <li className="text-sm text-muted">{t.noTeams}</li>}
              </ul>
            </section>
          );
        })}
      </div>

      {!manager && <p className="text-sm text-muted">{t.forbidden}</p>}

      {/* Modales de creación (?new=team | ?new=department): leen la URL, por eso van en Suspense. */}
      {manager && (
        <Suspense>
          <CreateModals
            lang={lang}
            dict={dict}
            departments={departments.map((d, i) => ({ id: d.id, name: d.name, color: resolveRoomColor(i, d.color) }))}
            providers={providers}
          />
        </Suspense>
      )}
    </>
  );
}

/** Tarjeta de un equipo: categoría, estado, descripción, miembros (con el líder) y distintivos. */
function TeamCard({ lang, team, dict }: { lang: Locale; team: TeamOverview; dict: Dictionary }) {
  const t = dict.teams;
  const category = dict.teamCategories[isTeamCategory(team.category) ? team.category : "other"];
  const lead = team.members.find((m) => m.lead);
  const shown = team.members.slice(0, 5);
  const initials = (n: string) =>
    n
      .replace(/[^\p{L}\p{N} ]/gu, " ")
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();

  return (
    <Link
      href={`/${lang}/office/teams/${team.id}`}
      className="group flex h-full min-h-36 flex-col gap-3 rounded-xl border border-border bg-surface p-4 transition hover:-translate-y-0.5 hover:border-accent hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      <div className="flex items-start gap-3">
        <CategoryIcon category={team.category} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-medium group-hover:text-accent">{team.name}</h3>
          <p className="text-xs text-muted">{category}</p>
        </div>
        {team.activeTasks > 0 && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#bbf7d0] bg-[#f0fdf4] px-2 py-0.5 text-[11px] font-medium text-[#166534]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" aria-hidden />
            {t.running.replace("{n}", String(team.activeTasks))}
          </span>
        )}
      </div>

      <p className={`line-clamp-2 text-sm ${team.description ? "" : "text-muted"}`}>{team.description || t.noDescription}</p>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <div className="flex items-center gap-2">
          {team.members.length > 0 ? (
            <>
              <div className="flex -space-x-2">
                {shown.map((m) => (
                  <span
                    key={m.id}
                    title={m.name}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-semibold text-white ring-2 ring-surface"
                    style={{ backgroundColor: m.color }}
                  >
                    {initials(m.name)}
                  </span>
                ))}
                {team.members.length > shown.length && (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-background text-[10px] font-medium text-muted ring-2 ring-surface">
                    +{team.members.length - shown.length}
                  </span>
                )}
              </div>
              {lead && (
                <span className="inline-flex items-center gap-1 text-xs text-muted" title={t.lead}>
                  <Crown aria-hidden className="h-3 w-3 text-[#d97706]" />
                  <span className="max-w-28 truncate">{lead.name}</span>
                </span>
              )}
            </>
          ) : (
            <span className="text-xs text-muted">{t.noMembers}</span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {team.repoFullName && (
            <span className="inline-flex max-w-36 items-center gap-1 rounded-md bg-background px-1.5 py-0.5 font-mono text-[11px] text-muted" title={team.repoFullName}>
              <GitBranch aria-hidden className="h-3 w-3 shrink-0" />
              <span className="truncate">{team.repoFullName.split("/")[1]}</span>
            </span>
          )}
          {team.autonomous && (
            <span className="inline-flex items-center gap-1 rounded-md bg-[#ede9fe] px-1.5 py-0.5 text-[11px] text-[#5b21b6]">
              <Bot aria-hidden className="h-3 w-3" />
              {t.autonomousBadge}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
