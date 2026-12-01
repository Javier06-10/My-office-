"use client";

import { Cpu } from "lucide-react";
import { useActionState } from "react";
import { ProviderModelFields } from "@/components/provider-model-fields";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { ProviderId } from "@/lib/providers/catalog";
import { saveAgentConfigAction, type AgentConfigState } from "./actions";

const field =
  "w-full rounded-md border border-border bg-background px-3 py-2 font-normal outline-none focus-visible:ring-2 focus-visible:ring-accent";

/** Proveedor, modelo, nombre, descripción, instrucciones y temperatura del agente. */
export function AgentConfigForm({
  lang,
  agent,
  providers,
  t,
}: {
  lang: Locale;
  agent: { id: string; name: string; description: string; provider: string; model: string; systemPrompt: string; temperature: number | null };
  providers: ProviderId[];
  t: Dictionary["agentConfig"];
}) {
  const [state, action, pending] = useActionState(saveAgentConfigAction, { status: "idle" } as AgentConfigState);
  const bad = state.status === "error" || state.status === "provider";
  return (
    <form action={action} className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5">
      <div>
        <h3 className="flex items-center gap-2 font-medium">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-background text-accent">
            <Cpu aria-hidden className="h-4 w-4" />
          </span>
          {t.title}
        </h3>
        <p className="mt-1 text-xs text-muted">{t.subtitle}</p>
      </div>
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="agentId" value={agent.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t.name}
          <input name="name" required maxLength={60} defaultValue={agent.name} className={field} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t.description}
          <input name="description" maxLength={300} defaultValue={agent.description} className={field} />
        </label>
      </div>
      <ProviderModelFields
        providers={providers}
        initialProvider={agent.provider}
        initialModel={agent.model}
        labels={{ provider: t.provider, model: t.model, modelHint: t.modelHint, noKey: t.noKey }}
      />
      <p className="-mt-2 text-xs text-muted">{t.costNote}</p>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t.prompt}
        <textarea name="systemPrompt" rows={6} maxLength={20_000} defaultValue={agent.systemPrompt} className={`${field} text-sm`} />
      </label>
      <label className="flex max-w-56 flex-col gap-1.5 text-sm font-medium">
        {t.temperature}
        <input
          name="temperature"
          type="number"
          step="0.1"
          min={0}
          max={2}
          defaultValue={agent.temperature ?? ""}
          placeholder={t.temperatureDefault}
          className={field}
        />
      </label>
      {state.status !== "idle" && (
        <p role={bad ? "alert" : "status"} className={`text-sm ${bad ? "text-danger" : "text-muted"}`}>
          {state.status === "saved" ? t.saved : t.errors[state.status]}
        </p>
      )}
      <div>
        <button type="submit" disabled={pending} className="rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground disabled:opacity-60">
          {t.save}
        </button>
      </div>
    </form>
  );
}
