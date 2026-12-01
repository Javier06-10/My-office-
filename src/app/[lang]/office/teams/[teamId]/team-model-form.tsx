"use client";

import { Cpu } from "lucide-react";
import { useActionState } from "react";
import { ProviderModelFields } from "@/components/provider-model-fields";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { PROVIDER_LABELS, type ProviderId } from "@/lib/providers/catalog";
import { setTeamModelAction, type TeamModelState } from "../actions";

/** Pone el mismo proveedor y modelo a todos los miembros del equipo de una vez. */
export function TeamModelForm({
  lang,
  teamId,
  members,
  providers,
  t,
}: {
  lang: Locale;
  teamId: string;
  members: { provider: string; model: string }[];
  providers: ProviderId[];
  t: Dictionary["teamModel"];
}) {
  const [state, action, pending] = useActionState(setTeamModelAction, { status: "idle" } as TeamModelState);
  // Resumen de lo que usan ahora: "Demo · eco (5)" o varios separados por comas.
  const groups = new Map<string, number>();
  for (const m of members) {
    const key = `${PROVIDER_LABELS[m.provider as ProviderId] ?? m.provider} · ${m.model}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  const summary = [...groups].map(([k, n]) => `${k} (${n})`).join(", ");
  const common = groups.size === 1 ? members[0] : undefined;
  const bad = state.status !== "idle" && state.status !== "saved";

  return (
    <form action={action} className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5">
      <div>
        <h2 className="flex items-center gap-2 font-medium">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-background text-accent">
            <Cpu aria-hidden className="h-4 w-4" />
          </span>
          {t.title}
        </h2>
        <p className="mt-1 text-xs text-muted">{t.subtitle}</p>
        {members.length > 0 && (
          <p className="mt-2 rounded-md bg-background px-2 py-1 text-xs">
            <span className="text-muted">{t.current}</span> <span className="font-mono">{summary}</span>
          </p>
        )}
      </div>
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="teamId" value={teamId} />
      <ProviderModelFields
        providers={providers}
        initialProvider={common?.provider === "demo" ? undefined : common?.provider}
        initialModel={common?.provider === "demo" ? undefined : common?.model}
        labels={{ provider: t.provider, model: t.model }}
      />
      <p className="-mt-2 text-xs text-muted">{t.sharedNote}</p>
      {state.status !== "idle" && (
        <p role={bad ? "alert" : "status"} className={`text-sm ${bad ? "text-danger" : "text-muted"}`}>
          {state.status === "saved" ? t.saved.replace("{n}", String(state.count ?? 0)) : t.errors[state.status as keyof typeof t.errors]}
        </p>
      )}
      <div>
        <button
          type="submit"
          disabled={pending || members.length === 0}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60"
        >
          {members.length === 1 ? t.applyOne : t.apply.replace("{n}", String(members.length))}
        </button>
      </div>
    </form>
  );
}
