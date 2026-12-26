import type { LanguageModelV4 } from "@ai-sdk/provider";
import { isBudgetExceeded, isTaskBudgetExceeded } from "@/lib/usage/budget-rules";

/**
 * Modelo con respaldo: si la llamada al principal falla (clave caducada, modelo retirado, saturación, caída del
 * proveedor…), se repite la MISMA llamada con el de respaldo. Solo cubre el fallo al abrir la llamada; si el
 * principal ya empezó a responder, no se cambia a mitad (se mezclarían dos respuestas). Una cancelación del
 * usuario no activa el respaldo, y llegar al tope de gasto tampoco.
 */
export function withFallback(primary: LanguageModelV4, fallback: LanguageModelV4, onFallback?: (error: unknown) => void): LanguageModelV4 {
  const shouldFallback = (err: unknown, signal?: AbortSignal) =>
    !signal?.aborted && !isBudgetExceeded(err) && !isTaskBudgetExceeded(err) && !(err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError"));

  return {
    specificationVersion: "v4",
    provider: primary.provider,
    modelId: primary.modelId,
    supportedUrls: primary.supportedUrls,
    async doGenerate(options) {
      try {
        return await primary.doGenerate(options);
      } catch (err) {
        if (!shouldFallback(err, options.abortSignal)) throw err;
        onFallback?.(err);
        return fallback.doGenerate(options);
      }
    },
    async doStream(options) {
      try {
        return await primary.doStream(options);
      } catch (err) {
        if (!shouldFallback(err, options.abortSignal)) throw err;
        onFallback?.(err);
        return fallback.doStream(options);
      }
    },
  };
}
