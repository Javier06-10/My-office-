"use client";

import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { createOrganizationAction, type OnboardingState } from "./actions";

const initial: OnboardingState = { error: null };

export function OnboardingForm({ lang, t }: { lang: Locale; t: Dictionary["onboarding"] }) {
  const [state, action, pending] = useActionState(createOrganizationAction, initial);
  return (
    <form action={action} className="flex w-full max-w-sm flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold">{t.title}</h1>
        <p className="mt-1 text-sm text-muted">{t.subtitle}</p>
      </div>
      <input type="hidden" name="lang" value={lang} />
      <label className="flex flex-col gap-1 text-sm">
        {t.orgName}
        <input
          name="name"
          required
          minLength={2}
          maxLength={60}
          className="w-full rounded-md border border-border bg-surface px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error === "name" ? t.errorName : t.errorGeneric}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground disabled:opacity-60"
      >
        {t.submit}
      </button>
    </form>
  );
}
