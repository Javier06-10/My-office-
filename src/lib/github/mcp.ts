import "server-only";
import type { McpProviderMetadata } from "@ai-sdk/mcp";
import type { ToolSet } from "ai";
import { openMcpClient, type OpenedMcp } from "@/lib/mcp/client";
import { classifyTool, namespacedToolName } from "@/lib/mcp/policy";
import { teamGitHubToken, userGitHubToken } from "./index";

/**
 * Servidor MCP oficial de GitHub (remoto) para los equipos de Programación: el equipo puede leer el repo en
 * GitHub (código, ramas, commits, issues, PRs) con herramientas `github__*`.
 * - SOLO LECTURA por partida doble: cabecera `X-MCP-Readonly` y token de instalación limitado al repo del
 *   equipo con permisos de lectura. Escribir se hace solo por el flujo de PR de MyOficina (con aprobación).
 * - La documentación de GitHub no confirma si el servidor remoto acepta tokens de instalación; si los rechaza,
 *   se usa el token de GitHub del usuario que encargó la tarea (también en modo solo lectura).
 */
export const GITHUB_MCP_URL = "https://api.githubcopilot.com/mcp/";
const TOOLSETS = "repos,pull_requests,issues";

export type GitHubMcp = {
  tools: ToolSet;
  requiresApproval: (toolName: string) => boolean;
  close: () => Promise<void>;
  via: "installation" | "user";
};

async function open(token: string): Promise<OpenedMcp> {
  return openMcpClient({
    url: GITHUB_MCP_URL,
    headers: { Authorization: `Bearer ${token}`, "X-MCP-Readonly": "true", "X-MCP-Toolsets": TOOLSETS },
    trustedOrigins: [],
    timeoutMs: 15_000,
  });
}

export async function connectGitHubMcp(o: {
  organizationId: string;
  installationId: string | null;
  repo: string;
  fallbackUserId: string | null;
}): Promise<GitHubMcp | null> {
  if (process.env.MYOFICINA_GITHUB_MCP === "off") return null;
  const attempts: { via: GitHubMcp["via"]; token: () => Promise<string | null> }[] = [
    { via: "installation", token: () => teamGitHubToken(o.organizationId, o.installationId, { repo: o.repo, readOnly: true }) },
    { via: "user", token: () => (o.fallbackUserId ? userGitHubToken(o.fallbackUserId) : Promise.resolve(null)) },
  ];

  for (const a of attempts) {
    let token: string | null = null;
    try {
      token = await a.token();
    } catch {
      token = null;
    }
    if (!token) continue;
    try {
      const conn = await open(token);
      const raw = await conn.client.tools();
      const tools: ToolSet = {};
      const readOnly = new Set<string>();
      for (const [name, tool] of Object.entries(raw)) {
        const full = namespacedToolName("github", name);
        tools[full] = tool;
        const meta = (tool as { metadata?: McpProviderMetadata }).metadata;
        if (classifyTool(name, meta?.annotations) === "read") readOnly.add(full);
      }
      return {
        tools,
        via: a.via,
        // Cualquier herramienta que no se declare de solo lectura pide permiso (no debería haber ninguna).
        requiresApproval: (name) => !readOnly.has(name),
        close: conn.close,
      };
    } catch (err) {
      console.error("[github-mcp] no se pudo conectar", { via: a.via, err: err instanceof Error ? err.message : err });
    }
  }
  return null;
}

export function githubMcpInstructions(repo: string): string {
  return [
    `Tienes herramientas \`github__*\` (solo lectura) conectadas al repositorio ${repo} en GitHub: código, ramas,`,
    "commits, issues y pull requests. Úsalas para entender el contexto (por ejemplo, issues relacionados o el",
    "historial). Para cambiar archivos usa el espacio de trabajo: los cambios se proponen como pull request.",
  ].join("\n");
}
