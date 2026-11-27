import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";

/**
 * Modelo "demo": sin red ni claves, para probar MyOficina sin cuenta en ningún proveedor.
 * - Responde con un eco del último mensaje del usuario, troceado como un stream real.
 * - Si el mensaje es `/herramienta {json}` (o `/herramienta texto` → `{"name":"texto"}`) y el agente tiene esa
 *   herramienta, la llama: así se prueban skills, MCP y aprobaciones sin un modelo real.
 * - Tras el resultado de una herramienta, lo resume.
 * Solo se ofrece si `isDemoEnabled()` lo permite.
 */
type Chunk = LanguageModelV4StreamPart;

const finish = (output: number) => ({
  type: "finish" as const,
  finishReason: { unified: "stop" as const, raw: undefined },
  logprobs: undefined,
  usage: {
    inputTokens: { total: 0, noCache: 0, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: output, text: output, reasoning: undefined },
  },
});

function textChunks(text: string): Chunk[] {
  const words = text.split(/(?<= )/);
  return [
    { type: "text-start", id: "t1" },
    ...words.map((delta) => ({ type: "text-delta" as const, id: "t1", delta })),
    { type: "text-end", id: "t1" },
    finish(words.length),
  ];
}

function stream(chunks: Chunk[]) {
  return { stream: simulateReadableStream<Chunk>({ initialDelayInMs: 150, chunkDelayInMs: 40, chunks }) };
}

export function createDemoModel(agentName: string) {
  return new MockLanguageModelV4({
    doStream: async ({ prompt, tools }) => {
      const tag = `[${agentName} · demo]`;
      const last = prompt.at(-1);

      // Llega el resultado de una herramienta (o su denegación): resumirlo.
      if (last?.role === "tool") {
        const lines = last.content.map((part) => {
          if (part.type !== "tool-result") return "";
          const out = part.output;
          if (out.type === "execution-denied") return `«${part.toolName}» fue denegada.`;
          const raw = out.type === "text" || out.type === "error-text" ? out.value : JSON.stringify(out.value);
          return `Resultado de «${part.toolName}»: ${raw.length > 400 ? `${raw.slice(0, 400)}…` : raw}`;
        });
        return stream(textChunks(`${tag} ${lines.filter(Boolean).join(" ")}`));
      }

      const lastUser = [...prompt].reverse().find((m) => m.role === "user");
      const said =
        lastUser?.role === "user"
          ? lastUser.content
              .map((p) => (p.type === "text" ? p.text : ""))
              .join(" ")
              .trim()
          : "";
      const toolNames = (tools ?? []).map((t) => t.name);

      // `/herramienta {json}` → llamada a herramienta. Vale la primera línea que empiece por "/" (en las
      // tareas, el comando va dentro de las instrucciones del paso).
      const cmd = /^\/([A-Za-z0-9_-]+)[ \t]*(.*)$/m.exec(said);
      if (cmd && toolNames.includes(cmd[1])) {
        const arg = cmd[2].trim();
        let input = "{}";
        if (arg.startsWith("{")) input = arg;
        else if (arg) input = JSON.stringify({ name: arg });
        return stream([
          { type: "tool-call", toolCallId: `demo-${Date.now()}`, toolName: cmd[1], input },
          { ...finish(1), finishReason: { unified: "tool-calls" as const, raw: undefined } },
        ]);
      }

      const hint = toolNames.length
        ? ` Herramientas disponibles: ${toolNames.join(", ")} (escribe /herramienta {json} para usarlas).`
        : " Configura una clave de Anthropic u OpenAI para respuestas reales.";
      const echo = said.length > 200 ? `${said.slice(0, 200)}…` : said;
      return stream(textChunks(`${tag} ${echo ? `Has dicho: «${echo}».` : "Hola."}${hint}`));
    },
  });
}
