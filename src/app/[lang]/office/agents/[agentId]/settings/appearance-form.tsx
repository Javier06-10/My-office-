"use client";

import { useActionState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { ACCESSORIES, AVATAR_COLORS, type Appearance } from "@/lib/office/appearance";
import { saveAppearanceAction, type AgentToolsState } from "./actions";

export function AppearanceForm({
  lang,
  agentId,
  current,
  t,
}: {
  lang: Locale;
  agentId: string;
  current: Appearance;
  t: Dictionary["appearance"];
}) {
  const [state, action, pending] = useActionState(saveAppearanceAction, { status: "idle" } as AgentToolsState);
  return (
    <form action={action} className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
      <h3 className="font-medium">{t.title}</h3>
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="agentId" value={agentId} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm">{t.color}</legend>
        <div className="flex flex-wrap gap-2">
          {AVATAR_COLORS.map((c) => (
            <label key={c} className="cursor-pointer">
              <input type="radio" name="color" value={c} defaultChecked={c === current.color} className="peer sr-only" aria-label={c} />
              <span
                className="block h-8 w-8 rounded-full border-2 border-transparent peer-checked:border-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-accent"
                style={{ backgroundColor: c }}
              />
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-1 text-sm sm:max-w-56">
        {t.accessory}
        <select
          name="accessory"
          defaultValue={current.accessory}
          className="rounded-md border border-border bg-background px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {ACCESSORIES.map((a) => (
            <option key={a} value={a}>
              {t.accessories[a]}
            </option>
          ))}
        </select>
      </label>
      {state.status !== "idle" && (
        <p role={state.status === "error" ? "alert" : "status"} className={`text-sm ${state.status === "error" ? "text-danger" : "text-muted"}`}>
          {state.status === "saved" ? t.saved : t.error}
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
