/** Reglas puras de MCP (sin red ni BD), para poder probarlas. */

export const APPROVAL_MODES = ["always", "read_only_auto"] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];

export function isApprovalMode(v: string): v is ApprovalMode {
  return (APPROVAL_MODES as readonly string[]).includes(v);
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; error: "invalid" | "https_required" | "credentials" };

/**
 * URL de un servidor MCP que pone un usuario. Exige https salvo para orígenes que el operador marca como
 * de confianza (variable de entorno, nunca datos de usuario). Que pase esta comprobación no basta: la
 * protección real contra SSRF la da `guarded-fetch` al conectar (resuelve DNS y bloquea IPs privadas).
 */
export function checkMcpUrl(raw: string, trustedOrigins: readonly string[]): UrlCheck {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, error: "invalid" };
  }
  if (raw.length > 2000 || (url.protocol !== "https:" && url.protocol !== "http:")) return { ok: false, error: "invalid" };
  if (url.username || url.password) return { ok: false, error: "credentials" };
  if (url.protocol === "http:" && !trustedOrigins.includes(url.origin)) return { ok: false, error: "https_required" };
  return { ok: true, url };
}

export function parseTrustedOrigins(env: string | undefined): string[] {
  if (!env) return [];
  return env
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((s) => {
      try {
        return [new URL(s).origin];
      } catch {
        return [];
      }
    });
}

/** Prefijo corto y válido para los nombres de herramienta de un servidor: "GitHub Prod" → "github_prod". */
export function serverPrefix(name: string): string {
  const p = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20);
  return p || "mcp";
}

/**
 * Asigna prefijos únicos y deterministas a una lista de servidores (independiente de la latencia de red).
 * Si dos servidores normalizan igual, usa sufijos numéricos (`base`, `base_2`, `base_3`…) siempre ≤ 20 caracteres.
 */
export function assignServerPrefixes<T extends { id: string; name: string }>(servers: readonly T[]): Map<string, string> {
  const sorted = [...servers].sort((a, b) => a.id.localeCompare(b.id));
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const s of sorted) {
    const base = serverPrefix(s.name);
    let candidate = base;
    for (let n = 2; used.has(candidate); n++) {
      const suffix = `_${n}`;
      candidate = `${base.slice(0, Math.max(1, 20 - suffix.length))}${suffix}`;
    }
    used.add(candidate);
    out.set(s.id, candidate);
  }
  return out;
}

/** Nombre de herramienta único y aceptado por los proveedores (^[a-zA-Z0-9_-]{1,64}$). */
export function namespacedToolName(prefix: string, tool: string): string {
  const safeTool = tool.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${prefix}__${safeTool}`.slice(0, 64);
}

export type ToolAnnotations = { readOnlyHint?: boolean; destructiveHint?: boolean };
/** `read`: solo consulta. `write`: crea o cambia algo. `destructive`: borra o sobrescribe. */
export type ToolKind = "read" | "write" | "destructive";

const READ_WORDS = new Set(
  "get list search read fetch find query describe view show lookup retrieve count check browse crawl scrape extract map explain summarize summarise download inspect preview resolve analyze analyse compare diff status whoami me web research load info details history logs".split(" "),
);
const WRITE_WORDS = new Set(
  "create update edit write add set post send upload push merge comment close open apply execute run deploy move rename archive assign insert modify patch publish fork cancel approve submit invite label lock unlock transfer commit trigger dispatch enable disable start stop save import sync replace mark star subscribe reply react pin schedule book pay charge refund share restore rerun".split(" "),
);
const DESTRUCTIVE_WORDS = new Set("delete remove destroy drop purge truncate revoke force reset wipe erase overwrite uninstall disconnect".split(" "));

/**
 * Clasifica una herramienta. Las anotaciones del servidor mandan si existen; si no, se deduce de las palabras
 * del nombre (`list_issues` lee, `tavily_search` lee, `create_issue` escribe, `delete_repo` borra). Lo que no
 * se reconoce cuenta como escritura: ante la duda, se pide permiso.
 */
export function classifyTool(toolName: string, annotations?: ToolAnnotations): ToolKind {
  if (annotations?.destructiveHint === true && annotations.readOnlyHint !== true) return "destructive";
  if (annotations?.readOnlyHint === true) return "read";
  // Quita el prefijo del conector (`github__list_issues` → `list_issues`) y separa camelCase y guiones.
  const words = (toolName.split("__").pop() ?? toolName)
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.some((w) => DESTRUCTIVE_WORDS.has(w))) return "destructive";
  if (annotations?.readOnlyHint === false || words.some((w) => WRITE_WORDS.has(w))) return "write";
  return words.some((w) => READ_WORDS.has(w)) ? "read" : "write";
}

/**
 * ¿Pide aprobación humana esta llamada? Con `read_only_auto` (modo autónomo, el de serie) el agente lee y
 * consulta solo y pide permiso para escribir o borrar. Con `always`, todo pide permiso.
 */
export function needsApproval(mode: ApprovalMode, annotations: ToolAnnotations | undefined, toolName = ""): boolean {
  if (mode === "always") return true;
  return classifyTool(toolName, annotations) !== "read";
}

/**
 * Herramientas que SIEMPRE piden permiso, aunque el usuario haya marcado «Permitir siempre»: las que borran y
 * las que escriben en un conector sensible (dinero: Stripe…). Motivo: un texto malicioso en un issue o una web
 * podría inducir al agente a actuar (inyección de instrucciones); para lo irreversible, un humano confirma
 * cada vez. `sensitivePrefixes`: prefijos de herramienta (`stripe`) de los conectores sensibles.
 */
export function isAlwaysAskTool(
  toolName: string,
  sensitivePrefixes: readonly string[],
  annotations?: ToolAnnotations,
): boolean {
  const kind = classifyTool(toolName, annotations);
  if (kind === "destructive") return true;
  if (kind === "read") return false;
  return sensitivePrefixes.some(
    (p) => toolName.startsWith(`${p}__`) || (toolName.startsWith(`${p}_`) && /^\d+__/.test(toolName.slice(p.length + 1))),
  );
}
