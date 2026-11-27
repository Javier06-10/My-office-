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

/** Nombre de herramienta único y aceptado por los proveedores (^[a-zA-Z0-9_-]{1,64}$). */
export function namespacedToolName(prefix: string, tool: string): string {
  const safeTool = tool.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${prefix}__${safeTool}`.slice(0, 64);
}

/**
 * ¿Pide aprobación humana esta llamada? Las anotaciones las pone el servidor: son pistas no fiables, así que
 * solo sirven para RELAJAR la regla si el admin eligió `read_only_auto` y la herramienta dice ser de solo lectura.
 */
export function needsApproval(mode: ApprovalMode, annotations: { readOnlyHint?: boolean } | undefined): boolean {
  if (mode === "read_only_auto" && annotations?.readOnlyHint === true) return false;
  return true;
}
