import { createTwoFilesPatch } from "diff";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { Change } from "@/lib/workspace/files";

const MAX_DIFF_LINES = 400;

/** Diff unificado de un archivo, sin las dos líneas de cabecera de `diff`. */
function patchLines(c: Change): string[] {
  const patch = createTwoFilesPatch(`a/${c.path}`, `b/${c.path}`, c.baseContent ?? "", c.content ?? "", "", "", {
    context: 3,
  });
  const lines = patch.split("\n");
  // Fuera las cabeceras ("===", "--- a/…", "+++ b/…"): el diff empieza en el primer "@@".
  const start = lines.findIndex((l) => l.startsWith("@@"));
  return start >= 0 ? lines.slice(start) : [];
}

export function ChangesView({ changes, t }: { changes: Change[]; t: Dictionary["changes"] }) {
  if (changes.length === 0) return <p className="text-sm text-muted">{t.none}</p>;
  return (
    <ul className="flex flex-col gap-3">
      {changes.map((c) => {
        const kind = c.baseContent === null ? t.added : c.content === null ? t.deleted : t.modified;
        const lines = patchLines(c);
        return (
          <li key={c.path} className="overflow-hidden rounded-lg border border-border">
            <details>
              <summary className="flex cursor-pointer items-center justify-between gap-2 bg-surface px-3 py-2 text-sm">
                <code className="font-mono">{c.path}</code>
                <span className="text-xs text-muted">{kind}</span>
              </summary>
              <pre className="max-h-96 overflow-auto bg-background p-3 text-xs leading-5">
                {lines.slice(0, MAX_DIFF_LINES).map((l, i) => {
                  const tone = l.startsWith("+") ? "bg-[#e6f4ea] text-[#14532d]" : l.startsWith("-") ? "bg-[#fdecea] text-[#7f1d1d]" : l.startsWith("@@") ? "text-muted" : "";
                  return (
                    <div key={i} className={tone}>
                      {l || " "}
                    </div>
                  );
                })}
                {lines.length > MAX_DIFF_LINES && <div className="text-muted">…</div>}
              </pre>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
