import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { mcpServer, team, teamMcpServer } from "@/db/schema";
import { serverEnv } from "@/env";
import { decryptSecret, encryptSecret, parseKey } from "@/lib/crypto";
import { trustedOrigins } from "@/lib/mcp";
import { openMcpClient } from "@/lib/mcp/client";
import { hasOAuthTokens, presetOAuthClient, StoredOAuthProvider } from "@/lib/mcp/oauth";
import { assignServerPrefixes, serverPrefix, type ApprovalMode } from "@/lib/mcp/policy";
import { catalogEntry } from "./catalog";

/**
 * Conectores de la organización: servidores MCP (del catálogo o personalizados) con su estado y los equipos
 * que los reciben. Todo filtra por `organizationId`.
 */
const key = () => parseKey(serverEnv().ENCRYPTION_KEY);

export type ConnectorStatus = "connected" | "needs_auth" | "error";

export type ConnectorRow = {
  id: string;
  name: string;
  url: string;
  catalogId: string | null;
  authType: string;
  status: ConnectorStatus;
  lastError: string | null;
  lastCheckedAt: Date | null;
  approvalMode: string;
  headerNames: string;
  teamIds: string[];
};

export async function listConnectors(organizationId: string): Promise<ConnectorRow[]> {
  const rows = await db.select().from(mcpServer).where(eq(mcpServer.organizationId, organizationId)).orderBy(asc(mcpServer.name));
  if (rows.length === 0) return [];
  const links = await db
    .select({ teamId: teamMcpServer.teamId, mcpServerId: teamMcpServer.mcpServerId })
    .from(teamMcpServer)
    .where(inArray(teamMcpServer.mcpServerId, rows.map((r) => r.id)));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    // La URL puede llevar una clave (Tavily): se muestra sin la query.
    url: r.url.split("?")[0],
    catalogId: r.catalogId,
    authType: r.authType,
    status: (["connected", "needs_auth", "error"].includes(r.status) ? r.status : "error") as ConnectorStatus,
    lastError: r.lastError,
    lastCheckedAt: r.lastCheckedAt,
    approvalMode: r.approvalMode,
    headerNames: r.headerNames,
    teamIds: links.filter((l) => l.mcpServerId === r.id).map((l) => l.teamId),
  }));
}

export async function connectorNameTaken(organizationId: string, name: string): Promise<boolean> {
  const rows = await db.select({ name: mcpServer.name }).from(mcpServer).where(eq(mcpServer.organizationId, organizationId));
  return rows.some((r) => r.name.toLowerCase() === name.toLowerCase());
}

