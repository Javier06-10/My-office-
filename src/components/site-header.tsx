import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { LanguageSwitcher } from "./language-switcher";

export async function SiteHeader({ children }: { children?: ReactNode }) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <header className="relative flex items-center justify-between gap-4 border-b border-border px-4 py-4 sm:px-6">
      <Link href={`/${lang}`} className="font-semibold tracking-tight">
        {dict.common.appName}
      </Link>
      <div className="flex items-center gap-3 sm:gap-4">
        {children}
        {/* usePathname() es dato de la petición en rutas con parámetros: va en Suspense (Next 16). */}
        <Suspense fallback={<span className="w-16 text-sm text-muted">{lang.toUpperCase()}</span>}>
          <LanguageSwitcher current={lang} label={dict.common.language} />
        </Suspense>
      </div>
    </header>
  );
}
