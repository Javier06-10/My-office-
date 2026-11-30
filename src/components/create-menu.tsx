"use client";

import { Building2, ChevronDown, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

type Option = { href: string; label: string; hint: string; icon: "team" | "department" };

const ICONS = { team: Users, department: Building2 };

/** Botón "Crear equipo o departamento" con un menú de dos opciones. Se cierra fuera o con Escape. */
export function CreateMenu({ label, options }: { label: string; options: Option[] }) {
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
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground shadow-sm hover:opacity-90"
      >
        <Plus aria-hidden className="h-4 w-4" />
        {label}
        <ChevronDown aria-hidden className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul id={menuId} className="absolute right-0 z-50 mt-2 w-72 overflow-hidden rounded-xl border border-border bg-surface py-1 shadow-lg">
          {options.map((o) => {
            const Icon = ICONS[o.icon];
            return (
            <li key={o.href}>
              <Link href={o.href} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-3 hover:bg-background">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-background text-accent">
                  <Icon aria-hidden className="h-4 w-4" />
                </span>
                <span className="text-sm">
                  <span className="font-medium">{o.label}</span>
                  <span className="block text-xs text-muted">{o.hint}</span>
                </span>
              </Link>
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
