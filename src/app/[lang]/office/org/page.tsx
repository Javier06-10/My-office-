import { Building, Crown, DoorOpen, Gavel, Plus, UserX } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { CategoryIcon } from "@/components/category-icon";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { listAgents } from "@/lib/agents";
import { auth } from "@/lib/auth";
import { getPresident } from "@/lib/board";
import { resolveAppearance, resolveRoomColor } from "@/lib/office/appearance";
import { isTeamCategory } from "@/lib/office/categories";
import { listDepartments } from "@/lib/office/teams";
import { teamsOverview, type TeamOverview } from "@/lib/office/teams-overview";
import { canManage } from "@/lib/org-context";
import { requireOrg } from "@/lib/session";

export default async function OrgChartPage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="flex w-full flex-1 flex-col gap-6 px-6 py-8">
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <OrgChart lang={lang} dict={dict} />
        </Suspense>
      </main>
    </>
  );
}

function initials(name: string) {
  return name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function Avatar({ name, color, size = "sm" }: { name: string; color: string; size?: "sm" | "md" }) {
  const box = size === "md" ? "h-9 w-9 text-xs" : "h-7 w-7 text-[10px]";
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${box}`} style={{ backgroundColor: color }} aria-hidden>
      {initials(name)}
    </span>
  );
}

/** Líneas del árbol: cada rama baja de una barra horizontal que une a los hermanos (CSS puro). */
const BRANCH =
  "relative px-3 pt-8 before:absolute before:left-0 before:right-0 before:top-0 before:border-t-2 before:border-border first:before:left-1/2 last:before:right-1/2 after:absolute after:left-1/2 after:top-0 after:h-8 after:border-l-2 after:border-border";

async function OrgChart({ lang, dict }: { lang: Locale; dict: Dictionary }) {
  const t = dict.org;
  const ctx = await requireOrg(lang);
  const [org, departments, teams, agents, president] = await Promise.all([
    auth.api.getFullOrganization({ headers: await headers() }),
    listDepartments(ctx.organizationId),
    teamsOverview(ctx.organizationId),
    listAgents(ctx.organizationId),
    getPresident(ctx.organizationId),
  ]);
  const manager = canManage(ctx);
  const inTeams = new Set(teams.flatMap((tm) => tm.members.map((m) => m.id)));
  const unassigned = agents.filter((a) => !inTeams.has(a.id) && a.id !== president?.id);
  const count = (n: number, one: string, many: string) => (n === 1 ? one : many.replace("{n}", String(n)));

  return (
    <>
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-semibold tracking-tight">{t.title}</h1>
          <p className="mt-1 text-sm text-muted">{t.subtitle}</p>
        </div>
        {manager && (
          <div className="flex gap-2">
            <Link href={`/${lang}/office/teams?new=department`} className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium hover:bg-background">
              <Plus aria-hidden className="h-4 w-4" />
              {dict.office.createDepartment}
            </Link>
            <Link href={`/${lang}/office/teams?new=team`} className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-foreground">
              <Plus aria-hidden className="h-4 w-4" />
              {dict.office.createTeam}
            </Link>
          </div>
        )}
      </div>

      {/* El árbol puede ser más ancho que la pantalla: se desplaza en horizontal. */}
      <div className="overflow-x-auto rounded-2xl border border-border bg-surface/60 p-8">
        <div className="mx-auto flex w-max min-w-full flex-col items-center">
          {/* Empresa */}
          <div className="flex items-center gap-3 rounded-2xl border-2 border-accent bg-surface px-5 py-4 shadow-sm">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-accent-foreground" aria-hidden>
              <Building className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{t.company}</p>
              <p className="text-lg font-semibold leading-tight">{org?.name ?? "—"}</p>
              <p className="text-xs text-muted">
                {count(departments.length, t.oneDepartment, t.nDepartments)} · {count(teams.length, t.oneTeam, t.nTeams)} ·{" "}
                {count(agents.length, t.oneAgent, t.nAgents)}
              </p>
            </div>
          </div>

          {/* Presidencia: debajo de la empresa y por encima de los departamentos */}
          <div className="h-8 border-l-2 border-border" aria-hidden />
          <Link
            href={`/${lang}/office/meetings`}
            className="group flex items-center gap-3 rounded-2xl border-2 border-[#fde68a] bg-surface px-4 py-3 shadow-sm transition-colors hover:border-[#f59e0b]"
          >
            {president ? (
              <Avatar name={president.name} color={resolveAppearance(president.id, president.appearance).color} size="md" />
            ) : (
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#fef3c7] text-[#b45309]" aria-hidden>
                <Crown className="h-4 w-4" />
              </span>
            )}
            <div>
              <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-[#b45309]">
                <Crown aria-hidden className="h-3 w-3" /> {dict.meetings.president}
              </p>
              <p className="font-semibold leading-tight">{president?.name ?? dict.meetings.noPresident}</p>
              <p className="flex items-center gap-1 text-xs text-muted group-hover:text-foreground">
                <Gavel aria-hidden className="h-3 w-3" /> {dict.meetings.nav}
              </p>
            </div>
          </Link>

          {departments.length > 0 && (
            <>
              <div className="h-8 border-l-2 border-border" aria-hidden />
              <ul className="flex items-start">
                {departments.map((d, i) => {
                  const own = teams.filter((tm) => tm.departmentId === d.id);
                  const color = resolveRoomColor(i, d.color);
                  return (
                    <li key={d.id} className={BRANCH}>
                      <DepartmentBranch lang={lang} dict={dict} name={d.name} id={d.id} color={color} teams={own} manager={manager} />
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {departments.length === 0 && <p className="mt-6 text-sm text-muted">{t.empty}</p>}
        </div>
      </div>

      {/* Agentes que aún no están en ningún equipo */}
      {unassigned.length > 0 && (
        <section className="mx-auto flex w-full max-w-7xl flex-col gap-3 rounded-2xl border border-dashed border-border bg-surface p-5">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <UserX aria-hidden className="h-4 w-4 text-muted" />
            {t.unassigned} <span className="text-muted">({unassigned.length})</span>
          </h2>
          <p className="-mt-2 text-xs text-muted">{t.unassignedHint}</p>
          <ul className="flex flex-wrap gap-2">
            {unassigned.map((a) => (
              <li key={a.id}>
                <Link href={`/${lang}/office/agents/${a.id}`} className="flex items-center gap-2 rounded-full border border-border py-1 pl-1 pr-3 text-sm hover:border-accent">
                  <Avatar name={a.name} color={resolveAppearance(a.id, a.appearance).color} />
                  {a.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Un departamento y, colgando de él, sus equipos con sus agentes. */
function DepartmentBranch({
  lang,
  dict,
  id,
  name,
  color,
  teams,
  manager,
}: {
  lang: Locale;
  dict: Dictionary;
  id: string;
  name: string;
  color: string;
  teams: TeamOverview[];
  manager: boolean;
}) {
  const t = dict.org;
  const agents = new Set(teams.flatMap((tm) => tm.members.map((m) => m.id))).size;
  return (
    <div className="flex w-72 flex-col items-center">
      <Link
        href={`/${lang}/office/rooms/${id}`}
        className="group w-full rounded-xl border border-border bg-surface px-4 py-3 shadow-sm transition-colors hover:border-accent"
        style={{ borderTop: `4px solid ${color}` }}
      >
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{t.department}</p>
        <p className="flex items-center justify-between gap-2 font-semibold">
          <span className="truncate">{name}</span>
          <DoorOpen aria-hidden className="h-4 w-4 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100" />
        </p>
        <p className="text-xs text-muted">
          {teams.length === 1 ? t.oneTeam : t.nTeams.replace("{n}", String(teams.length))} ·{" "}
          {agents === 1 ? t.oneAgent : t.nAgents.replace("{n}", String(agents))}
        </p>
      </Link>

      {/* Equipos: una vía vertical a la izquierda une cada equipo con su departamento */}
      <ul className="mt-4 flex w-full flex-col gap-3 border-l-2 border-border pl-4">
        {teams.map((tm) => (
          <li key={tm.id} className="relative before:absolute before:-left-4 before:top-6 before:w-4 before:border-t-2 before:border-border">
            <TeamNode lang={lang} dict={dict} team={tm} />
          </li>
        ))}
        {teams.length === 0 && <li className="text-xs text-muted">{t.noTeams}</li>}
        {manager && (
          <li className="relative before:absolute before:-left-4 before:top-1/2 before:w-4 before:border-t-2 before:border-dashed before:border-border">
            <Link
              href={`/${lang}/office/teams?new=team&department=${id}`}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-border py-2 text-xs text-muted hover:border-accent hover:text-accent"
            >
              <Plus aria-hidden className="h-3.5 w-3.5" />
              {t.addTeam}
            </Link>
          </li>
        )}
      </ul>
    </div>
  );
}

function TeamNode({ lang, dict, team }: { lang: Locale; dict: Dictionary; team: TeamOverview }) {
  const t = dict.org;
  const category = dict.teamCategories[isTeamCategory(team.category) ? team.category : "other"];
  // El líder arriba; el resto en su orden.
  const members = [...team.members.filter((m) => m.lead), ...team.members.filter((m) => !m.lead)];
  return (
    <div className="rounded-xl border border-border bg-surface shadow-sm">
      <Link href={`/${lang}/office/teams/${team.id}`} className="flex items-center gap-2.5 rounded-t-xl px-3 py-2.5 hover:bg-background">
        <CategoryIcon category={team.category} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{team.name}</span>
          <span className="block text-[11px] text-muted">{category}</span>
        </span>
        {team.activeTasks > 0 && <span className="h-2 w-2 shrink-0 rounded-full bg-[#22c55e]" title={dict.teams.running.replace("{n}", String(team.activeTasks))} />}
      </Link>
      <ul className="flex flex-col border-t border-border py-1">
        {members.map((m) => (
          <li key={m.id}>
            <Link href={`/${lang}/office/agents/${m.id}`} className="flex items-center gap-2 px-3 py-1.5 hover:bg-background">
              <Avatar name={m.name} color={m.color} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 truncate text-xs font-medium">
                  {m.name}
                  {m.lead && <Crown aria-label={t.lead} className="h-3 w-3 shrink-0 text-[#d97706]" />}
                </span>
                {m.role && <span className="block truncate text-[11px] text-muted">{m.role}</span>}
              </span>
            </Link>
          </li>
        ))}
        {members.length === 0 && <li className="px-3 py-1.5 text-[11px] text-muted">{t.noMembers}</li>}
      </ul>
    </div>
  );
}
