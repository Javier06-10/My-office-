import { createMCPClient, type MCPClient, type OAuthClientProvider } from "@ai-sdk/mcp";
import { createGuardedFetch } from "guarded-fetch";

export type OpenedMcp = { client: MCPClient; close: () => Promise<void> };

/**
 * Abre un cliente MCP por HTTP con `guarded-fetch` (anti-SSRF: bloquea IPs privadas, loopback, metadata
 * de la nube, DNS rebinding) y sin seguir redirecciones. Solo `trustedOrigins` (del operador) se saltan
 * la comprobación de IP.
 */
export async function openMcpClient(opts: {
  url: string;
  headers?: Record<string, string>;
  /** Para conectores con inicio de sesión OAuth (tokens guardados que se renuevan solos). */
  authProvider?: OAuthClientProvider;
  trustedOrigins: readonly string[];
  timeoutMs?: number;
}): Promise<OpenedMcp> {
  const fetch = createGuardedFetch({ trustedOrigins: [...opts.trustedOrigins] });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const client = await Promise.race([
      createMCPClient({
        transport: { type: "http", url: opts.url, headers: opts.headers, authProvider: opts.authProvider, fetch, redirect: "error" },
        clientName: "myoficina",
      }),
      new Promise<never>((_, rej) => {
        timer = setTimeout(() => rej(new Error("timeout")), opts.timeoutMs ?? 10_000);
      }),
    ]);
    return {
      client,
      close: async () => {
        await client.close().catch(() => {});
        await fetch.close();
      },
    };
  } catch (err) {
    await fetch.close();
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
