/**
 * Lectura de skills en el formato abierto `SKILL.md`:
 *
 *   ---
 *   name: revisor-de-codigo
 *   description: Revisa diffs buscando errores. Úsala cuando…
 *   ---
 *   # Instrucciones en Markdown…
 *
 * Solo se leen `name` y `description` del frontmatter (otros campos se ignoran). Función pura.
 */
export type ParsedSkill = { name: string; description: string; body: string };

export type SkillParseError = "no_frontmatter" | "invalid_name" | "invalid_description" | "empty_body" | "too_large";

export const SKILL_LIMITS = { name: 64, description: 1024, body: 100_000 } as const;

const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isValidSkillName(name: string): boolean {
  return name.length > 0 && name.length <= SKILL_LIMITS.name && NAME_RE.test(name);
}

function unquote(v: string): string {
  const t = v.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1);
  return t;
}

/** Frontmatter mínimo: `clave: valor` y bloques plegados `clave: >` / `clave: |` con líneas sangradas. */
function parseFrontmatter(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = block.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const [, key, raw] = m;
    if (raw === ">" || raw === "|" || raw === ">-" || raw === "|-") {
      const parts: string[] = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim());
      out[key] = raw.startsWith(">") ? parts.join(" ") : parts.join("\n");
    } else {
      out[key] = unquote(raw);
    }
  }
  return out;
}

export function parseSkillMarkdown(source: string): { ok: true; skill: ParsedSkill } | { ok: false; error: SkillParseError } {
  if (source.length > SKILL_LIMITS.body + 4_000) return { ok: false, error: "too_large" };
  // Los formularios envían CRLF: se normaliza para guardar siempre LF.
  const text = source.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { ok: false, error: "no_frontmatter" };

  const fm = parseFrontmatter(m[1]);
  const name = (fm.name ?? "").trim();
  const description = (fm.description ?? "").trim();
  const body = m[2].trim();

  if (!isValidSkillName(name)) return { ok: false, error: "invalid_name" };
  if (!description || description.length > SKILL_LIMITS.description) return { ok: false, error: "invalid_description" };
  if (!body) return { ok: false, error: "empty_body" };
  if (body.length > SKILL_LIMITS.body) return { ok: false, error: "too_large" };
  return { ok: true, skill: { name, description, body } };
}

/** Texto que se añade a las instrucciones del agente: el índice de skills disponibles. */
export function skillsIndexPrompt(skills: { name: string; description: string }[]): string {
  if (skills.length === 0) return "";
  const list = skills.map((s) => `- ${s.name}: ${s.description}`).join("\n");
  return [
    "## Skills disponibles",
    "Tienes estas skills. Cuando una sea útil para la tarea, llama a la herramienta `load_skill` con su",
    "nombre para leer sus instrucciones completas antes de actuar. No inventes su contenido.",
    list,
  ].join("\n");
}

/** Vuelve a escribir una skill guardada como SKILL.md (para editarla). */
export function skillMarkdown(s: ParsedSkill): string {
  return `---\nname: ${s.name}\ndescription: |\n${s.description.split("\n").map((l) => `  ${l}`).join("\n")}\n---\n${s.body}\n`;
}
