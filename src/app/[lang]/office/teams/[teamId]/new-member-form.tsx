"use client";

import { UserPlus } from "lucide-react";
import { useActionState, useState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { DEFAULT_MODEL, PROVIDER_LABELS, SUGGESTED_MODELS, type ProviderId } from "@/lib/providers/catalog";
import { createTeamMemberAction, type NewMemberState } from "../actions";
import { field, primaryButton } from "../forms";

export function NewMemberForm({
  lang,
  teamId,
  providers,
  t,
}: {
  lang: Locale;
  teamId: string;
  providers: ProviderId[];
  t: Dictionary["newMember"];
}) {
  const [state, action, pending] = useActionState(createTeamMemberAction, { status: "idle" } as NewMemberState);
  const first = providers.find((p) => p !== "demo") ?? providers[0];
  const [provider, setProvider] = useState<ProviderId>(first);
  const [model, setModel] = useState(DEFAULT_MODEL[first]);
  const isError = state.status !== "idle" && state.status !== "saved";

  return (
    <details className="rounded-xl border border-border bg-surface p-5" open={state.status !== "idle" && state.status !== "saved"}>
      <summary className="flex cursor-pointer items-center gap-2 font-medium">
        <UserPlus aria-hidden className="h-4 w-4" />
        {t.title}
      </summary>
      <p className="mt-1 text-xs text-muted">{t.subtitle}</p>
      <form action={action} className="mt-3 flex flex-col gap-3">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="teamId" value={teamId} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            {t.name}
            <input name="name" required maxLength={60} placeholder={t.namePlaceholder} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t.role}
            <input name="role" maxLength={60} placeholder={t.rolePlaceholder} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t.provider}
            <select
              name="provider"
              value={provider}
              onChange={(e) => {
                const p = e.target.value as ProviderId;
                setProvider(p);
                setModel(DEFAULT_MODEL[p]);
              }}
              className={field}
            >
              {providers.map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t.model}
            <input
              name="model"
              required
              list={`models-${teamId}`}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className={`${field} font-mono`}
            />
            <datalist id={`models-${teamId}`}>
              {SUGGESTED_MODELS[provider].map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          {t.prompt}
          <textarea name="systemPrompt" rows={3} maxLength={20_000} aria-describedby={`prompt-hint-${teamId}`} className={field} />
          <span id={`prompt-hint-${teamId}`} className="text-xs text-muted">
            {t.promptHint}
          </span>
        </label>
        {state.status !== "idle" && (
          <p role={isError ? "alert" : "status"} className={`text-sm ${isError ? "text-danger" : "text-muted"}`}>
            {state.status === "saved" ? t.saved : t.errors[state.status]}
          </p>
        )}
        <div>
          <button type="submit" disabled={pending} className={primaryButton}>
            {t.submit}
          </button>
        </div>
      </form>
    </details>
  );
}
