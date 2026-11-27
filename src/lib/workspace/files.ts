import { gunzipSync } from "node:zlib";
import { extract } from "tar-stream";

/**
 * Archivos del espacio de trabajo como texto. Piezas puras (sin red ni BD), probadas en files.test.ts.
 * Límites para que un repo grande no tumbe el servidor ni el sandbox.
 */
export const WORKSPACE_LIMITS = {
  maxFiles: 2000,
  maxFileBytes: 200_000,
  maxTotalBytes: 5_000_000,
} as const;

const SKIP_DIRS = /(^|\/)(\.git|node_modules|\.next|dist|build|coverage|vendor|\.venv|__pycache__)(\/|$)/;

export type FileMap = Map<string, string>;

/** Ruta relativa segura (sin "..", sin absoluta, sin NUL). */
export function isSafeRelativePath(p: string): boolean {
  if (!p || p.startsWith("/") || p.includes("\0") || p.includes("\\")) return false;
  return !p.split("/").some((seg) => seg === ".." || seg === "");
}

function isProbablyText(buf: Buffer): boolean {
  const sample = buf.subarray(0, 8000);
  return !sample.includes(0);
}

/**
 * Extrae un tarball de GitHub (gzip) a texto. GitHub mete todo bajo una carpeta "<owner>-<repo>-<sha>/" que se
 * quita. Se saltan binarios, carpetas pesadas y archivos grandes; se respetan los límites totales.
 */
export async function extractRepoTarball(gz: Buffer): Promise<{ files: FileMap; skipped: number }> {
  const files: FileMap = new Map();
  let skipped = 0;
  let total = 0;
  const ex = extract();
  const done = new Promise<void>((resolve, reject) => {
    ex.on("entry", (header, stream, next) => {
      const chunks: Buffer[] = [];
      stream.on("data", (c) => chunks.push(c as Buffer));
      stream.on("end", () => {
        const rel = header.name.split("/").slice(1).join("/");
        if (header.type === "file" && rel) {
          const buf = Buffer.concat(chunks);
          const ok =
            isSafeRelativePath(rel) &&
            !SKIP_DIRS.test(rel) &&
            buf.length <= WORKSPACE_LIMITS.maxFileBytes &&
            total + buf.length <= WORKSPACE_LIMITS.maxTotalBytes &&
            files.size < WORKSPACE_LIMITS.maxFiles &&
            isProbablyText(buf);
          if (ok) {
            files.set(rel, buf.toString("utf8"));
            total += buf.length;
          } else {
            skipped++;
          }
        }
        next();
      });
      stream.resume();
    });
    ex.on("finish", resolve);
    ex.on("error", reject);
  });
  ex.end(gunzipSync(gz));
  await done;
  return { files, skipped };
}

export type Change = { path: string; content: string | null; baseContent: string | null };

/** Diferencias entre el estado base y el actual: nuevos, modificados y borrados. Ordenado por ruta. */
export function diffFiles(base: FileMap, current: FileMap): Change[] {
  const out: Change[] = [];
  for (const [path, content] of current) {
    const before = base.get(path);
    if (before === undefined) out.push({ path, content, baseContent: null });
    else if (before !== content) out.push({ path, content, baseContent: before });
  }
  for (const [path, before] of base) if (!current.has(path)) out.push({ path, content: null, baseContent: before });
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Estado actual = base + cambios guardados (para sembrar el sandbox en cada paso). */
export function applyChanges(base: FileMap, changes: Pick<Change, "path" | "content">[]): FileMap {
  const out: FileMap = new Map(base);
  for (const c of changes) {
    if (c.content === null) out.delete(c.path);
    else out.set(c.path, c.content);
  }
  return out;
}