/** Nombre libre: "Notion", "Notion 2"… */
export async function freeConnectorName(organizationId: string, base: string): Promise<string> {
  const rows = await db.select({ name: mcpServer.name }).from(mcpServer).where(eq(mcpServer.organizationId, organizationId));
  const used = new Set(rows.map((r) => r.name.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
}

export async function createConnector(
  organizationId: string,
  userId: string,
  input: {
    name: string;
    url: string;
    headers: Record<string, string>;
    authType: "headers" | "oauth";
    catalogId: string | null;
    approvalMode: ApprovalMode;
    teamIds: string[];
    ownApp?: { clientId: string; clientSecret?: string };
  },
): Promise<string> {
  const id = crypto.randomUUID();
  const names = Object.keys(input.headers);
  await db.insert(mcpServer).values({
    id,
    organizationId,
    createdBy: userId,
    name: input.name,
    url: input.url,
    encryptedHeaders: names.length ? encryptSecret(JSON.stringify(input.headers), key()) : null,
    headerNames: names.join(", "),
    approvalMode: input.approvalMode,
    catalogId: input.catalogId,
    authType: input.authType,
    status: input.authType === "oauth" ? "needs_auth" : "connected",
  });
  if (input.ownApp) await presetOAuthClient(id, input.ownApp);
  await setConnectorTeams(organizationId, id, input.teamIds);
  return id;
}

/** Reemplaza los equipos que reciben el conector; ignora ids ajenos a la organización. */
export async function setConnectorTeams(organizationId: string, serverId: string, teamIds: string[]): Promise<boolean> {
  const [s] = await db
    .select({ id: mcpServer.id })
    .from(mcpServer)
    .where(and(eq(mcpServer.organizationId, organizationId), eq(mcpServer.id, serverId)))
    .limit(1);
  if (!s) return false;
  const valid = teamIds.length
    ? await db.select({ id: team.id }).from(team).where(and(eq(team.organizationId, organizationId), inArray(team.id, teamIds)))
    : [];
  await db.transaction(async (tx) => {
    await tx.delete(teamMcpServer).where(eq(teamMcpServer.mcpServerId, s.id));
    if (valid.length) await tx.insert(teamMcpServer).values(valid.map((t) => ({ teamId: t.id, mcpServerId: s.id })));
  });
  return true;
}

export type TestResult = { ok: true; tools: string[] } | { ok: false; status: ConnectorStatus; error: string };

/**
 * Prueba la conexión: abre el cliente MCP (por `guarded-fetch`) y lista sus herramientas. Guarda el
 * resultado en la fila (estado, error, hora) para que la página lo muestre.
 */
export async function testConnector(organizationId: string, serverId: string): Promise<TestResult | null> {
  const [s] = await db
    .select()
    .from(mcpServer)
    .where(and(eq(mcpServer.organizationId, organizationId), eq(mcpServer.id, serverId)))
    .limit(1);
  if (!s) return null;
  const mark = (status: ConnectorStatus, lastError: string | null) =>
    db.update(mcpServer).set({ status, lastError, lastCheckedAt: new Date() }).where(eq(mcpServer.id, s.id));

  if (s.authType === "oauth" && !(await hasOAuthTokens(s.id))) {
    await mark("needs_auth", null);
    return { ok: false, status: "needs_auth", error: "needs_auth" };
  }
  let conn: Awaited<ReturnType<typeof openMcpClient>> | null = null;
  try {
    const headers = s.encryptedHeaders ? (JSON.parse(decryptSecret(s.encryptedHeaders, key())) as Record<string, string>) : undefined;
    conn = await openMcpClient({
      url: s.url,
      headers,
      authProvider: s.authType === "oauth" ? new StoredOAuthProvider(s.id) : undefined,
      trustedOrigins: trustedOrigins(),
      timeoutMs: 15_000,
    });
    const tools = Object.keys(await conn.client.tools());
    await mark("connected", null);
    await db.update(mcpServer).set({ toolNames: tools.slice(0, 300) }).where(eq(mcpServer.id, s.id));
    return { ok: true, tools };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const unauthorized = /401|unauthori[sz]ed|invalid_token|authoriz/i.test(raw);
    const status: ConnectorStatus = unauthorized && s.authType === "oauth" ? "needs_auth" : "error";
    const message = unauthorized ? "unauthorized" : raw.slice(0, 300);
    await mark(status, message);
    return { ok: false, status, error: message };
  } finally {
    await conn?.close();
  }
}

export async function deleteConnector(organizationId: string, serverId: string) {
  await db.delete(mcpServer).where(and(eq(mcpServer.organizationId, organizationId), eq(mcpServer.id, serverId)));
}

/** Prefijos de herramienta (`stripe`, `stripe_2`…) de los conectores sensibles de la organización. */
export async function sensitiveToolPrefixes(organizationId: string): Promise<string[]> {
  const rows = await db
    .select({ id: mcpServer.id, name: mcpServer.name, catalogId: mcpServer.catalogId })
    .from(mcpServer)
    .where(eq(mcpServer.organizationId, organizationId));
  const assigned = assignServerPrefixes(rows);
  const sensitive = rows.filter((r) => r.catalogId && catalogEntry(r.catalogId)?.sensitive);
  return [...new Set(sensitive.flatMap((r) => [serverPrefix(r.name), assigned.get(r.id) ?? serverPrefix(r.name)]))];
}
