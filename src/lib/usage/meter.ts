import "server-only";
import type { LanguageModelV4, LanguageModelV4CallOptions, LanguageModelV4StreamPart, LanguageModelV4Usage } from "@ai-sdk/provider";
import type { LanguageModelUsage } from "ai";
import { alertIfNeeded, assertTaskBudget, assertWithinBudget } from "./budget";
import { recordUsage, type RecordUsageInput } from "./index";

/** A qué se carga el gasto de las llamadas de un modelo. */
export type UsageContext = Pick<RecordUsageInput, "source" | "agentId" | "teamId" | "taskId" | "meetingId" | "userId">;

/**
 * Contador y freno de un modelo: CADA llamada (un turno con herramientas son varias) comprueba el tope mensual
 * antes de salir y anota su consumo al terminar. Al estar en el modelo, ninguna función que lo use puede
 * olvidarse de contar, y también cuentan los turnos cancelados o que fallan a medias.
 */
export function withMeter(model: LanguageModelV4, o: { organizationId: string; provider: string; model: string; context: UsageContext }): LanguageModelV4 {
  const free = o.provider === "demo";
  const record = async (usage: Partial<LanguageModelUsage>) => {
    await recordUsage({ ...o.context, organizationId: o.organizationId, provider: o.provider, model: o.model, usage });
    if (!free) await alertIfNeeded(o.organizationId);
  };
  const check = async () => {
    await assertWithinBudget(o.organizationId);
    if (o.context.taskId) await assertTaskBudget(o.context.taskId);
  };
  return {
    specificationVersion: "v4",
    provider: model.provider,
    modelId: model.modelId,
    get supportedUrls() {
      return model.supportedUrls;
    },
    async doGenerate(options) {
      if (!free) await check();
      const result = await model.doGenerate(options);
      const text = result.content.map((c) => ("text" in c ? c.text : "input" in c ? c.input : "")).join("");
      await record(reported(result.usage) ?? estimateUsage(options, text.length));
      return result;
    },
    async doStream(options) {
      if (!free) await check();
      const result = await model.doStream(options);
      return { ...result, stream: meterStream(result.stream, options, record) };
    },
  };
}

function reported(u: LanguageModelV4Usage | undefined): Partial<LanguageModelUsage> | null {
  if (!u || (u.inputTokens.total === undefined && u.outputTokens.total === undefined)) return null;
  return {
    inputTokens: u.inputTokens.total,
    outputTokens: u.outputTokens.total,
    inputTokenDetails: { noCacheTokens: u.inputTokens.noCache, cacheReadTokens: u.inputTokens.cacheRead, cacheWriteTokens: u.inputTokens.cacheWrite },
    outputTokenDetails: { textTokens: u.outputTokens.text, reasoningTokens: u.outputTokens.reasoning },
  };
}

/**
 * Aproximación (~4 caracteres por token) para cuando el proveedor no llega a dar el consumo: turno cancelado,
 * conexión cortada o servidores locales que no lo informan. Los adjuntos (imágenes, PDF) no se cuentan.
 */
function estimateUsage(options: LanguageModelV4CallOptions, outputChars: number): Partial<LanguageModelUsage> {
  const chars = JSON.stringify([options.prompt, options.tools ?? []], (k, v) => (k === "data" || v instanceof Uint8Array ? undefined : v)).length;
  return { inputTokens: Math.ceil(chars / 4), outputTokens: Math.ceil(outputChars / 4) };
}

function meterStream(
  stream: ReadableStream<LanguageModelV4StreamPart>,
  options: LanguageModelV4CallOptions,
  record: (usage: Partial<LanguageModelUsage>) => Promise<void>,
): ReadableStream<LanguageModelV4StreamPart> {
  const reader = stream.getReader();
  let settled = false;
  let outputChars = 0;
  const settle = async (usage: Partial<LanguageModelUsage>) => {
    if (settled) return;
    settled = true;
    await record(usage);
  };
  return new ReadableStream<LanguageModelV4StreamPart>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          if (outputChars > 0) await settle(estimateUsage(options, outputChars));
          controller.close();
          return;
        }
        if (value.type === "text-delta" || value.type === "reasoning-delta" || value.type === "tool-input-delta") outputChars += value.delta.length;
        // Se anota ANTES de entregar el final: el siguiente paso del turno ya ve este gasto en el tope.
        if (value.type === "finish") await settle(reported(value.usage) ?? estimateUsage(options, outputChars));
        controller.enqueue(value);
      } catch (err) {
        // Cortado a medias: el proveedor cobra lo procesado aunque no nos diga cuánto.
        if (outputChars > 0 || options.abortSignal?.aborted) await settle(estimateUsage(options, outputChars));
        controller.error(err);
      }
    },
    async cancel(reason) {
      await settle(estimateUsage(options, outputChars));
      await reader.cancel(reason);
    },
  });
}
