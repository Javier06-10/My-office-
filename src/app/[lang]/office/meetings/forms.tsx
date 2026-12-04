"use client";

import { Crown, Gavel, Loader2, MessageSquare } from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { CategoryIcon } from "@/components/category-icon";
import { ProviderModelFields } from "@/components/provider-model-fields";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { ProviderId } from "@/lib/providers/catalog";
import { conveneMeetingAction, presidentAction, type ConveneState, type PresidentState } from "./actions";

const field =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent";

/** Tarjeta de la Presidencia: quién es y, para dueño/admin, nombrar uno nuevo o a un agente existente. */
export function PresidentCard({
  lang,
  president,
  agents,
  providers,
  canManage,
  t,
  providerLabels,
}: {
  lang: Locale;
  president: { id: string; name: string; color: string; model: string } | null;
  agents: { id: string; name: string }[];
  providers: ProviderId[];
  canManage: boolean;
  t: Dictionary["meetings"];
  providerLabels: { provider: string; model: string };
}) {
  const [editing, setEditing] = useState(false);
  // Cada vez que se abre el formulario se monta de nuevo (estado limpio); al guardar, se cierra.
  const [round, setRound] = useState(0);
  const [saved, setSaved] = useState(false);
  const open = canManage && (!president || editing);
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-[#fde68a] bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#fef3c7] text-[#b45309]" aria-hidden>
            <Crown className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{t.president}</p>
            <p className="font-semibold">{president ? president.name : t.noPresident}</p>
            {president && <p className="font-mono text-xs text-muted">{president.model}</p>}
          </div>
        </div>
        {president && canManage && !editing && (
          <button
            type="button"
            onClick={() => {
              setSaved(false);
              setRound((r) => r + 1);
              setEditing(true);
            }}
            className="rounded-md border border-border px-2.5 py-1 text-xs hover:bg-background"
          >
            {t.change}
          </button>
        )}
      </div>
      {!president && <p className="text-sm text-muted">{t.presidentHint}</p>}
      {president && (
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/${lang}/office/agents/${president.id}`}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#b45309] px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
          >
            <MessageSquare aria-hidden className="h-4 w-4" /> {t.talkToPresident}
          </Link>
          <span className="text-xs text-muted">{t.presidentPowers}</span>
        </div>
      )}
      {saved && !open && (
        <p role="status" className="text-sm text-muted">
          {t.saved}
        </p>
      )}
      {open && (
        <PresidentForms
          key={round}
          lang={lang}
          agents={agents}
          providers={providers}
          t={t}
          providerLabels={providerLabels}
          onSaved={() => {
            setSaved(true);
            setEditing(false);
          }}
        />
      )}
    </section>
  );
}

function PresidentForms({
  lang,
  agents,
  providers,
  t,
  providerLabels,
  onSaved,
}: {
  lang: Locale;
  agents: { id: string; name: string }[];
  providers: ProviderId[];
  t: Dictionary["meetings"];
  providerLabels: { provider: string; model: string };
  onSaved: () => void;
}) {
  const [state, action, pending] = useActionState(presidentAction, { status: "idle" } as PresidentState);
  useEffect(() => {
    if (state.status === "saved") onSaved();
  }, [state, onSaved]);
  const bad = state.status !== "idle" && state.status !== "saved";
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <form action={action} className="flex flex-col gap-3 rounded-xl bg-background p-3">
          <p className="text-sm font-medium">{t.createPresident}</p>
          <input type="hidden" name="lang" value={lang} />
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            {t.presidentName}
            <input name="name" required maxLength={60} placeholder={t.presidentNamePlaceholder} defaultValue={t.presidentNamePlaceholder.replace(/^.*?:\s*/, "")} className={`${field} text-foreground`} />
          </label>
          {providers.length > 0 && <ProviderModelFields providers={providers} labels={providerLabels} />}
          <button type="submit" disabled={pending} className="self-start rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground disabled:opacity-60">
            {t.appoint}
          </button>
        </form>
        {agents.length > 0 && (
          <form action={action} className="flex flex-col gap-3 rounded-xl bg-background p-3">
            <p className="text-sm font-medium">{t.useExisting}</p>
            <input type="hidden" name="lang" value={lang} />
            <select name="agentId" required defaultValue="" className={field}>
              <option value="" disabled>
                {t.pickAgent}
              </option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <button type="submit" disabled={pending} className="self-start rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-surface disabled:opacity-60">
              {t.appoint}
            </button>
          </form>
        )}
      </div>
      {bad && (
        <p role="alert" className="text-sm text-danger">
          {t.presidentErrors[state.status as keyof Dictionary["meetings"]["presidentErrors"]]}
        </p>
      )}
    </>
  );
}

/** Convocar una junta: tema, contexto y equipos que asisten. */
export function ConveneForm({
  lang,
  teams,
  disabled,
  t,
  categories,
}: {
  lang: Locale;
  teams: { id: string; name: string; category: string; members: number }[];
  disabled: boolean;
  t: Dictionary["meetings"];
  categories: Dictionary["teamCategories"];
}) {
  const [state, action, pending] = useActionState(conveneMeetingAction, { status: "idle" } as ConveneState);
  const [chosen, setChosen] = useState<string[]>([]);
  const speakers = teams.filter((x) => chosen.includes(x.id)).reduce((n, x) => n + x.members, 0);
  return (
    <form action={action} className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5">
      <h2 className="flex items-center gap-2 font-medium">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-background text-accent">
          <Gavel aria-hidden className="h-4 w-4" />
        </span>
        {t.convene}
      </h2>
      <input type="hidden" name="lang" value={lang} />
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t.topic}
        <input name="title" required maxLength={160} placeholder={t.topicPlaceholder} className={`${field} font-normal`} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t.brief}
        <textarea name="brief" required rows={4} maxLength={20_000} placeholder={t.briefPlaceholder} className={`${field} font-normal`} />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t.teams}</legend>
        <p className="-mt-1 text-xs text-muted">{t.teamsHint}</p>
        {teams.length === 0 ? (
          <p className="text-sm text-muted">{t.noTeamsAvailable}</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {teams.map((x) => {
              const on = chosen.includes(x.id);
              return (
                <label
                  key={x.id}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-2.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
                    on ? "border-accent bg-accent/5" : "border-border hover:bg-background"
                  }`}
                >
                  <input
                    type="checkbox"
                    name="teamIds"
                    value={x.id}
                    checked={on}
                    onChange={(e) => setChosen((c) => (e.target.checked ? [...c, x.id] : c.filter((id) => id !== x.id)))}
                    className="sr-only"
                  />
                  <CategoryIcon category={x.category} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{x.name}</span>
                    <span className="block text-[11px] text-muted">
                      {categories[x.category as keyof typeof categories] ?? x.category} · {x.members}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </fieldset>
      <p className="text-xs text-muted">
        {t.costNote}
        {speakers > 0 && ` (${speakers + 2})`}
      </p>
      {state.status !== "idle" && (
        <p role="alert" className="text-sm text-danger">
          {t.conveneErrors[state.status as keyof Dictionary["meetings"]["conveneErrors"]]}
        </p>
      )}
      <div>
        <button
          type="submit"
          disabled={pending || disabled || chosen.length === 0}
          className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground disabled:opacity-50"
        >
          {pending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
          {pending ? t.convening : t.start}
        </button>
      </div>
    </form>
  );
}
