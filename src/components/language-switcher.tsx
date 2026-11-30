"use client";

import { Check, ChevronDown, Globe } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { locales, type Locale } from "@/i18n/config";

const NAMES: Record<Locale, string> = { es: "Español", en: "English" };

/**
 * Desplegable de idioma: cambia el prefijo de la ruta actual y recuerda la elección en una cookie.
 * Se cierra al elegir, al hacer clic fuera o con Escape.
 */
export function LanguageSwitcher({ current, label }: { current: Locale; label: string }) {
  const pathname = usePathname();
  const rest = pathname.replace(/^\/[^/]+/, "");
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative text-sm">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-foreground hover:bg-background"
      >
        <Globe aria-hidden className="h-4 w-4 text-muted" />
        {current.toUpperCase()}
        <ChevronDown aria-hidden className={`h-3.5 w-3.5 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul id={menuId} className="absolute right-0 z-50 mt-2 min-w-40 overflow-hidden rounded-xl border border-border bg-surface py-1 shadow-lg">
          {locales.map((l) => (
            <li key={l}>
              <Link
                href={`/${l}${rest}`}
                hrefLang={l}
                lang={l}
                aria-current={l === current ? "true" : undefined}
                onClick={() => {
                  document.cookie = `myoficina_locale=${l}; path=/; max-age=31536000; samesite=lax`;
                  setOpen(false);
                }}
                className={`flex items-center justify-between gap-3 px-3 py-2 hover:bg-background ${l === current ? "font-medium" : "text-muted"}`}
              >
                {NAMES[l]}
                {l === current && <Check aria-hidden className="h-4 w-4 text-accent" />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
