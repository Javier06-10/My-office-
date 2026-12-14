import "server-only";
import type { McpProviderMetadata } from "@ai-sdk/mcp";
import type { ToolSet } from "ai";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agentMcpServer, mcpServer, teamMcpServer, teamMember } from "@/db/schema";
import { serverEnv } from "@/env";
import { decryptSecret, encryptSecret, parseKey } from "@/lib/crypto";
import { openMcpClient, type OpenedMcp } from "./client";
import { StoredOAuthProvider } from "./oauth";
import {
  assignServerPrefixes,
  isApprovalMode,
  namespacedToolName,
  needsApproval,
  parseTrustedOrigins,
  type ApprovalMode,
  type ToolAnnotations,
} from "./policy";

const CONNECT_TIMEOUT_MS = 10_000;

export function trustedOrigins(): string[] {
  return parseTrustedOrigins(serverEnv().MYOFICINA_MCP_TRUSTED_ORIGINS);
}

function masterKey() {
  return parseKey(serverEnv().ENCRYPTION_KEY);
}

export async function listMcpServers(organizationId: string) {
  return db
    .select({
      id: mcpServer.id,
      name: mcpServer.name,
      url: mcpServer.url,
      headerNames: mcpServer.headerNames,
      approvalMode: mcpServer.approvalMode,
    })
    .from(mcpServer)
    .where(eq(mcpServer.organizationId, organizationId))
    .orderBy(asc(mcpServer.name));
}

export async function createMcpServer(
  organizationId: string,
  userId: string,
  input: { name: string; url: string; headers: Record<string, string>; approvalMode: ApprovalMode },
) {
  const names = Object.keys(input.headers);
  await db.insert(mcpServer).values({
    id: crypto.randomUUID(),
    organizationId,
    createdBy: userId,
    name: input.name,
    url: input.url,
    encryptedHeaders: names.length ? encryptSecret(JSON.stringify(input.headers), masterKey()) : null,
    headerNames: names.join(", "),
    approvalMode: input.approvalMode,
  });
}

export async function deleteMcpServer(organizationId: string, serverId: string) {
  await db.delete(mcpServer).where(and(eq(mcpServer.organizationId, organizationId), eq(mcpServer.id, serverId)));
}

export async function agentMcpServerIds(organizationId: string, agentId: string) {
  const rows = await db
    .select({ id: mcpServer.id })
    .from(agentMcpServer)
    .innerJoin(mcpServer, eq(mcpServer.id, agentMcpServer.mcpServerId))
    .where(and(eq(agentMcpServer.agentId, agentId), eq(mcpServer.organizationId, organizationId)));
  return rows.map((r) => r.id);
}

/** Reemplaza los servidores MCP del agente; ignora ids que no sean de la organización. */
export async function setAgentMcpServers(organizationId: string, agentId: string, serverIds: string[]) {
  const valid = serverIds.length
    ? await db
        .select({ id: mcpServer.id })
        .from(mcpServer)
        .where(and(eq(mcpServer.organizationId, organizationId), inArray(mcpServer.id, serverIds)))
    : [];
  await db.transaction(async (tx) => {
    await tx.delete(agentMcpServer).where(eq(agentMcpServer.agentId, agentId));
    if (valid.length) await tx.insert(agentMcpServer).values(valid.map((s) => ({ agentId, mcpServerId: s.id })));
  });
}

export type AgentToolGroup = { serverId: string; serverName: string; viaTeam: boolean; tools: { name: string; raw: string }[] };

/**
 * Herramientas que puede usar un agente, agrupadas por conector (las suyas y las de sus equipos), con el
 * mismo nombre que verá el modelo (`<prefijo>__<tool>`). Sale de la lista guardada en la última prueba de
 * cada conector: sin red.
 */
export async function agentToolCatalog(organizationId: string, agentId: string, opts: { allConnectors?: boolean } = {}): Promise<AgentToolGroup[]> {
  const own = await db
    .select({ s: mcpServer })
    .from(agentMcpServer)
    .innerJoin(mcpServer, eq(mcpServer.id, agentMcpServer.mcpServerId))
    .where(and(eq(agentMcpServer.agentId, agentId), eq(mcpServer.organizationId, organizationId)));
  const viaTeams = await db
    .select({ s: mcpServer })
    .from(teamMember)
    .innerJoin(teamMcpServer, eq(teamMcpServer.teamId, teamMember.teamId))
    .innerJoin(mcpServer, eq(mcpServer.id, teamMcpServer.mcpServerId))
    .where(and(eq(teamMember.agentId, agentId), eq(mcpServer.organizationId, organizationId)));
  const everything = opts.allConnectors
    ? (await db.select().from(mcpServer).where(eq(mcpServer.organizationId, organizationId))).map((s) => ({ s }))
    : [];
  const ownIds = new Set([...own, ...everything].map((r) => r.s.id));
  const byId = new Map([...own, ...viaTeams, ...everything].map((r) => [r.s.id, r.s]));
  const servers = [...byId.values()];
  const prefixes = assignServerPrefixes(servers);
  return servers.map((s) => {
    const prefix = prefixes.get(s.id)!;
    const names = Array.isArray(s.toolNames) ? (s.toolNames as string[]) : [];
    return { serverId: s.id, serverName: s.name, viaTeam: !ownIds.has(s.id), tools: names.map((raw) => ({ raw, name: namespacedToolName(prefix, raw) })) };
  });
}

