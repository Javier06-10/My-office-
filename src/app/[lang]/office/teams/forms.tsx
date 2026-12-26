"use client";

import { useActionState, type ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { createTaskAction, type FormState } from "./actions";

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
      {state.status === "saved" ? t.saved : state.status === "forbidden" ? t.forbidden : state.status === "budget" ? t.budget : t.error}
    </p>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5">
      <h2 className="font-medium">{title}</h2>
      {children}
    </div>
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
        <label className="flex max-w-48 flex-col gap-1 text-sm">
          {t.priority}
          <select name="priority" defaultValue="1" className={field}>
            {(["0", "1", "2"] as const).map((p) => (
              <option key={p} value={p}>
                {t.priorities[p]}
              </option>
            ))}
          </select>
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
