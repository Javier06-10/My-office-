import { Suspense } from "react";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { OfficeNav, OfficeNavFallback } from "./office-nav";
import { SignOutButton } from "./sign-out-button";
import { SiteHeader } from "./site-header";

/** Cabecera de las páginas privadas: navegación de la oficina (con la sección activa marcada) + cerrar sesión. */
export async function OfficeHeader() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  const o = dict.office;
  const items = [
    { href: `/${lang}/office`, label: o.title, icon: "🏢" },
    { href: `/${lang}/office/teams`, label: o.teams, icon: "👥" },
    { href: `/${lang}/office/settings/providers`, label: o.providers, icon: "🔑" },
    { href: `/${lang}/office/settings/skills`, label: o.skills, icon: "🧩" },
    { href: `/${lang}/office/settings/mcp`, label: o.mcp, icon: "🔌" },
    { href: `/${lang}/office/settings/github`, label: o.github, icon: "⎇" },
  ];
  return (
    <SiteHeader>
      {/* usePathname() es dato de la petición en rutas con parámetros: va en Suspense (Next 16). */}
      <Suspense fallback={<OfficeNavFallback items={items} label={o.title} />}>
        <OfficeNav items={items} label={o.title} />
      </Suspense>
      <SignOutButton lang={lang} label={dict.common.signOut} />
    </SiteHeader>
  );
}
