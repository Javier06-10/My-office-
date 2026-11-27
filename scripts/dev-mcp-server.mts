/**
 * Servidor MCP de PRUEBA para desarrollo (no usar en producción). Sin estado, en 127.0.0.1.
 *
 *   npm run mcp:dev                       # escucha en http://127.0.0.1:4100/mcp
 *   MYOFICINA_MCP_TRUSTED_ORIGINS=http://127.0.0.1:4100   (en .env, para que la app pueda llegar)
 *
 * Herramientas:
 *   - sumar        → solo lectura (readOnlyHint): con la política "read_only_auto" no pide permiso.
 *   - crear_nota   → con efectos (destructiveHint): siempre pide permiso.
 *   - listar_notas → solo lectura.
 */
import { createServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const PORT = Number(process.env.MCP_DEV_PORT ?? 4100);
const notas: string[] = [];

function buildServer() {
  const server = new McpServer({ name: "myoficina-dev", version: "1.0.0" });
  server.registerTool(
    "sumar",
    {
      description: "Suma dos números",
      inputSchema: { a: z.number(), b: z.number() },
      annotations: { readOnlyHint: true },
    },
    async ({ a, b }) => ({ content: [{ type: "text", text: String(a + b) }] }),
  );
  server.registerTool(
    "crear_nota",
    {
      description: "Guarda una nota de texto (tiene efectos)",
      inputSchema: { texto: z.string().min(1).max(500) },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ texto }) => {
      notas.push(texto);
      console.log(`[mcp-dev] nota creada: ${texto}`);
      return { content: [{ type: "text", text: `Nota #${notas.length} guardada: ${texto}` }] };
    },
  );
  server.registerTool(
    "listar_notas",
    { description: "Lista las notas guardadas", inputSchema: {}, annotations: { readOnlyHint: true } },
    async () => ({ content: [{ type: "text", text: notas.length ? notas.join("\n") : "(sin notas)" }] }),
  );
  return server;
}

createServer(async (req, res) => {
  if (!req.url?.startsWith("/mcp")) {
    res.writeHead(404).end();
    return;
  }
  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
  await transport.handleRequest(req, res, body);
}).listen(PORT, "127.0.0.1", () => {
  console.log(`[mcp-dev] servidor MCP de prueba en http://127.0.0.1:${PORT}/mcp`);
});
