import { Suspense } from "react";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { canManage } from "@/lib/org-context";
import { requireOrg } from "@/lib/session";
import { listSkills } from "@/lib/skills";
import { deleteSkillAction } from "./actions";
import { SkillForm } from "./skill-form";

export default async function SkillsPage() {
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
          <Skills lang={lang} t={dict.skills} />
        </Suspense>
      </main>
    </>
  );
}

async function Skills({ lang, t }: { lang: Locale; t: Dictionary["skills"] }) {
  const ctx = await requireOrg(lang);
  const skills = await listSkills(ctx.organizationId);
  const manager = canManage(ctx);
  return (
    <div className="flex flex-col gap-6">
      {skills.length === 0 ? (
        <p className="text-sm text-muted">{t.empty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {skills.map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-4 rounded-xl border border-border bg-surface p-4">
              <div>
                <code className="font-mono text-sm font-medium">{s.name}</code>
                <p className="mt-1 text-sm text-muted">{s.description}</p>
              </div>
              {manager && (
                <form action={deleteSkillAction}>
                  <input type="hidden" name="lang" value={lang} />
                  <input type="hidden" name="skillId" value={s.id} />
                  <ConfirmSubmit message={t.deleteConfirm} className="text-sm text-danger hover:underline">
                    {t.delete}
                  </ConfirmSubmit>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {manager ? <SkillForm lang={lang} t={t} /> : <p className="text-sm text-muted">{t.readOnly}</p>}
    </div>
  );
}
