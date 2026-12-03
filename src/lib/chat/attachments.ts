/**
 * Adjuntos del chat: imágenes y PDF que el modelo lee directamente. Viajan como `data:` URL dentro del mensaje
 * (se guardan con él). Los de texto (.txt, .md, .csv, .json…) el navegador los convierte en texto antes de
 * enviarlos. Reglas puras: las comparten el cliente (aviso inmediato) y el servidor (la comprobación real).
 */
export const ATTACHMENT_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"] as const;
export const ATTACHMENT_LIMITS = { maxFiles: 4, maxBytes: 5 * 1024 * 1024, maxTextChars: 100_000 } as const;
export const TEXT_EXTENSIONS = /\.(txt|md|markdown|csv|tsv|json|xml|yaml|yml|html|css|js|ts|tsx|jsx|py|sql|log)$/i;

export type FilePart = { type: "file"; mediaType: string; filename?: string; url: string };

/** Bytes reales de un `data:...;base64,` (o null si no es uno válido del tipo indicado). */
export function dataUrlBytes(url: string, mediaType: string): number | null {
  const prefix = `data:${mediaType};base64,`;
  if (!url.startsWith(prefix)) return null;
  const b64 = url.slice(prefix.length);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) return null;
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
}

export type AttachmentCheck = { ok: true } | { ok: false; error: "type" | "size" | "count" };

export function checkAttachments(files: FilePart[]): AttachmentCheck {
  if (files.length > ATTACHMENT_LIMITS.maxFiles) return { ok: false, error: "count" };
  for (const f of files) {
    if (!(ATTACHMENT_TYPES as readonly string[]).includes(f.mediaType)) return { ok: false, error: "type" };
    const bytes = dataUrlBytes(f.url, f.mediaType);
    if (bytes === null) return { ok: false, error: "type" };
    if (bytes > ATTACHMENT_LIMITS.maxBytes) return { ok: false, error: "size" };
  }
  return { ok: true };
}
