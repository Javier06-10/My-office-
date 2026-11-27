"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { saveAgentToolsAction, type AgentToolsState } from "./actions";

const initial: AgentToolsState = { status: "idle" };

type Option = { id: string; label: string; detail: string; checked: boolean };

export function AgentToolsForm({
  lang,
  agentId,
  skills,
  servers,
  t,
}: {
  lang: Locale;
  agentId: string;
  skills: Option[];
  servers: Option[];
  t: Dictionary["agentSettings"];
}) {
  const [state, action, pending] = useActionState(saveAgentToolsAction, initial);

  const group = (title: string, name: string, items: Option[], empty: string, manageHref: string) => (
    <fieldset className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-5">
      <legend className="px-1 font-medium">{title}</legend>
      {items.length === 0 && <p className="text-sm text-muted">{empty}</p>}
      {items.map((o) => (
        <label key={o.id} className="flex items-start gap-3 text-sm">
          <input type="checkbox" name={name} value={o.id} defaultChecked={o.checked} aria-label={o.label} className="mt-1" />
          <span>
            <span className="font-mono font-medium">{o.label}</span>
            <span className="block text-muted">{o.detail}</span>
          </span>
        </label>
      ))}
      <Link href={manageHref} className="mt-1 text-sm text-muted underline">
        {t.manage}
      </Link>
    </fieldset>
  );

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="agentId" value={agentId} />
      {group(t.skills, "skillIds", skills, t.noSkills, `/${lang}/office/settings/skills`)}
      {group(t.mcp, "mcpServerIds", servers, t.noMcp, `/${lang}/office/settings/mcp`)}
      {state.status !== "idle" && (
        <p role={state.status === "error" ? "alert" : "status"} className={`text-sm ${state.status === "error" ? "text-danger" : "text-muted"}`}>
          {state.status === "saved" ? t.saved : t.error}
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
