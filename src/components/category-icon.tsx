import { BriefcaseBusiness, Clapperboard, Code2, FlaskConical, Headphones, Megaphone, Palette, Settings2, TrendingUp } from "lucide-react";
import { isTeamCategory, type TeamCategory } from "@/lib/office/categories";

const ICONS: Record<TeamCategory, typeof Code2> = {
  programming: Code2,
  marketing: Megaphone,
  multimedia: Clapperboard,
  design: Palette,
  sales: TrendingUp,
  support: Headphones,
  operations: Settings2,
  research: FlaskConical,
  other: BriefcaseBusiness,
};

/** Tono de cada categoría (fondo suave + color del icono), legible en claro. */
const TONES: Record<TeamCategory, string> = {
  programming: "bg-[#e0e7ff] text-[#3730a3]",
  marketing: "bg-[#fce7f3] text-[#9d174d]",
  multimedia: "bg-[#ede9fe] text-[#5b21b6]",
  design: "bg-[#fef3c7] text-[#92400e]",
  sales: "bg-[#dcfce7] text-[#166534]",
  support: "bg-[#e0f2fe] text-[#075985]",
  operations: "bg-[#f1f5f9] text-[#334155]",
  research: "bg-[#ccfbf1] text-[#115e59]",
  other: "bg-[#f5f5f4] text-[#44403c]",
};

/** Icono de la categoría de un equipo en un cuadrito de color. */
export function CategoryIcon({ category, size = "md" }: { category: string; size?: "sm" | "md" }) {
  const c = isTeamCategory(category) ? category : "other";
  const Icon = ICONS[c];
  const box = size === "sm" ? "h-7 w-7 rounded-md" : "h-10 w-10 rounded-lg";
  const icon = size === "sm" ? "h-3.5 w-3.5" : "h-5 w-5";
  return (
    <span className={`flex shrink-0 items-center justify-center ${box} ${TONES[c]}`} aria-hidden>
      <Icon className={icon} />
    </span>
  );
}
