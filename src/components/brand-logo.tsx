import { Server } from "lucide-react";
import { BRAND_LOGOS } from "@/lib/brand-logos";
import { monogram } from "@/lib/connectors/catalog";

/**
 * Logotipo de un conector o proveedor, siempre sobre blanco: los hay negros (GitHub, Notion) y así se ven
 * también en modo oscuro. Sin logotipo conocido (conectores propios), las iniciales sobre su color.
 * Es decorativo: el nombre va siempre al lado.
 */
export function BrandLogo({ id, name, color, size = "md" }: { id?: string | null; name: string; color?: string; size?: "sm" | "md" }) {
  const box = `flex shrink-0 items-center justify-center rounded-lg ${size === "sm" ? "h-8 w-8 text-xs" : "h-10 w-10 text-sm"}`;
  if (id && BRAND_LOGOS.has(id)) {
    return (
      <span aria-hidden className={`${box} border border-black/10 bg-white`}>
        {/* eslint-disable-next-line @next/next/no-img-element -- SVG propio y diminuto: next/image no aporta nada */}
        <img src={`/logos/${id}.svg`} alt="" loading="lazy" className="h-[62%] w-[62%] object-contain" />
      </span>
    );
  }
  if (id === "openai-compatible") {
    return (
      <span aria-hidden className={`${box} border border-black/10 bg-white text-[#475569]`}>
        <Server className="h-[55%] w-[55%]" />
      </span>
    );
  }
  return (
    <span aria-hidden style={{ backgroundColor: color ?? "#475569" }} className={`${box} font-semibold tracking-tight text-white`}>
      {monogram(name)}
    </span>
  );
}
