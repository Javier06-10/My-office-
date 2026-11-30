"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = { href: string; label: string; icon: string };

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
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-colors duration-150 ${
              active
                ? "bg-accent font-medium text-accent-foreground shadow-sm"
                : "text-muted hover:bg-background hover:text-foreground"
            }`}
          >
            <span aria-hidden className="text-xs">
              {it.icon}
            </span>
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
        <Link key={it.href} href={it.href} className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-muted">
          <span aria-hidden className="text-xs">
            {it.icon}
          </span>
          {it.label}
        </Link>
      ))}
    </nav>
  );
}
