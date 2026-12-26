/**
 * Copia a `public/logos/` los logotipos de los conectores y proveedores que usa la app: `npm run logos`.
 * Las colecciones son dependencias de desarrollo: ni van al navegador ni se consultan en marcha.
 *
 * Fuentes (dibujos con licencia libre): logos y simple-icons (CC0), devicon y LobeHub Icons (MIT). Los logotipos
 * son marcas de sus dueños: se muestran solo para identificar el servicio, sin alterarlos.
 *
 * Para añadir uno: súmalo a SOURCES, ejecuta el script y sube el SVG y `src/lib/brand-logos.ts`.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

type Source = { set: "logos" | "simple-icons" | "devicon"; icon: string; color?: string } | { set: "lobe"; icon: string };

const SOURCES: Record<string, Source> = {
  // Conectores (mismo id que en src/lib/connectors/catalog.ts)
  github: { set: "logos", icon: "github-icon" },
  linear: { set: "logos", icon: "linear-icon" },
  sentry: { set: "logos", icon: "sentry-icon" },
  supabase: { set: "logos", icon: "supabase-icon" },
  vercel: { set: "logos", icon: "vercel-icon" },
  notion: { set: "logos", icon: "notion-icon" },
  atlassian: { set: "logos", icon: "atlassian" },
  "google-drive": { set: "logos", icon: "google-drive" },
  slack: { set: "logos", icon: "slack-icon" },
  asana: { set: "logos", icon: "asana-icon" },
  // En `logos` estos dos son el nombre escrito: se usa el símbolo, con su color de marca.
  stripe: { set: "simple-icons", icon: "stripe", color: "#635bff" },
  hubspot: { set: "simple-icons", icon: "hubspot", color: "#ff7a59" },
  canva: { set: "devicon", icon: "canva" },
  figma: { set: "logos", icon: "figma" },
  exa: { set: "logos", icon: "exa-icon" },
  tavily: { set: "lobe", icon: "tavily-color" },
  firecrawl: { set: "lobe", icon: "firecrawl-color" },
  jina: { set: "lobe", icon: "jina" },
  // Proveedores de modelos (mismo id que en src/lib/providers/catalog.ts)
  anthropic: { set: "logos", icon: "anthropic-icon" },
  openai: { set: "logos", icon: "openai-icon" },
  google: { set: "logos", icon: "google-gemini-icon" },
  openrouter: { set: "logos", icon: "openrouter-icon" },
};

const require = createRequire(import.meta.url);
const root = path.join(import.meta.dirname, "..");
const out = path.join(root, "public", "logos");

type IconSet = { width?: number; height?: number; icons: Record<string, { body: string; width?: number; height?: number; left?: number; top?: number }> };
const sets = new Map<string, IconSet>();

function svgOf(id: string, s: Source): string {
  if (s.set === "lobe") {
    const raw = readFileSync(path.join(path.dirname(require.resolve("@lobehub/icons-static-svg/package.json")), "icons", `${s.icon}.svg`), "utf8");
    // Sin el tamaño de texto (`1em`): como <img> tomaría 16 px.
    return raw.replace(/ (height|width)="1em"/g, "").replace(/ style="[^"]*"/, "");
  }
  let set = sets.get(s.set);
  if (!set) {
    set = require(`@iconify-json/${s.set}/icons.json`) as IconSet;
    sets.set(s.set, set);
  }
  const icon = set.icons[s.icon];
  if (!icon) throw new Error(`${id}: no existe «${s.icon}» en ${s.set}`);
  const w = icon.width ?? set.width ?? 16;
  const h = icon.height ?? set.height ?? 16;
  const body = s.color ? icon.body.replaceAll("currentColor", s.color) : icon.body;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${icon.left ?? 0} ${icon.top ?? 0} ${w} ${h}">${body}</svg>`;
}

mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (f.endsWith(".svg") && !(f.slice(0, -4) in SOURCES)) rmSync(path.join(out, f));
for (const [id, source] of Object.entries(SOURCES)) {
  const svg = svgOf(id, source);
  if (/<script|<foreignObject|\son\w+=|(href|src)="(?!#)/i.test(svg)) throw new Error(`${id}: el SVG trae contenido activo o enlaces externos`);
  writeFileSync(path.join(out, `${id}.svg`), svg.trim() + "\n");
}
writeFileSync(
  path.join(root, "src", "lib", "brand-logos.ts"),
  `/** Generado por \`npm run logos\` (scripts/logos.mts): no editar a mano. Ids con archivo en \`public/logos/\`. */\nexport const BRAND_LOGOS: ReadonlySet<string> = new Set(${JSON.stringify(Object.keys(SOURCES).sort(), null, 2)});\n`,
);
console.log(`${Object.keys(SOURCES).length} logos en public/logos`);
