import { z } from "zod";

/** Aspecto de los agentes y de las salas en la oficina visual. Arte propio dibujado en código. */

export const AVATAR_COLORS = [
  "#3b6fd8",
  "#c2410c",
  "#15803d",
  "#7c3aed",
  "#be185d",
  "#0e7490",
  "#a16207",
  "#475569",
] as const;

export const ACCESSORIES = ["none", "glasses", "headphones", "cap", "bow"] as const;
export type Accessory = (typeof ACCESSORIES)[number];

export const ROOM_COLORS = ["#dbe7ff", "#fde4d3", "#d9f2df", "#ece2ff", "#fbe0ec", "#d5f0f5", "#f5ebcc"] as const;

export type Appearance = { color: string; accessory: Accessory };

const HEX = /^#[0-9a-f]{6}$/i;

export const appearanceSchema = z.object({
  color: z.string().regex(HEX),
  accessory: z.enum(ACCESSORIES),
});

/** Número estable a partir de un id (para que cada agente tenga un aspecto por defecto distinto y fijo). */
export function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function defaultAppearance(agentId: string): Appearance {
  const h = hashId(agentId);
  return { color: AVATAR_COLORS[h % AVATAR_COLORS.length], accessory: ACCESSORIES[(h >>> 8) % ACCESSORIES.length] };
}

/** Aspecto guardado si es válido; si no, el de por defecto. */
export function resolveAppearance(agentId: string, stored: unknown): Appearance {
  const parsed = appearanceSchema.safeParse(stored);
  return parsed.success ? parsed.data : defaultAppearance(agentId);
}

export function resolveRoomColor(index: number, stored: string | null | undefined): string {
  return stored && HEX.test(stored) ? stored : ROOM_COLORS[index % ROOM_COLORS.length];
}

export function isHexColor(v: string): boolean {
  return HEX.test(v);
}
