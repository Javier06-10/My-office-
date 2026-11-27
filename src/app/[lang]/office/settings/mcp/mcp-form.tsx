"use client";

import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { saveMcpServerAction, type McpFormState } from "./actions";

const initial: McpFormState = { status: "idle" };
const field =
  "w-full rounded-md border border-border bg-background px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function McpForm({ lang, t }: { lang: Locale; t: Dictionary["mcp"] }) {
  const [state, action, pending] = useActionState(saveMcpServerAction, initial);
  const isError = state.status !== "idle" && state.status !== "saved";

  return (
    <form action={action} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
      <h2 className="font-medium">{t.add}</h2>
      <input type="hidden" name="lang" value={lang} />
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <label className="flex flex-col gap-1 text-sm">
          {t.name}
          <input name="name" required maxLength={40} placeholder="GitHub" className={field} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t.url}
          <input name="url" type="url" required placeholder="https://…/mcp" className={`${field} font-mono`} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <label className="flex flex-col gap-1 text-sm">
          {t.headerName}
          <input name="headerName" placeholder="Authorization" className={`${field} font-mono`} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t.headerValue}
          <input
            name="headerValue"
            type="password"
            autoComplete="off"
            aria-describedby="mcp-header-hint"
            className={`${field} font-mono`}
          />
        </label>
      </div>
      <p id="mcp-header-hint" className="text-xs text-muted">
        {t.headerHint}
      </p>
      <fieldset className="flex flex-col gap-1 text-sm">
        <legend className="mb-1">{t.approval}</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="approvalMode" value="always" defaultChecked /> {t.approvalAlways}
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="approvalMode" value="read_only_auto" /> {t.approvalReadOnly}
        </label>
      </fieldset>
      {state.status !== "idle" && (
        <p role={isError ? "alert" : "status"} className={`text-sm ${isError ? "text-danger" : "text-muted"}`}>
          {state.status === "saved" ? t.saved : t.errors[state.status]}
        </p>
      )}
      <div>
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground disabled:opacity-60"
        >
          {t.save}
        </button>
      </div>
    </form>
  );
}
