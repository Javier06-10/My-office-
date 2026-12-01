"use client";

import { Check, Code2, Copy, Download, FileCode2, Maximize2, Minimize2, Monitor, RotateCw, Smartphone, Tablet } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { buildPreviewDocument, previewEntries, type TaskFile } from "@/lib/workspace/preview";

type Width = "desktop" | "tablet" | "mobile";
const WIDTHS: Record<Width, string> = { desktop: "100%", tablet: "768px", mobile: "390px" };

/**
 * Lo que ha producido la tarea: vista previa de las páginas HTML (en un iframe aislado: sandbox sin
 * allow-same-origin, así el código generado no toca la app) y el código de cada archivo para copiar o descargar.
 */
export function TaskFiles({
  files,
  source,
  t,
  current,
  embedded = false,
}: {
  files: TaskFile[];
  source: "workspace" | "answers";
  t: Dictionary["files"];
  /** Archivo en el que trabaja el agente ahora: la vista lo sigue mientras el usuario no elija otro. */
  current?: string | null;
  /** Dentro de otro panel (sin marco propio). */
  embedded?: boolean;
}) {
  const entries = useMemo(() => previewEntries(files), [files]);
  const [tab, setTab] = useState<"preview" | "code">(entries.length ? "preview" : "code");
  const [entry, setEntry] = useState(entries[0] ?? "");
  const [selected, setSelected] = useState(files[0]?.path ?? "");
  const [width, setWidth] = useState<Width>("desktop");
  const [reload, setReload] = useState(0);
  const [full, setFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const [follow, setFollow] = useState(true);
  // Lo que se ve se DERIVA: sigue al archivo en curso (y a su página, si es HTML) hasta que el usuario elija
  // otro; si lo elegido ya no existe (o aún no había nada), el primero disponible.
  const followCurrent = follow && current && files.some((f) => f.path === current) ? current : null;
  const shownEntry =
    followCurrent && /\.html?$/i.test(followCurrent) ? followCurrent : entries.includes(entry) ? entry : (entries[0] ?? "");
  const shownFile = followCurrent ?? (files.some((f) => f.path === selected) ? selected : (files[0]?.path ?? ""));
  const doc = useMemo(() => (shownEntry ? buildPreviewDocument(files, shownEntry) : null), [files, shownEntry]);
  const file = files.find((f) => f.path === shownFile);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [full]);

  const download = (f: TaskFile) => {
    const url = URL.createObjectURL(new Blob([f.content], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = f.path.split("/").pop() || "archivo.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabClass = (on: boolean) =>
    `inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${on ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`;
  const iconBtn = "inline-flex h-8 w-8 items-center justify-center rounded-md border border-border text-muted hover:bg-background hover:text-foreground";

  return (
    <section className={embedded ? "flex flex-col gap-3" : "flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {!embedded && <h2 className="font-medium">{t.title}</h2>}
          <p className="text-xs text-muted">
            {source === "workspace" ? t.fromWorkspace : t.fromAnswers} · {files.length === 1 ? t.oneFile : t.nFiles.replace("{n}", String(files.length))}
          </p>
        </div>
        <div role="tablist" className="flex gap-1 rounded-lg border border-border p-1">
          {entries.length > 0 && (
            <button role="tab" aria-selected={tab === "preview"} onClick={() => setTab("preview")} className={tabClass(tab === "preview")}>
              <Monitor aria-hidden className="h-4 w-4" /> {t.preview}
            </button>
          )}
          <button role="tab" aria-selected={tab === "code"} onClick={() => setTab("code")} className={tabClass(tab === "code")}>
            <Code2 aria-hidden className="h-4 w-4" /> {t.code}
          </button>
        </div>
      </div>

      {current && (
        <p className="-mt-1 flex items-center gap-1.5 text-xs text-muted">
          <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" aria-hidden />
          {t.working}: <span className="font-mono text-foreground">{current}</span>
          {!follow && (
            <button onClick={() => setFollow(true)} className="ml-1 underline">
              {t.followAgain}
            </button>
          )}
        </p>
      )}

      {tab === "preview" && doc !== null && (
        <div className={full ? "fixed inset-0 z-50 flex flex-col gap-2 bg-background p-4" : "flex flex-col gap-2"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {entries.length > 1 && (
                <select value={shownEntry} onChange={(e) => { setFollow(false); setEntry(e.target.value); }} aria-label={t.page} className="rounded-md border border-border bg-background px-2 py-1 font-mono text-xs">
                  {entries.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              )}
              {entries.length === 1 && <span className="font-mono text-xs text-muted">{shownEntry}</span>}
            </div>
            <div className="flex items-center gap-1">
              {(
                [
                  ["desktop", Monitor, t.desktop],
                  ["tablet", Tablet, t.tablet],
                  ["mobile", Smartphone, t.mobile],
                ] as const
              ).map(([w, Icon, label]) => (
                <button key={w} onClick={() => setWidth(w)} aria-pressed={width === w} title={label} aria-label={label} className={`${iconBtn} ${width === w ? "border-accent text-accent" : ""}`}>
                  <Icon aria-hidden className="h-4 w-4" />
                </button>
              ))}
              <button onClick={() => setReload((n) => n + 1)} title={t.reload} aria-label={t.reload} className={iconBtn}>
                <RotateCw aria-hidden className="h-4 w-4" />
              </button>
              <button onClick={() => setFull((f) => !f)} title={full ? t.exitFull : t.full} aria-label={full ? t.exitFull : t.full} className={iconBtn}>
                {full ? <Minimize2 aria-hidden className="h-4 w-4" /> : <Maximize2 aria-hidden className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div className={`flex justify-center overflow-auto rounded-xl border border-border bg-background p-2 ${full ? "flex-1" : ""}`}>
            <iframe
              key={`${shownEntry}:${reload}`}
              title={`${t.preview}: ${shownEntry}`}
              srcDoc={doc}
              sandbox="allow-scripts allow-forms allow-modals"
              referrerPolicy="no-referrer"
              className={`rounded-lg border border-border bg-white transition-[width] ${full ? "h-full" : "h-[32rem]"}`}
              style={{ width: WIDTHS[width] }}
            />
          </div>
          <p className="text-[11px] text-muted">{t.sandboxNote}</p>
        </div>
      )}

      {tab === "code" && (
        <div className="grid gap-3 md:grid-cols-[14rem_1fr]">
          <ul className="flex max-h-[32rem] flex-col gap-0.5 overflow-y-auto rounded-xl border border-border p-1">
            {files.map((f) => (
              <li key={f.path}>
                <button
                  onClick={() => {
                    setFollow(false);
                    setSelected(f.path);
                  }}
                  aria-current={shownFile === f.path ? "true" : undefined}
                  className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-mono text-xs ${shownFile === f.path ? "bg-background font-medium" : "text-muted hover:bg-background"}`}
                >
                  <FileCode2 aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{f.path}</span>
                  {f.path === current && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-[#22c55e]" title={t.working} />}
                </button>
              </li>
            ))}
          </ul>
          {file && (
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-xs text-muted">{file.path}</span>
                <div className="flex gap-1">
                  <button
                    onClick={async () => {
                      await navigator.clipboard.writeText(file.content);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-background"
                  >
                    {copied ? <Check aria-hidden className="h-3.5 w-3.5" /> : <Copy aria-hidden className="h-3.5 w-3.5" />}
                    {copied ? t.copied : t.copy}
                  </button>
                  <button onClick={() => download(file)} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-background">
                    <Download aria-hidden className="h-3.5 w-3.5" />
                    {t.download}
                  </button>
                </div>
              </div>
              <pre className="max-h-[32rem] overflow-auto rounded-xl border border-border bg-[#0f172a] p-3 text-xs leading-relaxed text-[#e2e8f0]">
                <code>
                  {file.content.split("\n").map((line, i) => (
                    <span key={i} className="block">
                      <span className="mr-3 inline-block w-8 select-none text-right text-[#64748b]">{i + 1}</span>
                      {line || " "}
                    </span>
                  ))}
                </code>
              </pre>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
