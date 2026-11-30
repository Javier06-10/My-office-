"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { DEFAULT_MODEL, PROVIDER_LABELS, SUGGESTED_MODELS, type ProviderId } from "@/lib/providers/catalog";
import { createProgrammingTemplateAction, saveTeamCodeAction, unlinkTeamRepoAction, type FormState } from "./actions";
import { field, primaryButton } from "./forms";

const initial: FormState = { status: "idle" };

export function ProgrammingTemplateForm({
  lang,
  providers,
  t,
}: {
  lang: Locale;
  providers: ProviderId[];
  t: Dictionary["template"];
}) {
  const [state, action, pending] = useActionState(createProgrammingTemplateAction, initial);
  // Por defecto, el primer proveedor real (no demo) si lo hay.
  const first = providers.find((p) => p !== "demo") ?? providers[0];
  const [provider, setProvider] = useState<ProviderId>(first);
  const [model, setModel] = useState(DEFAULT_MODEL[first]);
  return (
    <form action={action} className="flex flex-col gap-3 rounded-2xl border border-accent/40 bg-surface p-5">
      <h2 className="flex items-center gap-2 font-medium">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#e0e7ff] text-[#3730a3]">
          <Sparkles aria-hidden className="h-4 w-4" />
        </span>
        {t.title}
      </h2>
      <p className="text-xs text-muted">{t.subtitle}</p>
      <input type="hidden" name="lang" value={lang} />
      <div className="grid gap-3 sm:grid-cols-2">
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
            list="template-models"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className={`${field} font-mono`}
          />
          <datalist id="template-models">
            {SUGGESTED_MODELS[provider].map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
      </div>
      {state.status === "error" && (
        <p role="alert" className="text-sm text-danger">
          {t.error}
        </p>
      )}
      <div>
        <button type="submit" disabled={pending} className={primaryButton}>
          {t.create}
        </button>
      </div>
    </form>
  );
}

export function TeamCodeForm({
  lang,
  teamId,
  current,
  sandbox,
  t,
  ti,
}: {
  lang: Locale;
  teamId: string;
  current: { workspace: boolean; repoFullName: string | null; baseBranch: string | null; autoPr: boolean };
  sandbox: "just-bash" | "vercel";
  t: Dictionary["repo"];
  ti: Dictionary["importRepo"];
}) {
  const [state, action, pending] = useActionState(saveTeamCodeAction, initial);
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
      <h2 className="font-medium">{t.title}</h2>
      {current.repoFullName ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-background p-3">
          <div className="text-sm">
            <span className="text-xs text-muted">{ti.current}</span>
            <p className="font-mono font-medium">{current.repoFullName}</p>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <Link href={`/${lang}/office/teams/${teamId}/import`} className="underline">
              {ti.change}
            </Link>
            <form action={unlinkTeamRepoAction}>
              <input type="hidden" name="lang" value={lang} />
              <input type="hidden" name="teamId" value={teamId} />
              <button type="submit" className="text-danger hover:underline">
                {ti.unlink}
              </button>
            </form>
          </div>
        </div>
      ) : (
        <Link
          href={`/${lang}/office/teams/${teamId}/import`}
          className="flex items-center justify-center gap-2 rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background"
        >
          {ti.title}
        </Link>
      )}
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="teamId" value={teamId} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="workspace" defaultChecked={current.workspace} /> {t.workspace}
        </label>
        <p className="text-xs text-muted">
          {t.sandbox}: {sandbox === "vercel" ? t.sandboxVercel : t.sandboxJustBash}
        </p>
        {current.repoFullName && (
          <label className="flex flex-col gap-1 text-sm sm:max-w-56">
            {t.baseBranch}
            <input name="baseBranch" defaultValue={current.baseBranch ?? ""} className={`${field} font-mono`} />
          </label>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="autoPr" defaultChecked={current.autoPr} /> {t.autoPr}
        </label>
        {state.status !== "idle" && (
          <p role={state.status === "saved" ? "status" : "alert"} className={`text-sm ${state.status === "saved" ? "text-muted" : "text-danger"}`}>
            {state.status === "saved" ? t.saved : t.error}
          </p>
        )}
        <div>
          <button type="submit" disabled={pending} className={primaryButton}>
            {t.save}
          </button>
        </div>
      </form>
    </div>
  );
}
