"use client";

import { useId, useState } from "react";
import { DEFAULT_MODEL, PROVIDER_LABELS, SUGGESTED_MODELS, type ProviderId } from "@/lib/providers/catalog";

const field =
  "w-full rounded-md border border-border bg-background px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent";

/**
 * Proveedor + modelo: al cambiar de proveedor propone su modelo por defecto; el modelo admite uno sugerido
 * o el id exacto. Si el proveedor actual ya no tiene clave, se muestra igual (marcado) para no perderlo.
 */
export function ProviderModelFields({
  providers,
  initialProvider,
  initialModel,
  labels,
}: {
  providers: ProviderId[];
  initialProvider?: string;
  initialModel?: string;
  labels: { provider: string; model: string; modelHint?: string; noKey?: string };
}) {
  const fallback = providers.find((p) => p !== "demo") ?? providers[0];
  const start = (initialProvider && (providers as string[]).includes(initialProvider) ? initialProvider : fallback) as ProviderId;
  const [provider, setProvider] = useState<ProviderId>(start);
  const [model, setModel] = useState(initialProvider === start && initialModel ? initialModel : DEFAULT_MODEL[start]);
  const listId = useId();

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {labels.provider}
        <select
          name="provider"
          value={provider}
          onChange={(e) => {
            const p = e.target.value as ProviderId;
            setProvider(p);
            setModel(DEFAULT_MODEL[p]);
          }}
          className={`${field} font-normal`}
        >
          {providers.map((p) => (
            <option key={p} value={p}>
              {PROVIDER_LABELS[p]}
            </option>
          ))}
        </select>
        {initialProvider && !(providers as string[]).includes(initialProvider) && labels.noKey && (
          <span className="text-xs font-normal text-danger">{labels.noKey.replace("{provider}", initialProvider)}</span>
        )}
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {labels.model}
        <input name="model" required list={listId} value={model} onChange={(e) => setModel(e.target.value)} className={`${field} font-mono font-normal`} />
        <datalist id={listId}>
          {SUGGESTED_MODELS[provider].map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        {labels.modelHint && <span className="text-xs font-normal text-muted">{labels.modelHint}</span>}
      </label>
    </div>
  );
}
