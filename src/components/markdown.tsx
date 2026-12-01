"use client";

import { Check, Copy, Eye, EyeOff } from "lucide-react";
import { isValidElement, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type Labels = { copy: string; copied: string; preview: string; hidePreview: string };

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

/** Bloque de código: lenguaje, copiar y, si es HTML, vista previa aislada (sandbox sin allow-same-origin). */
function CodeBlock({ code, lang, labels }: { code: string; lang: string; labels: Labels }) {
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState(false);
  const isHtml = /^html?$/i.test(lang) || (/^\s*<(!doctype|html)/i.test(code) && !lang);
  const btn = "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#cbd5e1] hover:bg-white/10";
  return (
    <div className="my-2 overflow-hidden rounded-lg border border-[#1e293b] bg-[#0f172a]">
      <div className="flex items-center justify-between gap-2 border-b border-[#1e293b] px-3 py-1">
        <span className="font-mono text-[11px] text-[#94a3b8]">{lang || "code"}</span>
        <span className="flex gap-1">
          {isHtml && (
            <button type="button" onClick={() => setPreview((p) => !p)} className={btn}>
              {preview ? <EyeOff aria-hidden className="h-3 w-3" /> : <Eye aria-hidden className="h-3 w-3" />}
              {preview ? labels.hidePreview : labels.preview}
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(code);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className={btn}
          >
            {copied ? <Check aria-hidden className="h-3 w-3" /> : <Copy aria-hidden className="h-3 w-3" />}
            {copied ? labels.copied : labels.copy}
          </button>
        </span>
      </div>
      {preview ? (
        <iframe title={labels.preview} srcDoc={code} sandbox="allow-scripts allow-forms allow-modals" referrerPolicy="no-referrer" className="h-80 w-full bg-white" />
      ) : (
        <pre className="max-h-96 overflow-auto p-3 text-xs leading-relaxed text-[#e2e8f0]">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

/**
 * Markdown de las respuestas de los agentes (con tablas y listas de tareas de GFM). No interpreta HTML crudo:
 * react-markdown lo escapa, así una respuesta no puede inyectar marcado en la app.
 */
export function Markdown({ text, labels }: { text: string; labels: Labels }) {
  return (
    <div className="flex flex-col gap-2 text-sm leading-relaxed [overflow-wrap:anywhere]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => {
            const child = Array.isArray(children) ? children[0] : children;
            const className = isValidElement<{ className?: string }>(child) ? (child.props.className ?? "") : "";
            const lang = /language-([\w+#-]+)/.exec(className)?.[1] ?? "";
            return <CodeBlock code={textOf(children).replace(/\n$/, "")} lang={lang} labels={labels} />;
          },
          code: ({ children, className }) => (
            <code className={`${className ?? ""} rounded bg-black/5 px-1 py-0.5 font-mono text-[0.85em]`}>{children}</code>
          ),
          p: ({ children }) => <p>{children}</p>,
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline underline-offset-2">
              {children}
            </a>
          ),
          ul: ({ children }) => <ul className="ml-5 list-disc space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="ml-5 list-decimal space-y-1">{children}</ol>,
          h1: ({ children }) => <h3 className="mt-1 text-base font-semibold">{children}</h3>,
          h2: ({ children }) => <h3 className="mt-1 text-base font-semibold">{children}</h3>,
          h3: ({ children }) => <h4 className="mt-1 font-semibold">{children}</h4>,
          blockquote: ({ children }) => <blockquote className="border-l-2 border-border pl-3 text-muted">{children}</blockquote>,
          table: ({ children }) => (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">{children}</table>
            </div>
          ),
          th: ({ children }) => <th className="border border-border bg-black/5 px-2 py-1 text-left font-medium">{children}</th>,
          td: ({ children }) => <td className="border border-border px-2 py-1 align-top">{children}</td>,
          hr: () => <hr className="border-border" />,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
