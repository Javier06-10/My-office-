import Link from "next/link";
import type { ReactNode } from "react";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { LanguageSwitcher } from "./language-switcher";

export async function SiteHeader({ children }: { children?: ReactNode }) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <header className="flex items-center justify-between border-b border-border px-6 py-4">
      <Link href={`/${lang}`} className="font-semibold tracking-tight">
        {dict.common.appName}
      </Link>
      <div className="flex items-center gap-4">
        {children}
        <LanguageSwitcher current={lang} label={dict.common.language} />
      </div>
    </header>
  );
}
