import { ArrowDown, ArrowUp, Check } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { listDepartments, listTeams } from "@/lib/office/teams";
import { canManage } from "@/lib/org-context";
import { requireOrg } from "@/lib/session";
import { departmentColorAction, moveDepartmentAction } from "./actions";
import { DepartmentForm, TeamForm } from "./forms";
import { ProgrammingTemplateForm } from "./code-forms";
import { availableProviders } from "@/lib/providers";
import { resolveRoomColor } from "@/lib/office/appearance";
import { isTeamCategory } from "@/lib/office/categories";

export default async function TeamsPage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 py-10">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{dict.teams.title}</h1>
          <p className="mt-1 text-sm text-muted">{dict.teams.subtitle}</p>
        </div>
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Teams lang={lang} t={dict.teams} dict={dict} />
        </Suspense>
      </main>
    </>
  );
}

async function Teams({ lang, t, dict }: { lang: Locale; t: Dictionary["teams"]; dict: Dictionary }) {
  const ctx = await requireOrg(lang);
  const a = dict.appearance;
  const [departments, teams, providers] = await Promise.all([
    listDepartments(ctx.organizationId),
    listTeams(ctx.organizationId),
    availableProviders(ctx.organizationId),
  ]);
  const manager = canManage(ctx);

  return (
    <div className="flex flex-col gap-8">
      {departments.length === 0 && <p className="text-sm text-muted">{t.noDepartments}</p>}
      {departments.map((d, index) => {
        const own = teams.filter((tm) => tm.departmentId === d.id);
        return (
          <section key={d.id} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-medium uppercase tracking-wide text-muted">
                <span className="inline-block h-3 w-3 rounded-sm border border-border" style={{ backgroundColor: resolveRoomColor(index, d.color) }} aria-hidden />
                {d.name}
              </h2>
              {manager && (
                <div className="flex items-center gap-2 text-xs">
                  <form action={departmentColorAction} className="flex items-center gap-1">
                    <input type="hidden" name="lang" value={lang} />
                    <input type="hidden" name="departmentId" value={d.id} />
                    <label className="flex items-center gap-1 text-muted">
                      {a.roomColor}
                      <input type="color" name="color" defaultValue={resolveRoomColor(index, d.color)} className="h-6 w-8 cursor-pointer" />
                    </label>
                    <button type="submit" aria-label={a.roomColor} className="rounded border border-border p-1"><Check aria-hidden className="h-3.5 w-3.5" /></button>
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
                        className="rounded border border-border p-1 disabled:opacity-40"
                      >
                        {dir === -1 ? <ArrowUp aria-hidden className="h-3.5 w-3.5" /> : <ArrowDown aria-hidden className="h-3.5 w-3.5" />}
                      </button>
                    </form>
                  ))}
                </div>
              )}
            </div>
            {own.length === 0 ? (
              <p className="text-sm text-muted">{t.noTeams}</p>
            ) : (
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {own.map((tm) => (
                  <li key={tm.id}>
                    <Link
                      href={`/${lang}/office/teams/${tm.id}`}
                      className="flex h-full flex-col gap-1 rounded-xl border border-border bg-surface p-4 hover:border-accent"
                    >
                      <span className="flex items-center justify-between gap-2 font-medium">
                        {tm.name}
                        <span className="rounded-full bg-background px-2 py-0.5 text-[11px] font-normal text-muted">
                          {dict.teamCategories[isTeamCategory(tm.category) ? tm.category : "other"]}
                        </span>
                      </span>
                      {tm.description && <span className="text-sm text-muted">{tm.description}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {manager && providers.length > 0 && <ProgrammingTemplateForm lang={lang} providers={providers} t={dict.template} />}
      {manager ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <TeamForm lang={lang} t={t} categories={dict.teamCategories} departments={departments.map((d) => ({ id: d.id, name: d.name }))} />
          <DepartmentForm lang={lang} t={t} />
        </div>
      ) : (
        <p className="text-sm text-muted">{t.forbidden}</p>
      )}
    </div>
  );
}
