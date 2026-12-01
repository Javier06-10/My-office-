/**
 * Archivos y vista previa del trabajo de una tarea. Funciones puras (probadas en preview.test.ts).
 *
 * - Equipos con espacio de trabajo: los archivos salen de `task_change` (contenido completo).
 * - Equipos sin él: los agentes escriben el código en su respuesta; se extrae de los bloques ```.
 *
 * La vista previa se monta como UN documento autocontenido (CSS y JS locales incrustados) para pintarlo en un
 * <iframe srcdoc sandbox="allow-scripts"> sin `allow-same-origin`: el código generado corre en un origen opaco,
 * sin acceso a las cookies ni a la API de la app.
 */

export type TaskFile = { path: string; content: string };

const LANG_EXT: Record<string, string> = {
  html: "html",
  htm: "html",
  css: "css",
  js: "js",
  javascript: "js",
  jsx: "jsx",
  ts: "ts",
  typescript: "ts",
  tsx: "tsx",
  json: "json",
  py: "py",
  python: "py",
  md: "md",
  markdown: "md",
  sh: "sh",
  bash: "sh",
  sql: "sql",
  svg: "svg",
  yaml: "yaml",
  yml: "yaml",
};
const DEFAULT_NAME: Record<string, string> = { html: "index.html", css: "styles.css", js: "script.js" };
const FILE_RE = /([\w./-]+\.(?:html?|css|m?js|jsx|tsx?|json|py|md|sh|sql|svg|ya?ml))\b/i;

/** Nombre de archivo seguro: relativo, sin "..", sin barras invertidas. */
function safeName(p: string): string | null {
  const clean = p.trim().replace(/^\.?\//, "");
  if (!clean || clean.includes("\\") || clean.split("/").some((s) => s === ".." || s === "")) return null;
  return clean;
}

/**
 * Extrae archivos de los bloques de código de las respuestas (en orden: la versión posterior de un archivo
 * sustituye a la anterior). El nombre sale de la línea de apertura (```html index.html), de la línea anterior
 * al bloque (`index.html`, **index.html**, "Archivo: index.html") o, si no, del lenguaje (index.html, styles.css…).
 */
export function extractCodeFiles(texts: string[]): TaskFile[] {
  const files = new Map<string, string>();
  const unnamed: Record<string, number> = {};
  for (const text of texts) {
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const open = lines[i].match(/^\s*```+\s*([\w+#-]*)\s*(.*)$/);
      if (!open) continue;
      const lang = open[1].toLowerCase();
      const info = open[2];
      const body: string[] = [];
      let j = i + 1;
      while (j < lines.length && !/^\s*```+\s*$/.test(lines[j])) body.push(lines[j++]);
      i = j;
      const content = body.join("\n");
      if (!content.trim()) continue;
      const ext = LANG_EXT[lang] ?? (FILE_RE.test(info) ? undefined : null);
      if (ext === null) continue; // bloque sin lenguaje reconocible ni nombre: no es un archivo (p. ej. salida de terminal)
      const prev = lines.slice(Math.max(0, i - body.length - 3), i - body.length - 1).join(" ");
      const named = info.match(FILE_RE)?.[1] ?? prev.match(FILE_RE)?.[1];
      let name = named ? safeName(named) : null;
      if (!name) {
        const e = ext ?? "txt";
        const base = DEFAULT_NAME[e];
        // Un documento HTML completo sin nombre es la (nueva) versión de la página: p. ej. el revisor que
        // devuelve el archivo corregido entero. Sustituye a index.html en vez de quedar como fragmento.
        const wholePage = e === "html" && /^\s*<(!doctype\s+html|html)[\s>]/i.test(content);
        if (base && (!files.has(base) || wholePage)) name = base;
        else {
          unnamed[e] = (unnamed[e] ?? 0) + 1;
          name = `fragmento-${unnamed[e]}.${e}`;
        }
      }
      files.set(name, content);
    }
  }
  return [...files].map(([path, content]) => ({ path, content })).sort((a, b) => a.path.localeCompare(b.path));
}

/** Páginas que se pueden previsualizar: .html, con index.html primero. */
export function previewEntries(files: TaskFile[]): string[] {
  const html = files.filter((f) => /\.html?$/i.test(f.path)).map((f) => f.path);
  return html.sort((a, b) => Number(/(^|\/)index\.html?$/i.test(b)) - Number(/(^|\/)index\.html?$/i.test(a)) || a.localeCompare(b));
}

function resolveRelative(from: string, ref: string): string | null {
  if (/^(?:[a-z]+:)?\/\//i.test(ref) || ref.startsWith("data:") || ref.startsWith("#")) return null; // externo
  const clean = ref.split(/[?#]/)[0];
  const parts = clean.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const seg of clean.replace(/^\//, "").split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

/** Evita que un "</script>" o "</style>" dentro del contenido cierre la etiqueta antes de tiempo. */
const escapeClose = (s: string, tag: "script" | "style") => s.replace(new RegExp(`</${tag}`, "gi"), `<\\/${tag}`);

/**
 * Documento autocontenido para la vista previa: incrusta las hojas de estilo y scripts LOCALES que la página
 * referencia (los externos, como un CDN, se dejan tal cual). Devuelve null si la página no existe.
 */
export function buildPreviewDocument(files: TaskFile[], entry: string): string | null {
  const byPath = new Map(files.map((f) => [f.path, f.content]));
  const html = byPath.get(entry);
  if (html === undefined) return null;
  let doc = html.replace(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi, (tag, href: string) => {
    if (!/rel=["']?stylesheet/i.test(tag)) return tag;
    const path = resolveRelative(entry, href);
    const css = path ? byPath.get(path) : undefined;
    return css === undefined ? tag : `<style data-from="${path}">\n${escapeClose(css, "style")}\n</style>`;
  });
  doc = doc.replace(/<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (tag, pre: string, src: string, post: string) => {
    const path = resolveRelative(entry, src);
    const js = path ? byPath.get(path) : undefined;
    if (js === undefined) return tag;
    const attrs = `${pre} ${post}`.replace(/\s+/g, " ").trim();
    return `<script${attrs ? ` ${attrs}` : ""} data-from="${path}">\n${escapeClose(js, "script")}\n</script>`;
  });
  return doc;
}
