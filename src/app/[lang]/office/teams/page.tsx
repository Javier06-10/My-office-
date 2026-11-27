import Link from "next/link";
import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { listDepartments, listTeams } from "@/lib/office/teams";
import { canManage } from "@/lib/org-context";
import { requireOrg } from "@/lib/session";
import { DepartmentForm, TeamForm } from "./forms";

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
          <Teams lang={lang} t={dict.teams} />
        </Suspense>
      </main>
    </>
  );
}

async function Teams({ lang, t }: { lang: Locale; t: Dictionary["teams"] }) {
  const ctx = await requireOrg(lang);
  const [departments, teams] = await Promise.all([listDepartments(ctx.organizationId), listTeams(ctx.organizationId)]);
  const manager = canManage(ctx);

  return (
    <div className="flex flex-col gap-8">
      {departments.length === 0 && <p className="text-sm text-muted">{t.noDepartments}</p>}
      {departments.map((d) => {
        const own = teams.filter((tm) => tm.departmentId === d.id);
        return (
          <section key={d.id} className="flex flex-col gap-3">
            <h2 className="text-sm font-medium uppercase tracking-wide text-muted">{d.name}</h2>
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
                      <span className="font-medium">{tm.name}</span>
                      {tm.description && <span className="text-sm text-muted">{tm.description}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {manager ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <TeamForm lang={lang} t={t} departments={departments.map((d) => ({ id: d.id, name: d.name }))} />
          <DepartmentForm lang={lang} t={t} />
        </div>
      ) : (
        <p className="text-sm text-muted">{t.forbidden}</p>
      )}
    </div>
  );
}
