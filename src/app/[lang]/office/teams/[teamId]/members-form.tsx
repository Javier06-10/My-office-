"use client";

import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { saveMembersAction, type FormState } from "../actions";
import { field, primaryButton, StatusLine } from "../forms";

type Row = { agentId: string; name: string; detail: string; member: boolean; role: string };

export function MembersForm({
  lang,
  teamId,
  rows,
  leadAgentId,
  t,
}: {
  lang: Locale;
  teamId: string;
  rows: Row[];
  leadAgentId: string | null;
  t: Dictionary["teams"];
}) {
  const [state, action, pending] = useActionState(saveMembersAction, { status: "idle" } as FormState);
  return (
    <form action={action} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
      <h2 className="font-medium">{t.members}</h2>
      <p className="text-xs text-muted">{t.membersHint}</p>
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="teamId" value={teamId} />
      {rows.length === 0 && <p className="text-sm text-muted">{t.noAgents}</p>}
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.agentId} className="grid items-center gap-2 sm:grid-cols-[1.5rem_1fr_12rem_5rem]">
            <input type="checkbox" name="agentIds" value={r.agentId} defaultChecked={r.member} aria-label={r.name} />
            <span className="text-sm">
              <span className="font-medium">{r.name}</span>
              <span className="block text-xs text-muted">{r.detail}</span>
            </span>
            <input
              name={`role:${r.agentId}`}
              defaultValue={r.role}
              maxLength={60}
              placeholder={t.rolePlaceholder}
              aria-label={`${t.role} — ${r.name}`}
              className={`${field} py-1.5 text-sm`}
            />
            <label className="flex items-center gap-1 text-xs">
              <input type="radio" name="leadAgentId" value={r.agentId} defaultChecked={r.agentId === leadAgentId} aria-label={`${t.lead} — ${r.name}`} />
              {t.lead}
            </label>
          </li>
        ))}
      </ul>
      <StatusLine state={state} t={t} />
      <div>
        <button type="submit" disabled={pending} className={primaryButton}>
          {t.saveMembers}
        </button>
      </div>
    </form>
  );
}
