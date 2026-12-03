/** Límites de memoria y conocimiento de un agente (compartidos con la interfaz). */
export const MEMORY_LIMITS = { maxItems: 100, maxChars: 1000 } as const;
/** ~300.000 caracteres ≈ 75.000 tokens: cabe en el contexto sin desplazar la conversación. */
export const KNOWLEDGE_LIMITS = { maxItems: 20, maxTitle: 120, maxChars: 100_000, maxTotalChars: 300_000 } as const;
