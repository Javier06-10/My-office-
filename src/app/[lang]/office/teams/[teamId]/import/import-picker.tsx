"use client";

import { ArrowRight } from "lucide-react";
import { useActionState, useMemo, useState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { RepoSummary, UserInstallation } from "@/lib/github";
import { importRepoAction, type ImportState } from "../../actions";

type Props = {
  lang: Locale;
  teamId: string;
  installations: (UserInstallation & { repos: RepoSummary[] })[];
  adjustUrl: string;
  t: Dictionary["importRepo"];
};

function relativeDate(iso: string | null, lang: Locale): string {
  if (!iso) return "";
  const days = Math.round((Date.parse(iso) - Date.now()) / 86_400_000);
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  if (Math.abs(days) < 1) return rtf.format(Math.round((Date.parse(iso) - Date.now()) / 3_600_000), "hour");
  if (Math.abs(days) < 31) return rtf.format(days, "day");
  return rtf.format(Math.round(days / 30), "month");
}

/** Selector de repos estilo "Import Git Repository": cuenta, buscador y botón Importar por fila. */
export function ImportPicker({ lang, teamId, installations, adjustUrl, t }: Props) {
  const [account, setAccount] = useState(installations[0]?.id ?? "");
  const [query, setQuery] = useState("");
  const [state, action, pending] = useActionState(importRepoAction, { status: "idle" } as ImportState);
  const current = installations.find((i) => i.id === account);
  const repos = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (current?.repos ?? []).filter((r) => !q || r.fullName.toLowerCase().includes(q)).slice(0, 50);
  }, [current, query]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm sm:w-64">
          {/* Avatar de 20 px servido por GitHub: no compensa configurar next/image para él. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {current && <img src={current.avatarUrl} alt="" width={20} height={20} className="rounded-full" />}
          <span className="sr-only">{t.account}</span>
          <select value={account} onChange={(e) => setAccount(e.target.value)} className="flex-1 bg-transparent outline-none">
            {installations.map((i) => (
              <option key={i.id} value={i.id}>
                {i.accountLogin}
              </option>
            ))}
          </select>
        </label>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.search}
          aria-label={t.search}
          className="flex-1 rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
      </div>

      {state.status !== "idle" && (
        <p role="alert" className="text-sm text-danger">
          {t.errors[state.status]}
        </p>
      )}

      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
        {repos.length === 0 && <li className="p-4 text-sm text-muted">{t.noRepos}</li>}
        {repos.map((r) => (
          <li key={r.fullName} className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="flex items-center gap-2 truncate text-sm font-medium">
                {r.fullName.split("/")[1]}
                {r.private && <span className="rounded border border-border px-1.5 text-[10px] text-muted">{t.private}</span>}
              </p>
              <p className="truncate text-xs text-muted">
                {[r.language, r.pushedAt ? `${t.updated} ${relativeDate(r.pushedAt, lang)}` : null].filter(Boolean).join(" · ")}
              </p>
            </div>
            <form action={action}>
              <input type="hidden" name="lang" value={lang} />
              <input type="hidden" name="teamId" value={teamId} />
              <input type="hidden" name="installationId" value={account} />
              <input type="hidden" name="repo" value={r.fullName} />
              <button
                type="submit"
                disabled={pending}
                className="rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background disabled:opacity-60"
              >
                {t.import}
              </button>
            </form>
          </li>
        ))}
      </ul>

      <a href={adjustUrl} className="inline-flex items-center gap-1 text-sm text-muted underline">
        {t.adjust} <ArrowRight aria-hidden className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}
