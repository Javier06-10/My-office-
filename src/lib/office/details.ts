/**
 * Detalles especiales de `agent.state` (el resto, como el nombre de una herramienta, se muestran tal cual).
 * Se guardan como clave estable y se traducen al pintarlos.
 */
export const REASONING_DETAIL = "reasoning";

/** Texto visible de un detalle: "reasoning" → "razonando" (o su traducción); lo demás, tal cual. */
export function detailText(detail: string | undefined, labels: { reasoning: string }): string | undefined {
  if (!detail) return undefined;
  return detail === REASONING_DETAIL ? labels.reasoning : detail;
}
