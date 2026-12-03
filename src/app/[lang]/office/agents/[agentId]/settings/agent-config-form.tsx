"use client";

import { Cpu, Gauge, LifeBuoy, Loader2, Sparkles, Timer, Wand2 } from "lucide-react";
import { useActionState, useState } from "react";
import { ProviderModelFields } from "@/components/provider-model-fields";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { PROVIDER_LABELS, SUGGESTED_MODELS, type ProviderId } from "@/lib/providers/catalog";
import { EFFORTS, OUTPUT_TOKENS, PRESETS, VERBOSITIES, type AgentParams } from "@/lib/providers/params";
import { saveAgentConfigAction, suggestPromptAction, type AgentConfigState } from "./actions";

const field =
  "w-full rounded-md border border-border bg-background px-3 py-2 font-normal outline-none focus-visible:ring-2 focus-visible:ring-accent";

type Agent = {
  id: string;
  name: string;
  description: string;
  provider: string;
  model: string;
  systemPrompt: string;
  temperature: number | null;
  params: AgentParams;
};

/** Proveedor, modelo, instrucciones (con generador) y parámetros avanzados del agente. */
export function AgentConfigForm({ lang, agent, providers, t }: { lang: Locale; agent: Agent; providers: ProviderId[]; t: Dictionary["agentConfig"] }) {
  const [state, action, pending] = useActionState(saveAgentConfigAction, { status: "idle" } as AgentConfigState);
  const [prompt, setPrompt] = useState(agent.systemPrompt);
  const [generating, setGenerating] = useState(false);
  const [params, setParams] = useState<AgentParams>(agent.params);
  const [temperature, setTemperature] = useState(agent.temperature === null ? "" : String(agent.temperature));
  const bad = state.status === "error" || state.status === "provider";
  const set = (patch: Partial<AgentParams>) => setParams((p) => ({ ...p, ...patch }));
  const numberOrUndefined = (v: string) => (v === "" ? undefined : Number(v));

  async function generate() {
    setGenerating(true);
    const text = await suggestPromptAction(agent.id).catch(() => null);
    setGenerating(false);
    if (text) setPrompt(text);
  }

  function preset(key: keyof typeof PRESETS) {
    setParams(PRESETS[key].params);
    setTemperature(PRESETS[key].temperature === null ? "" : String(PRESETS[key].temperature));
  }

  return (
    <form action={action} className="flex flex-col gap-5 rounded-xl border border-border bg-surface p-5">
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
      <p className="-mt-3 text-xs text-muted">{t.costNote}</p>

      {/* Instrucciones con generador */}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={`prompt-${agent.id}`} className="text-sm font-medium">
            {t.prompt}
          </label>
          <button
            type="button"
            onClick={generate}
            disabled={generating}
            title={t.generateHint}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:border-accent hover:text-accent disabled:opacity-50"
          >
            {generating ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : <Wand2 aria-hidden className="h-3.5 w-3.5" />}
            {generating ? t.generating : t.generatePrompt}
          </button>
        </div>
        <textarea
          id={`prompt-${agent.id}`}
          name="systemPrompt"
          rows={10}
          maxLength={20_000}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          className={`${field} font-mono text-xs leading-relaxed`}
        />
        <p className="text-xs text-muted">{t.generateHint}</p>
      </div>

      {/* Ventana de parámetros */}
      <fieldset className="flex flex-col gap-4 rounded-xl border border-border bg-background/50 p-4">
        <legend className="flex items-center gap-2 px-1 text-sm font-medium">
          <Gauge aria-hidden className="h-4 w-4 text-accent" /> {t.advanced}
        </legend>
        <p className="-mt-2 text-xs text-muted">{t.advancedHint}</p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted">{t.presets}:</span>
          {(
            [
              ["precise", t.presetPrecise],
              ["balanced", t.presetBalanced],
              ["max", t.presetMax],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => preset(key)}
              className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 text-xs hover:border-accent hover:text-accent"
            >
              <Sparkles aria-hidden className="h-3 w-3" /> {label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.effort}
            <select name="effort" value={params.effort ?? ""} onChange={(e) => set({ effort: (e.target.value || undefined) as AgentParams["effort"] })} className={field}>
              <option value="">{t.effortDefault}</option>
              {EFFORTS.map((e) => (
                <option key={e} value={e}>
                  {t.efforts[e]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.maxOutputTokens}
            <select
              name="maxOutputTokens"
              value={params.maxOutputTokens ?? ""}
              onChange={(e) => set({ maxOutputTokens: numberOrUndefined(e.target.value) })}
              className={field}
            >
              <option value="">{t.tokensDefault}</option>
              {OUTPUT_TOKENS.map((n) => (
                <option key={n} value={n}>
                  {t.tokens.replace("{n}", n.toLocaleString(lang)).replace("{w}", Math.round(n * 0.7).toLocaleString(lang))}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.maxSteps}
            <input
              name="maxSteps"
              type="number"
              min={1}
              max={30}
              placeholder="8"
              value={params.maxSteps ?? ""}
              onChange={(e) => set({ maxSteps: numberOrUndefined(e.target.value) })}
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.historyLimit}
            <input
              name="historyLimit"
              type="number"
              min={4}
              max={200}
              placeholder="50"
              value={params.historyLimit ?? ""}
              onChange={(e) => set({ historyLimit: numberOrUndefined(e.target.value) })}
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.temperature}
            <input
              name="temperature"
              type="number"
              step="0.1"
              min={0}
              max={2}
              value={temperature}
              onChange={(e) => setTemperature(e.target.value)}
              placeholder={t.temperatureDefault}
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.topP}
            <input
              name="topP"
              type="number"
              step="0.05"
              min={0}
              max={1}
              value={params.topP ?? ""}
              onChange={(e) => set({ topP: numberOrUndefined(e.target.value) })}
              placeholder={t.temperatureDefault}
              className={field}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
            {t.verbosity}
            <select name="verbosity" value={params.verbosity ?? ""} onChange={(e) => set({ verbosity: (e.target.value || undefined) as AgentParams["verbosity"] })} className={field}>
              <option value="">{t.temperatureDefault}</option>
              {VERBOSITIES.map((v) => (
                <option key={v} value={v}>
                  {t.verbosities[v]}
                </option>
              ))}
            </select>
          </label>
        </div>
        {agent.provider === "anthropic" && <p className="text-xs text-muted">{t.temperatureNote}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.topK}
            <input name="topK" type="number" min={1} max={500} value={params.topK ?? ""} onChange={(e) => set({ topK: numberOrUndefined(e.target.value) })} placeholder={t.temperatureDefault} className={field} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.stopSequences}
            <textarea
              name="stopSequences"
              rows={2}
              value={(params.stopSequences ?? []).join("\n")}
              onChange={(e) => set({ stopSequences: e.target.value ? e.target.value.split("\n").slice(0, 4) : undefined })}
              placeholder={t.stopSequencesHint}
              className={`${field} font-mono text-xs`}
            />
          </label>
        </div>
      </fieldset>

      {/* Límites y modelo de respaldo */}
      <fieldset className="flex flex-col gap-4 rounded-xl border border-border bg-background/50 p-4">
        <legend className="flex items-center gap-2 px-1 text-sm font-medium">
          <Timer aria-hidden className="h-4 w-4 text-accent" /> {t.limits}
        </legend>
        <p className="-mt-2 text-xs text-muted">{t.limitsHint}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.timeoutSeconds}
            <input name="timeoutSeconds" type="number" min={10} max={3600} value={params.timeoutSeconds ?? ""} onChange={(e) => set({ timeoutSeconds: numberOrUndefined(e.target.value) })} placeholder={t.noLimit} className={field} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.tokenBudget}
            <input name="tokenBudget" type="number" min={1000} max={5_000_000} step={1000} value={params.tokenBudget ?? ""} onChange={(e) => set({ tokenBudget: numberOrUndefined(e.target.value) })} placeholder={t.noLimit} className={field} />
          </label>
        </div>
        <div className="flex items-center gap-2 text-sm font-medium">
          <LifeBuoy aria-hidden className="h-4 w-4 text-accent" /> {t.fallback}
        </div>
        <p className="-mt-3 text-xs text-muted">{t.fallbackHint}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.provider}
            <select
              name="fallbackProvider"
              value={params.fallbackProvider ?? ""}
              onChange={(e) => set({ fallbackProvider: (e.target.value || undefined) as AgentParams["fallbackProvider"], fallbackModel: e.target.value ? SUGGESTED_MODELS[e.target.value as ProviderId][0] : undefined })}
              className={field}
            >
              <option value="">{t.noFallback}</option>
              {providers
                .filter((p): p is "anthropic" | "openai" => p === "anthropic" || p === "openai")
                .map((p) => (
                  <option key={p} value={p}>
                    {PROVIDER_LABELS[p]}
                  </option>
                ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.model}
            <input
              name="fallbackModel"
              list={`fallback-models-${agent.id}`}
              disabled={!params.fallbackProvider}
              value={params.fallbackModel ?? ""}
              onChange={(e) => set({ fallbackModel: e.target.value || undefined })}
              className={`${field} font-mono disabled:opacity-50`}
            />
            <datalist id={`fallback-models-${agent.id}`}>
              {(params.fallbackProvider ? SUGGESTED_MODELS[params.fallbackProvider] : []).map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
        </div>
      </fieldset>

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
