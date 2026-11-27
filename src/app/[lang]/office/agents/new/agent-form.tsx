"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { DEFAULT_MODEL, PROVIDER_LABELS, SUGGESTED_MODELS, type ProviderId } from "@/lib/providers/catalog";
import { createAgentAction, type AgentFormState } from "./actions";

const initial: AgentFormState = { error: null };
const field =
  "w-full rounded-md border border-border bg-surface px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function AgentForm({
  lang,
  providers,
  t,
}: {
  lang: Locale;
  providers: ProviderId[];
  t: Dictionary["agentForm"];
}) {
  const [state, action, pending] = useActionState(createAgentAction, initial);
  const [provider, setProvider] = useState<ProviderId>(providers[0]);
  const [model, setModel] = useState(DEFAULT_MODEL[providers[0]]);
  const errors: Record<NonNullable<AgentFormState["error"]>, string> = {
    invalid: t.errorInvalid,
    provider: t.errorProvider,
    forbidden: t.errorForbidden,
    generic: t.errorGeneric,
  };

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="lang" value={lang} />
      <label className="flex flex-col gap-1 text-sm">
        {t.name}
        <input name="name" required maxLength={60} placeholder={t.namePlaceholder} className={field} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t.description}
        <input name="description" maxLength={200} className={field} />
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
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
            list="model-suggestions"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            aria-describedby="model-hint"
            className={`${field} font-mono`}
          />
          <datalist id="model-suggestions">
            {SUGGESTED_MODELS[provider].map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <span id="model-hint" className="text-xs text-muted">
            {t.modelHint}
          </span>
        </label>
      </div>

      <label className="flex flex-col gap-1 text-sm">
        {t.systemPrompt}
        <textarea
          name="systemPrompt"
          rows={6}
          maxLength={20_000}
          placeholder={t.systemPromptPlaceholder}
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm sm:max-w-48">
        {t.temperature}
        <input name="temperature" inputMode="decimal" className={field} />
      </label>

      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {errors[state.error]}
        </p>
      )}

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground disabled:opacity-60"
        >
          {t.submit}
        </button>
        <Link href={`/${lang}/office`} className="rounded-md border border-border px-4 py-2 font-medium">
          {t.cancel}
        </Link>
      </div>
    </form>
  );
}
