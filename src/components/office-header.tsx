import Link from "next/link";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { SignOutButton } from "./sign-out-button";
import { SiteHeader } from "./site-header";

/** Cabecera de las páginas privadas: navegación de la oficina + cerrar sesión. */
export async function OfficeHeader() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <SiteHeader>
      <nav className="flex items-center gap-4 text-sm">
        <Link href={`/${lang}/office`} className="text-muted hover:text-foreground">
          {dict.office.title}
        </Link>
        <Link href={`/${lang}/office/teams`} className="text-muted hover:text-foreground">
          {dict.office.teams}
        </Link>
        <Link href={`/${lang}/office/settings/providers`} className="text-muted hover:text-foreground">
          {dict.office.providers}
        </Link>
        <Link href={`/${lang}/office/settings/skills`} className="text-muted hover:text-foreground">
          {dict.office.skills}
        </Link>
        <Link href={`/${lang}/office/settings/mcp`} className="text-muted hover:text-foreground">
          {dict.office.mcp}
        </Link>
        <Link href={`/${lang}/office/settings/github`} className="text-muted hover:text-foreground">
          {dict.office.github}
        </Link>
      </nav>
      <SignOutButton lang={lang} label={dict.common.signOut} />
    </SiteHeader>
  );
}
