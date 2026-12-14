"use client";

import { BarChart3, Building2, Gavel, KeyRound, Network, Plug, Puzzle, Users, Zap } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ICONS = { office: Building2, org: Network, meetings: Gavel, teams: Users, providers: KeyRound, skills: Puzzle, connectors: Plug, automations: Zap, usage: BarChart3 };
export type NavItem = { href: string; label: string; icon: keyof typeof ICONS };
type Item = NavItem;

function NavIcon({ name }: { name: NavItem["icon"] }) {
  const Icon = ICONS[name];
  return <Icon aria-hidden className="h-4 w-4" />;
}

/**
 * Navegación de la oficina: marca la sección en la que estás (fondo y color de acento) y responde al pasar
 * el ratón. "Mis departamentos" incluye las salas por dentro; el resto, todo lo que cuelga de su ruta.
 */
export function OfficeNav({ items, label }: { items: Item[]; label: string }) {
  const pathname = usePathname();
  const home = items[0]?.href;
  const isActive = (href: string) =>
    href === home ? pathname === href || pathname.startsWith(`${href}/rooms`) || pathname.startsWith(`${href}/agents`) : pathname.startsWith(href);

  return (
    <nav aria-label={label} className="flex items-center gap-1 rounded-full border border-border bg-surface p-1 text-sm">
      {items.map((it) => {
        const active = isActive(it.href);
        return (
          <Link
            key={it.href}
            href={it.href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 transition-colors duration-150 ${
              active
                ? "bg-accent font-medium text-accent-foreground shadow-sm"
                : "text-muted hover:bg-background hover:text-foreground"
            }`}
          >
            <NavIcon name={it.icon} />
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Versión sin datos de la petición (mientras carga): los mismos enlaces, sin marcar ninguno. */
export function OfficeNavFallback({ items, label }: { items: Item[]; label: string }) {
  return (
    <nav aria-label={label} className="flex items-center gap-1 rounded-full border border-border bg-surface p-1 text-sm">
      {items.map((it) => (
        <Link key={it.href} href={it.href} className="flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-muted">
          <NavIcon name={it.icon} />
          {it.label}
        </Link>
      ))}
    </nav>
  );
}
