"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";

type Props = { mode: "login" | "signup"; lang: Locale; t: Dictionary["auth"] };

const inputClass =
  "w-full rounded-md border border-border bg-surface px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function AuthForm({ mode, lang, t }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");

    const { error: authError } =
      mode === "signup"
        ? await authClient.signUp.email({ name: String(form.get("name") ?? ""), email, password })
        : await authClient.signIn.email({ email, password });

    setPending(false);
    if (authError) {
      setError(authError.status === 401 ? t.errorCredentials : t.errorGeneric);
      return;
    }
    // La oficina decide: si aún no hay organización, manda al onboarding.
    router.push(`/${lang}/office`);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex w-full max-w-sm flex-col gap-4">
      <h1 className="text-2xl font-semibold">{mode === "signup" ? t.signupTitle : t.loginTitle}</h1>

      {mode === "signup" && (
        <label className="flex flex-col gap-1 text-sm">
          {t.name}
          <input name="name" required maxLength={80} autoComplete="name" className={inputClass} />
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">
        {t.email}
        <input name="email" type="email" required autoComplete="email" className={inputClass} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t.password}
        <input
          name="password"
          type="password"
          required
          minLength={10}
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          aria-describedby={mode === "signup" ? "password-hint" : undefined}
          className={inputClass}
        />
        {mode === "signup" && (
          <span id="password-hint" className="text-xs text-muted">
            {t.passwordHint}
          </span>
        )}
      </label>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground disabled:opacity-60"
      >
        {mode === "signup" ? t.submitSignup : t.submitLogin}
      </button>

      <Link href={`/${lang}/${mode === "signup" ? "login" : "signup"}`} className="text-sm text-muted underline">
        {mode === "signup" ? t.toLogin : t.toSignup}
      </Link>
    </form>
  );
}
