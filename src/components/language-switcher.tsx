"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { locales, type Locale } from "@/i18n/config";

const LABELS: Record<Locale, string> = { es: "ES", en: "EN" };

/** Cambia el prefijo de idioma de la ruta actual y recuerda la elección en una cookie. */
export function LanguageSwitcher({ current, label }: { current: Locale; label: string }) {
  const pathname = usePathname();
  const rest = pathname.replace(/^\/[^/]+/, "");

  return (
    <nav aria-label={label} className="flex gap-1 text-sm">
      {locales.map((l) => (
        <Link
          key={l}
          href={`/${l}${rest}`}
          hrefLang={l}
          aria-current={l === current ? "true" : undefined}
          onClick={() => {
            document.cookie = `myoficina_locale=${l}; path=/; max-age=31536000; samesite=lax`;
          }}
          className={`rounded px-2 py-1 ${
            l === current ? "bg-foreground text-background" : "text-muted hover:text-foreground"
          }`}
        >
          {LABELS[l]}
        </Link>
      ))}
    </nav>
  );
}
