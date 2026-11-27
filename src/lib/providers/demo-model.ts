import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";

/**
 * Modelo "demo": responde con un eco del último mensaje del usuario, troceado como un stream real.
 * No usa red ni claves. Sirve para probar MyOficina (y su interfaz de streaming) sin cuenta en ningún
 * proveedor. Solo se ofrece si `isDemoEnabled()` lo permite.
 */
export function createDemoModel(agentName: string) {
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const lastUser = [...prompt].reverse().find((m) => m.role === "user");
      const said =
        lastUser && Array.isArray(lastUser.content)
          ? lastUser.content.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim()
          : "";
      const reply = `[${agentName} · demo] ${said ? `Has dicho: «${said}»` : "Hola"}. Configura una clave de Anthropic u OpenAI para respuestas reales.`;
      const words = reply.split(/(?<= )/);
      return {
        stream: simulateReadableStream({
          initialDelayInMs: 150,
          chunkDelayInMs: 40,
          chunks: [
            { type: "text-start", id: "t1" },
            ...words.map((delta) => ({ type: "text-delta" as const, id: "t1", delta })),
            { type: "text-end", id: "t1" },
            {
              type: "finish",
              finishReason: { unified: "stop", raw: undefined },
              logprobs: undefined,
              usage: {
                inputTokens: { total: 0, noCache: 0, cacheRead: undefined, cacheWrite: undefined },
                outputTokens: { total: words.length, text: words.length, reasoning: undefined },
              },
            },
          ],
        }),
      };
    },
  });
}
