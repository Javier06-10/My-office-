import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { openMcpClient } from "./client";

/** Servidor MCP mínimo (sin estado) dentro del propio test, en un puerto efímero de localhost. */
let http: Server;
let origin = "";
let lastAuth: string | undefined;

beforeAll(async () => {
  http = createServer(async (req, res) => {
    lastAuth = req.headers.authorization;
    const server = new McpServer({ name: "prueba", version: "1.0.0" });
    server.registerTool(
      "sumar",
      {
        description: "Suma dos números",
        inputSchema: { a: z.number(), b: z.number() },
        annotations: { readOnlyHint: true },
      },
      async ({ a, b }) => ({ content: [{ type: "text", text: String(a + b) }] }),
    );
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => void transport.close());
    await server.connect(transport);
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
    await transport.handleRequest(req, res, body);
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((r) => http.close(() => r())));

describe("openMcpClient", () => {
  it("bloquea localhost (SSRF) si el operador no lo marcó como de confianza", async () => {
    await expect(openMcpClient({ url: `${origin}/mcp`, trustedOrigins: [], timeoutMs: 5000 })).rejects.toThrow();
  });

  it("con origen de confianza conecta, lista herramientas, envía cabeceras y ejecuta", async () => {
    const { client, close } = await openMcpClient({
      url: `${origin}/mcp`,
      headers: { Authorization: "Bearer prueba" },
      trustedOrigins: [origin],
    });
    try {
      const tools = await client.tools();
      expect(Object.keys(tools)).toEqual(["sumar"]);
      const meta = (tools.sumar as { metadata?: { annotations?: { readOnlyHint?: boolean } } }).metadata;
      expect(meta?.annotations?.readOnlyHint).toBe(true);
      expect(lastAuth).toBe("Bearer prueba");
      const out = await tools.sumar.execute!({ a: 2, b: 3 }, { toolCallId: "t1", messages: [] } as never);
      expect(JSON.stringify(out)).toContain("5");
    } finally {
      await close();
    }
  });
});
