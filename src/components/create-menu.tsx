"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

type Option = { href: string; label: string; hint: string; icon: string };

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
        <span aria-hidden>＋</span>
        {label}
        <span aria-hidden className={`text-[10px] transition-transform ${open ? "rotate-180" : ""}`}>
          ▼
        </span>
      </button>
      {open && (
        <ul id={menuId} className="absolute right-0 z-50 mt-2 w-72 overflow-hidden rounded-xl border border-border bg-surface py-1 shadow-lg">
          {options.map((o) => (
            <li key={o.href}>
              <Link href={o.href} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-3 hover:bg-background">
                <span aria-hidden className="text-lg">
                  {o.icon}
                </span>
                <span className="text-sm">
                  <span className="font-medium">{o.label}</span>
                  <span className="block text-xs text-muted">{o.hint}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
