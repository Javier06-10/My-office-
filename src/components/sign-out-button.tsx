"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import type { Locale } from "@/i18n/config";

export function SignOutButton({ lang, label }: { lang: Locale; label: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="text-sm text-muted hover:text-foreground"
      onClick={async () => {
        await authClient.signOut();
        router.push(`/${lang}`);
        router.refresh();
      }}
    >
      {label}
    </button>
  );
}
