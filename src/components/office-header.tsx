import { Suspense } from "react";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { BudgetBanner } from "./budget-banner";
import { OfficeNav, OfficeNavFallback, type NavItem } from "./office-nav";
import { SignOutButton } from "./sign-out-button";
import { SiteHeader } from "./site-header";

/** Cabecera de las páginas privadas: navegación de la oficina (con la sección activa marcada) + cerrar sesión. */
export async function OfficeHeader() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  const o = dict.office;
  const items: NavItem[] = [
    { href: `/${lang}/office`, label: o.title, icon: "office" },
    { href: `/${lang}/office/org`, label: dict.org.nav, icon: "org" },
    { href: `/${lang}/office/meetings`, label: dict.meetings.nav, icon: "meetings" },
    { href: `/${lang}/office/teams`, label: o.teams, icon: "teams" },
    { href: `/${lang}/office/settings/providers`, label: o.providers, icon: "providers" },
    { href: `/${lang}/office/settings/skills`, label: o.skills, icon: "skills" },
    { href: `/${lang}/office/connectors`, label: dict.connectors.nav, icon: "connectors" },
    { href: `/${lang}/office/automations`, label: dict.automations.nav, icon: "automations" },
    { href: `/${lang}/office/usage`, label: dict.usage.nav, icon: "usage" },
  ];
  const nav = {
    items,
    label: o.title,
    labels: { menu: dict.common.menu, more: dict.common.more },
    footer: <SignOutButton lang={lang} label={dict.common.signOut} />,
  };
  return (
    <>
      <SiteHeader>
        {/* usePathname() es dato de la petición en rutas con parámetros: va en Suspense (Next 16). */}
        <Suspense fallback={<OfficeNavFallback {...nav} />}>
          <OfficeNav {...nav} />
        </Suspense>
        {/* En pantallas pequeñas, cerrar sesión va dentro del menú. */}
        <span className="hidden whitespace-nowrap lg:block">
          <SignOutButton lang={lang} label={dict.common.signOut} />
        </span>
      </SiteHeader>
      <Suspense fallback={null}>
        <BudgetBanner lang={lang} t={dict.usage.budget} />
      </Suspense>
    </>
  );
}
