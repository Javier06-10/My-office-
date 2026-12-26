"use client";

import { useActionState, useRef } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { saveSkillAction, type SkillFormState } from "./actions";

const initial: SkillFormState = { status: "idle" };

const EXAMPLE = `---
name: revisor-de-codigo
description: Revisa cambios de código buscando errores y riesgos. Úsala al revisar un diff o un PR.
---
# Revisor de código

1. Lee primero los tests que cambian.
2. Señala errores con archivo y línea.
`;

/** `source`: SKILL.md de la skill que se está editando (guardar con el mismo `name` la actualiza). */
export function SkillForm({ lang, t, source }: { lang: Locale; t: Dictionary["skills"]; source?: string }) {
  const [state, action, pending] = useActionState(saveSkillAction, initial);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const isError = state.status !== "idle" && state.status !== "saved";

  return (
    <form action={action} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
      <h2 className="font-medium">{source ? t.editing : t.add}</h2>
      <input type="hidden" name="lang" value={lang} />
      <label className="flex flex-col gap-1 text-sm">
        {t.source}
        <textarea
          ref={textRef}
          name="source"
          required
          rows={12}
          defaultValue={source}
          placeholder={EXAMPLE}
          spellCheck={false}
          aria-describedby="skill-hint"
          className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        <span id="skill-hint" className="text-xs text-muted">
          {t.sourceHint}
        </span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t.file}
        <input
          type="file"
          accept=".md,text/markdown,text/plain"
          className="text-sm"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file && textRef.current) textRef.current.value = await file.text();
          }}
        />
      </label>
      {state.status !== "idle" && (
        <p role={isError ? "alert" : "status"} className={`text-sm ${isError ? "text-danger" : "text-muted"}`}>
          {state.status === "saved" ? t.saved : t.errors[state.status]}
        </p>
      )}
      <div>
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground disabled:opacity-60"
        >
          {t.save}
        </button>
      </div>
    </form>
  );
}
