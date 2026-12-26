"use client";

import { BrandLogo } from "@/components/brand-logo";
import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { providerUsesBaseUrl, type KeyedProviderId } from "@/lib/providers/catalog";
import { providerKeyAction, type ProviderFormState } from "./actions";

const initial: ProviderFormState = { status: "idle" };

type Props = {
  lang: Locale;
  provider: KeyedProviderId;
  label: string;
  orgKeyHint: string | null;
  orgBaseUrl: string | null;
  hasPlatformKey: boolean;
  canEdit: boolean;
  t: Dictionary["providers"];
};

export function ProviderKeyForm({ lang, provider, label, orgKeyHint, orgBaseUrl, hasPlatformKey, canEdit, t }: Props) {
  const [state, action, pending] = useActionState(providerKeyAction, initial);
  const usesBaseUrl = providerUsesBaseUrl(provider);
  const message =
    state.status === "saved"
      ? t.saved
      : state.status === "removed"
        ? t.removed
        : state.status === "invalid"
          ? t.errorInvalid
          : state.status === "invalid_url"
            ? t.errorBaseUrl
            : state.status === "forbidden"
              ? t.readOnly
              : state.status === "error"
                ? t.errorGeneric
                : null;
  const isError = ["invalid", "invalid_url", "forbidden", "error"].includes(state.status);
  const configured = usesBaseUrl ? Boolean(orgBaseUrl) : Boolean(orgKeyHint);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-3 font-medium">
          <BrandLogo id={provider} name={label} size="sm" />
          {label}
        </h2>
        <span className="text-sm text-muted">
          {configured
            ? usesBaseUrl
              ? `${orgBaseUrl} · ${orgKeyHint === "local" ? t.noKeyLocal : `····${orgKeyHint}`}`
              : `${t.configured} ····${orgKeyHint}`
            : hasPlatformKey
              ? t.platformKey
              : t.notConfigured}
        </span>
      </div>

      {canEdit && (
        <form action={action} className="flex flex-col gap-3">
          <input type="hidden" name="lang" value={lang} />
          <input type="hidden" name="provider" value={provider} />
          {usesBaseUrl && (
            <label className="flex flex-col gap-1 text-sm">
              {t.baseUrl}
              <input
                name="baseUrl"
                type="url"
                defaultValue={orgBaseUrl ?? ""}
                placeholder={t.baseUrlPlaceholder}
                spellCheck={false}
                className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
              <span className="text-xs text-muted">{t.baseUrlHint}</span>
            </label>
          )}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="flex flex-1 flex-col gap-1 text-sm">
              {usesBaseUrl ? t.apiKeyOptional : t.apiKey}
              <input
                name="apiKey"
                type="password"
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </label>
            <button
              type="submit"
              name="intent"
              value="save"
              disabled={pending}
              className="rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground disabled:opacity-60"
            >
              {configured ? t.replace : t.save}
            </button>
            {configured && (
              <button
                type="submit"
                name="intent"
                value="remove"
                disabled={pending}
                className="rounded-md border border-border px-4 py-2 font-medium disabled:opacity-60"
              >
                {t.remove}
              </button>
            )}
          </div>
        </form>
      )}

      {message && (
        <p role={isError ? "alert" : "status"} className={`text-sm ${isError ? "text-danger" : "text-muted"}`}>
          {message}
        </p>
      )}
    </div>
  );
}
