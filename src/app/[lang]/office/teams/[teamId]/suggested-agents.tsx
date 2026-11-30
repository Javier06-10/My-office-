"use client";

import { Check, Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { DEFAULT_MODEL, PROVIDER_LABELS, SUGGESTED_MODELS, type ProviderId } from "@/lib/providers/catalog";
import { addExistingMemberAction, createTeamMemberAction } from "../actions";
import { field } from "../forms";

type CatalogAgent = { name: string; role: string; expertise: string };

/**
 * Agentes del área del equipo: los que ya tienes de esa área (se añaden tal cual) y un catálogo de roles típicos
 * de la categoría (se crean ya preparados para su rol con el proveedor elegido). Todo con un clic.
 */
export function SuggestedAgents({
  lang,
  teamId,
  area,
  catalog,
  existing,
  memberNames,
  providers,
  t,
  tm,
}: {
  lang: Locale;
  teamId: string;
  area: string;
  catalog: CatalogAgent[];
  existing: { id: string; name: string; role: string }[];
  memberNames: string[];
  providers: ProviderId[];
  t: Dictionary["suggested"];
  tm: Dictionary["newMember"];
}) {
  const router = useRouter();
  const first = providers.find((p) => p !== "demo") ?? providers[0];
  const [provider, setProvider] = useState<ProviderId | undefined>(first);
  const [model, setModel] = useState(first ? DEFAULT_MODEL[first] : "");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const inTeam = new Set(memberNames.map((n) => n.toLocaleLowerCase()));

  async function run(key: string, fn: () => Promise<boolean>) {
    setBusy(key);
    setError(false);
    const ok = await fn();
    setBusy(null);
    if (ok) router.refresh();
    else setError(true);
  }

  const addNew = (a: CatalogAgent) =>
    run(`new:${a.name}`, async () => {
      if (!provider) return false;
      const fd = new FormData();
      for (const [k, v] of Object.entries({ lang, teamId, name: a.name, role: a.role, provider, model, systemPrompt: "", expertise: a.expertise })) {
        fd.set(k, v);
      }
      const res = await createTeamMemberAction({ status: "idle" }, fd);
      return res.status === "saved";
    });

  const addButton =
    "inline-flex shrink-0 items-center gap-1 rounded-md bg-accent px-3 py-1 text-xs font-medium text-accent-foreground disabled:opacity-60";

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
      {existing.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="font-medium">{t.existingTitle.replace("{area}", area)}</h2>
          <ul className="flex flex-col gap-2">
            {existing.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 rounded-lg bg-background p-2 text-sm">
                <span>
                  <span className="font-medium">{a.name}</span>
                  {a.role && <span className="block text-xs text-muted">{a.role}</span>}
                </span>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => run(`old:${a.id}`, () => addExistingMemberAction({ lang, teamId, agentId: a.id, role: a.role }))}
                  className={addButton}
                >
                  {t.add}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <h2 className="font-medium">{t.title.replace("{area}", area)}</h2>
        <p className="text-xs text-muted">{t.subtitle}</p>
        {provider && (
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs text-muted">
              {tm.provider}
              <select
                value={provider}
                onChange={(e) => {
                  const p = e.target.value as ProviderId;
                  setProvider(p);
                  setModel(DEFAULT_MODEL[p]);
                }}
                className={`${field} py-1.5 text-sm text-foreground`}
              >
                {providers.map((p) => (
                  <option key={p} value={p}>
                    {PROVIDER_LABELS[p]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              {tm.model}
              <input
                list={`suggested-models-${teamId}`}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className={`${field} py-1.5 font-mono text-sm text-foreground`}
              />
              <datalist id={`suggested-models-${teamId}`}>
                {SUGGESTED_MODELS[provider].map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
          </div>
        )}
        <ul className="grid gap-2 sm:grid-cols-2">
          {catalog.map((a) => {
            const already = inTeam.has(a.name.toLocaleLowerCase());
            return (
              <li key={a.name} className="flex flex-col gap-1 rounded-lg bg-background p-3 text-sm">
                <span className="flex items-start justify-between gap-2">
                  <span>
                    <span className="font-medium">{a.name}</span>
                    <span className="block text-xs text-muted">{a.role}</span>
                  </span>
                  {already ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted">
                      <Check aria-hidden className="h-3.5 w-3.5" /> {t.inTeam}
                    </span>
                  ) : (
                    <button type="button" disabled={busy !== null || !provider} onClick={() => addNew(a)} className={addButton}>
                      {busy === `new:${a.name}` ? (
                        <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus aria-hidden className="h-3.5 w-3.5" />
                      )}
                      {t.add}
                    </button>
                  )}
                </span>
                <span className="text-xs text-muted">{a.expertise}</span>
              </li>
            );
          })}
        </ul>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {t.error}
        </p>
      )}
    </section>
  );
}
