"use client";

import { Loader2, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { applyPromptsAction } from "./actions";

/** Escribe instrucciones completas a los agentes: solo a los que no tienen, o a todos. */
export function PromptsCard({ lang, t }: { lang: Locale; t: Dictionary["teams"] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"empty" | "all" | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState(false);

  async function run(onlyEmpty: boolean) {
    if (!onlyEmpty && !window.confirm(t.promptsAllConfirm)) return;
    setBusy(onlyEmpty ? "empty" : "all");
    setError(false);
    setResult(null);
    const n = await applyPromptsAction({ lang, onlyEmpty }).catch(() => null);
    setBusy(null);
    if (n === null) setError(true);
    else {
      setResult(t.promptsDone.replace("{n}", String(n)));
      router.refresh();
    }
  }

  const btn = "inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:border-accent hover:text-accent disabled:opacity-50";
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-5 py-4">
      <div className="max-w-2xl">
        <h2 className="flex items-center gap-2 font-medium">
          <Wand2 aria-hidden className="h-4 w-4 text-accent" /> {t.promptsTitle}
        </h2>
        <p className="mt-0.5 text-xs text-muted">{t.promptsHint}</p>
        {result && (
          <p role="status" className="mt-1 text-xs text-[#166534]">
            {result}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-1 text-xs text-danger">
            {t.promptsError}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => run(true)} disabled={busy !== null} className={btn}>
          {busy === "empty" && <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />}
          {t.promptsFill}
        </button>
        <button type="button" onClick={() => run(false)} disabled={busy !== null} className={btn}>
          {busy === "all" && <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />}
          {t.promptsAll}
        </button>
      </div>
    </section>
  );
}
