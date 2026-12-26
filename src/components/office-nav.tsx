"use client";

import { BarChart3, Building2, ChevronDown, Gavel, KeyRound, Menu, Network, Plug, Puzzle, Users, Zap } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

const ICONS = { office: Building2, org: Network, meetings: Gavel, teams: Users, providers: KeyRound, skills: Puzzle, connectors: Plug, automations: Zap, usage: BarChart3 };
export type NavItem = { href: string; label: string; icon: keyof typeof ICONS };
type Item = NavItem;

function NavIcon({ name }: { name: NavItem["icon"] }) {
  const Icon = ICONS[name];
  return <Icon aria-hidden className="h-4 w-4" />;
}

/** Secciones siempre a la vista desde `lg`; las demás van en «Más» hasta que caben todas (`2xl`). */
const PRIMARY = 4;

type Props = {
  items: Item[];
  label: string;
  labels: { menu: string; more: string };
  /** Acciones del final del menú de pantallas pequeñas (cerrar sesión). */
  footer?: ReactNode;
};

const linkClass = (active: boolean) =>
  `items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 transition-colors duration-150 ${
    active ? "bg-accent font-medium text-accent-foreground shadow-sm" : "text-muted hover:bg-background hover:text-foreground"
  }`;

/**
 * Navegación de la oficina: marca la sección en la que estás (fondo y color de acento) y responde al pasar
 * el ratón. "Mis departamentos" incluye las salas por dentro; el resto, todo lo que cuelga de su ruta.
 */
export function OfficeNav(props: Props) {
  return <NavView {...props} pathname={usePathname()} />;
}

/** Versión sin datos de la petición (mientras carga): lo mismo, sin marcar ninguna sección. */
export function OfficeNavFallback(props: Props) {
  return <NavView {...props} pathname={null} />;
}

/**
 * Tres tamaños, solo con CSS (sin medir ni parpadear al cargar):
 * - `2xl`: todas las secciones en línea.
 * - `lg`: las principales en línea y el resto en «Más».
 * - menos: un único botón «Menú» con todas.
 */
function NavView({ items, label, labels, footer, pathname }: Props & { pathname: string | null }) {
  const home = items[0]?.href;
  const isActive = (href: string) => {
    if (pathname === null) return false;
    return href === home ? pathname === href || pathname.startsWith(`${href}/rooms`) || pathname.startsWith(`${href}/agents`) : pathname.startsWith(href);
  };
  const rest = items.slice(PRIMARY);

  return (
    <nav aria-label={label} className="text-sm">
      <div className="hidden items-center gap-1 rounded-full border border-border bg-surface p-1 lg:flex">
        {items.map((it, i) => (
          <Link
            key={it.href}
            href={it.href}
            aria-current={isActive(it.href) ? "page" : undefined}
            className={`${i < PRIMARY ? "flex" : "hidden 2xl:flex"} ${linkClass(isActive(it.href))}`}
          >
            <NavIcon name={it.icon} />
            {it.label}
          </Link>
        ))}
        <NavMenu className="relative 2xl:hidden" menuClass="right-0 mt-2 min-w-56" button={labels.more} buttonClass={`flex ${linkClass(rest.some((it) => isActive(it.href)))}`} items={rest} isActive={isActive} />
      </div>
      <NavMenu
        className="lg:hidden"
        // Sin `relative` en su contenedor: se coloca respecto a la cabecera, a todo el ancho en móvil.
        menuClass="inset-x-4 top-full -mt-2 sm:left-auto sm:right-6 sm:min-w-64"
        button={labels.menu}
        buttonClass="flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 hover:bg-background"
        icon={<Menu aria-hidden className="h-4 w-4 text-muted" />}
        items={items}
        isActive={isActive}
        footer={footer}
      />
    </nav>
  );
}

/** Botón con la lista de secciones debajo. Se cierra al elegir, al hacer clic fuera o con Escape. */
function NavMenu({
  button,
  buttonClass,
  icon,
  className,
  menuClass,
  items,
  isActive,
  footer,
}: {
  button: string;
  buttonClass: string;
  icon?: ReactNode;
  className: string;
  /** Posición y ancho de la lista. */
  menuClass: string;
  items: Item[];
  isActive: (href: string) => boolean;
  footer?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className={className}>
      <button ref={trigger} type="button" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen((o) => !o)} className={buttonClass}>
        {icon}
        {button}
        <ChevronDown aria-hidden className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={menuId} className={`absolute z-50 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-xl border border-border bg-surface py-1 shadow-lg ${menuClass}`}>
          <ul>
            {items.map((it) => {
              const active = isActive(it.href);
              return (
                <li key={it.href}>
                  <Link
                    href={it.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={`flex items-center gap-3 px-4 py-2.5 hover:bg-background ${active ? "font-medium text-accent" : ""}`}
                  >
                    <NavIcon name={it.icon} />
                    {it.label}
                  </Link>
                </li>
              );
            })}
          </ul>
          {footer && <div className="mt-1 border-t border-border px-4 py-2.5">{footer}</div>}
        </div>
      )}
    </div>
  );
}
