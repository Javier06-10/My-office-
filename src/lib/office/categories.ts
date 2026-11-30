/**
 * Categoría de un equipo (programación, marketing, multimedia…): dice a qué se dedica. Decide qué se ve en
 * las pantallas de sus agentes en la oficina y si el equipo nace con espacio de trabajo de código.
 * Módulo puro: lo usan el servidor y el cliente. Las etiquetas viven en los diccionarios (`teamCategories`).
 */
export const TEAM_CATEGORIES = [
  "programming",
  "marketing",
  "multimedia",
  "design",
  "sales",
  "support",
  "operations",
  "research",
  "other",
] as const;
export type TeamCategory = (typeof TEAM_CATEGORIES)[number];

/** Qué muestra el monitor de un agente: código, gráficas, vídeo, lienzo de diseño o un documento. */
export type ScreenKind = "code" | "chart" | "media" | "art" | "doc";

export const SCREEN_BY_CATEGORY: Record<TeamCategory, ScreenKind> = {
  programming: "code",
  marketing: "chart",
  multimedia: "media",
  design: "art",
  sales: "chart",
  support: "doc",
  operations: "chart",
  research: "doc",
  other: "doc",
};

export function isTeamCategory(v: unknown): v is TeamCategory {
  return typeof v === "string" && (TEAM_CATEGORIES as readonly string[]).includes(v);
}

/** Un equipo de programación trabaja sobre código: nace con espacio de trabajo (sandbox + bash). */
export function categoryHasWorkspace(c: TeamCategory): boolean {
  return c === "programming";
}

const PRIORITY: ScreenKind[] = ["code", "media", "art", "chart", "doc"];

/**
 * Pantalla de un agente según sus equipos (puede estar en varios): gana la más específica.
 * Un equipo con espacio de trabajo de código muestra código aunque su categoría sea otra.
 */
export function agentScreen(teams: { category: string; workspace: boolean }[]): ScreenKind {
  const kinds = teams.map((t) => (t.workspace ? "code" : SCREEN_BY_CATEGORY[isTeamCategory(t.category) ? t.category : "other"]));
  return PRIORITY.find((k) => kinds.includes(k)) ?? "doc";
}