export type AgentMcpTools = {
  tools: ToolSet;
  /** Nombre de herramienta → ¿pide aprobación? (calculado con la política del servidor). */
  requiresApproval: (toolName: string) => boolean;
  /** Anotaciones declaradas por el servidor MCP para esa herramienta (readOnlyHint, destructiveHint). */
  annotationsOf: (toolName: string) => ToolAnnotations | undefined;
  /** Servidores que no respondieron (se informa al modelo y en el log). */
  failed: string[];
  close: () => Promise<void>;
};

/**
 * Conecta con los servidores MCP del agente y devuelve sus herramientas con nombre `<servidor>__<tool>`.
 * Cada petición de red pasa por `guarded-fetch`: bloquea IPs privadas/loopback/metadata (SSRF), DNS
 * rebinding y redirecciones. Un servidor que falla no tumba el chat: se omite.
 */
export async function connectAgentMcp(
  organizationId: string,
  agentId: string,
  opts: { allConnectors?: boolean } = {},
): Promise<AgentMcpTools> {
  // Presidencia: todos los conectores de la organización, estén asignados o no.
  const everything = opts.allConnectors
    ? (await db.select().from(mcpServer).where(eq(mcpServer.organizationId, organizationId))).map((s) => ({ mcp_server: s }))
    : [];
  // Conectores del propio agente + los de los equipos a los que pertenece (sin repetir).
  const own = await db
    .select()
    .from(agentMcpServer)
    .innerJoin(mcpServer, eq(mcpServer.id, agentMcpServer.mcpServerId))
    .where(and(eq(agentMcpServer.agentId, agentId), eq(mcpServer.organizationId, organizationId)));
  const viaTeams = await db
    .select({ mcp_server: mcpServer })
    .from(teamMember)
    .innerJoin(teamMcpServer, eq(teamMcpServer.teamId, teamMember.teamId))
    .innerJoin(mcpServer, eq(mcpServer.id, teamMcpServer.mcpServerId))
    .where(and(eq(teamMember.agentId, agentId), eq(mcpServer.organizationId, organizationId)));
  const byId = new Map([...own, ...viaTeams, ...everything].map((r) => [r.mcp_server.id, r]));
  // Los que esperan a que alguien inicie sesión no se intentan (fallarían igualmente).
  const servers = [...byId.values()].filter((r) => r.mcp_server.status !== "needs_auth");

  const empty: AgentMcpTools = { tools: {}, requiresApproval: () => true, annotationsOf: () => undefined, failed: [], close: async () => {} };
  if (servers.length === 0) return empty;

  const origins = trustedOrigins();
  const opened: OpenedMcp[] = [];
  const tools: ToolSet = {};
  const modeByTool = new Map<string, ApprovalMode>();
  const failed: string[] = [];
  // Prefijos asignados antes del Promise.all para que sean deterministas (coinciden con agentToolCatalog).
  const prefixes = assignServerPrefixes(servers.map((r) => r.mcp_server));

  await Promise.all(
    servers.map(async ({ mcp_server: s }) => {
      try {
        const headers = s.encryptedHeaders
          ? (JSON.parse(decryptSecret(s.encryptedHeaders, masterKey())) as Record<string, string>)
          : undefined;
        const conn = await openMcpClient({
          url: s.url,
          headers,
          authProvider: s.authType === "oauth" ? new StoredOAuthProvider(s.id) : undefined,
          trustedOrigins: origins,
          timeoutMs: CONNECT_TIMEOUT_MS,
        });
        opened.push(conn);
        const serverTools = await conn.client.tools();
        const prefix = prefixes.get(s.id)!;
        const mode: ApprovalMode = isApprovalMode(s.approvalMode) ? s.approvalMode : "always";
        for (const [name, t] of Object.entries(serverTools)) {
          const fullName = namespacedToolName(prefix, name);
          tools[fullName] = t;
          modeByTool.set(fullName, mode);
        }
      } catch (err) {
        console.error("[mcp] no se pudo conectar", { server: s.name, err });
        failed.push(s.name);
      }
    }),
  );

  const annotationsOf = (toolName: string) => (tools[toolName] as { metadata?: McpProviderMetadata } | undefined)?.metadata?.annotations;

  return {
    tools,
    failed,
    annotationsOf,
    requiresApproval: (toolName) => {
      const mode = modeByTool.get(toolName);
      if (!mode) return true;
      return needsApproval(mode, annotationsOf(toolName), toolName);
    },
    close: async () => {
      await Promise.allSettled(opened.map((c) => c.close()));
    },
  };
}
