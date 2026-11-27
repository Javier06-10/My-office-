import { lang } from "next/root-params";
import { notFound } from "next/navigation";
import { isLocale, type Locale } from "./config";
import type { Dictionary } from "./dictionaries/es";

const loaders: Record<Locale, () => Promise<Dictionary>> = {
  es: () => import("./dictionaries/es").then((m) => m.default),
  en: () => import("./dictionaries/en").then((m) => m.default),
};

/** Idioma de la ruta actual (segmento raíz `[lang]`). Solo en Server Components. */
export async function getLocale(): Promise<Locale> {
  const value = await lang();
  if (!isLocale(value)) notFound();
  return value;
}

/** Diccionario del idioma de la ruta actual. Solo en Server Components. */
export async function getDictionary(): Promise<Dictionary> {
  return loaders[await getLocale()]();
}

export type { Dictionary };
