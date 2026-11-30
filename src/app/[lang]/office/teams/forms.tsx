"use client";

import { Building2, Users } from "lucide-react";
import { useActionState, type ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { TEAM_CATEGORIES } from "@/lib/office/categories";
import { createDepartmentAction, createTaskAction, createTeamAction, type FormState } from "./actions";

const initial: FormState = { status: "idle" };
export const field =
  "w-full rounded-md border border-border bg-background px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent";
export const primaryButton =
  "rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground disabled:opacity-60";

export function StatusLine({ state, t }: { state: FormState; t: Dictionary["teams"] }) {
  if (state.status === "idle") return null;
  const bad = state.status !== "saved";
  return (
    <p role={bad ? "alert" : "status"} className={`text-sm ${bad ? "text-danger" : "text-muted"}`}>
      {state.status === "saved" ? t.saved : state.status === "forbidden" ? t.forbidden : t.error}
    </p>
  );
}

function Card({ title, children, id, icon }: { title: string; children: ReactNode; id?: string; icon?: ReactNode }) {
  return (
    <div id={id} className="flex scroll-mt-6 flex-col gap-3 rounded-2xl border border-border bg-surface p-5 target:border-accent target:ring-2 target:ring-accent/30">
      <h2 className="flex items-center gap-2 font-medium">
        {icon && <span className="flex h-7 w-7 items-center justify-center rounded-md bg-background text-accent">{icon}</span>}
        {title}
      </h2>
      {children}
    </div>
  );
}

export function DepartmentForm({ lang, t }: { lang: Locale; t: Dictionary["teams"] }) {
  const [state, action, pending] = useActionState(createDepartmentAction, initial);
  return (
    <Card title={t.newDepartment} id="new-department" icon={<Building2 aria-hidden className="h-4 w-4" />}>
      <form action={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <input type="hidden" name="lang" value={lang} />
        <label className="flex flex-1 flex-col gap-1 text-sm">
          {t.departmentName}
          <input name="name" required maxLength={60} placeholder={t.departmentPlaceholder} className={field} />
        </label>
        <button type="submit" disabled={pending} className={primaryButton}>
          {t.createDepartment}
        </button>
      </form>
      <StatusLine state={state} t={t} />
    </Card>
  );
}

export function TeamForm({
  lang,
  t,
  categories,
  departments,
}: {
  lang: Locale;
  t: Dictionary["teams"];
  categories: Dictionary["teamCategories"];
  departments: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState(createTeamAction, initial);
  return (
    <Card title={t.newTeam} id="new-team" icon={<Users aria-hidden className="h-4 w-4" />}>
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="lang" value={lang} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            {t.teamName}
            <input name="name" required maxLength={60} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t.category}
            <select name="category" required defaultValue="" className={field}>
              <option value="" disabled>
                {t.categoryPick}
              </option>
              {TEAM_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {categories[c]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="-mt-1 text-xs text-muted">{t.categoryHint}</p>
        <label className="flex flex-col gap-1 text-sm">
          {t.room}
          <select name="departmentId" defaultValue="auto" className={field}>
            <option value="auto">{t.roomAuto}</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t.teamDescription}
          <input name="description" maxLength={300} className={field} />
        </label>
        <div>
          <button type="submit" disabled={pending} className={primaryButton}>
            {t.createTeam}
          </button>
        </div>
      </form>
      <StatusLine state={state} t={t} />
    </Card>
  );
}

export function TaskForm({ lang, teamId, t }: { lang: Locale; teamId: string; t: Dictionary["teams"] }) {
  const [state, action, pending] = useActionState(createTaskAction, initial);
  return (
    <Card title={t.newTask}>
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="teamId" value={teamId} />
        <label className="flex flex-col gap-1 text-sm">
          {t.taskTitle}
          <input name="title" required maxLength={120} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t.taskBrief}
          <textarea name="brief" required rows={5} maxLength={20_000} placeholder={t.taskBriefPlaceholder} className={field} />
        </label>
        <div>
          <button type="submit" disabled={pending} className={primaryButton}>
            {t.createTask}
          </button>
        </div>
      </form>
      <StatusLine state={state} t={t} />
    </Card>
  );
}
