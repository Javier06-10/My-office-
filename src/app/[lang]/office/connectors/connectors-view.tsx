"use client";

import { Check, CircleAlert, ExternalLink, KeyRound, Loader2, LogIn, Plus, Search, Trash2, Users, Wrench, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { CategoryIcon } from "@/components/category-icon";
import { GitHubLoginButton } from "@/components/github/github-login-button";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { CATALOG, CONNECTOR_GROUPS, monogram, type AuthKind, type CatalogEntry, type ConnectorGroup } from "@/lib/connectors/catalog";
import { manifestTarget } from "@/lib/github/manifest";
import {
  connectCatalogAction,
  connectCustomAction,
  deleteConnectorAction,
  disconnectGitHubInstallAction,
  installGitHubAction,
  setConnectorTeamsAction,
  testConnectorAction,
  type ConnectResult,
} from "./actions";

type T = Dictionary["connectors"];
type Team = { id: string; name: string; category: string };
type Connector = {
  id: string;
  name: string;
  url: string;
  catalogId: string | null;
  authType: string;
  status: "connected" | "needs_auth" | "error";
  lastError: string | null;
  lastCheckedAt: string | null;
  approvalMode: string;
  teamIds: string[];
};
export type GitHubState =
  | { configured: false; canCreate: false }
  | { configured: false; canCreate: true; manifest: string; state: string }
  | {
      configured: true;
      source: "env" | "stored";
      slug: string;
      htmlUrl: string;
      installations: { id: string; login: string }[];
      userLinked: boolean;
      needsRestart: boolean;
    };

type Props = {
  lang: Locale;
  t: T;
  loginLabel: string;
  manager: boolean;
  connectors: Connector[];
  teams: Team[];
  github: GitHubState;
  redirectUrl: string;
  flash: { connected?: string; error?: string; github: boolean };
};

const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
const field =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent";

type Modal = { kind: "catalog"; entry: CatalogEntry } | { kind: "custom" } | { kind: "teams"; connector: Connector } | null;

/** Página de conectores: los tuyos arriba (estado, equipos, probar) y el catálogo por grupos debajo. */
export function ConnectorsView(p: Props) {
  const { t } = p;
  const [group, setGroup] = useState<ConnectorGroup | "all">("all");
  const [query, setQuery] = useState("");
  // Al volver de GitHub (crear o instalar la App), se abre directamente su ficha.
  const [modal, setModal] = useState<Modal>(() => (p.flash.github ? { kind: "catalog", entry: CATALOG.find((e) => e.id === "github")! } : null));
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(() => initialNotice(p));

  // Limpia ?connected/?error de la URL para que un refresco no repita el aviso.
  useEffect(() => {
    if (p.flash.connected || p.flash.error || p.flash.github) history.replaceState(null, "", location.pathname);
  }, [p.flash]);

  const connectedIds = new Set(p.connectors.map((c) => c.catalogId).filter(Boolean));
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CATALOG.filter((e) => (group === "all" || e.group === group) && (!q || `${e.name} ${e.description[p.lang]}`.toLowerCase().includes(q)));
  }, [group, query, p.lang]);

  return (
    <div className="flex flex-col gap-10">
      {notice && (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            notice.tone === "error" ? "border-danger/40 bg-danger/5 text-danger" : "border-accent/40 bg-accent/5"
          }`}
        >
          {notice.tone === "error" ? <CircleAlert aria-hidden className="h-4 w-4" /> : <Check aria-hidden className="h-4 w-4 text-accent" />}
          <span className="flex-1">{notice.text}</span>
          <button type="button" aria-label={t.close} onClick={() => setNotice(null)} className="text-muted hover:text-foreground">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </p>
      )}

      <section aria-labelledby="yours" className="flex flex-col gap-3">
        <h2 id="yours" className="text-lg font-semibold">
          {t.yours} <span className="text-sm font-normal text-muted">({p.connectors.length})</span>
        </h2>
        {p.connectors.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-surface px-4 py-6 text-center text-sm text-muted">{t.yoursEmpty}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {p.connectors.map((c) => (
              <ConnectorCard key={c.id} c={c} {...p} onTeams={() => setModal({ kind: "teams", connector: c })} onNotice={setNotice} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="catalog" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="catalog" className="text-lg font-semibold">
            {t.catalog}
          </h2>
          <label className="relative w-full max-w-xs">
            <span className="sr-only">{t.search}</span>
            <Search aria-hidden className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.search} className={`${field} pl-9`} />
          </label>
        </div>
        <div role="tablist" aria-label={t.catalog} className="flex flex-wrap gap-2">
          {(["all", ...CONNECTOR_GROUPS] as const).map((g) => (
            <button
              key={g}
              type="button"
              role="tab"
              aria-selected={group === g}
              onClick={() => setGroup(g)}
              className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                group === g ? "border-accent bg-accent text-accent-foreground" : "border-border bg-surface text-muted hover:text-foreground"
              }`}
            >
              {g === "all" ? t.all : t.groups[g]}
            </button>
          ))}
        </div>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => setModal({ kind: "catalog", entry: e })}
                className={`flex h-full w-full flex-col gap-3 rounded-xl border border-border bg-surface p-4 text-left transition hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-md ${
                  e.availability === "unavailable" ? "opacity-60" : ""
                }`}
              >
                <span className="flex items-center gap-3">
                  <Logo entry={e} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{e.name}</span>
                    <span className="text-xs text-muted">{t.groups[e.group]}</span>
                  </span>
                  {connectedIds.has(e.id) ? <Badge tone="ok">{t.badge.connected}</Badge> : <Badge tone={badgeTone(e)}>{badgeText(e, t)}</Badge>}
                </span>
                <span className="text-sm text-muted">{e.description[p.lang]}</span>
              </button>
            </li>
          ))}
          {(group === "all" || group === "dev") && !query && (
            <li>
              <button
                type="button"
                onClick={() => setModal({ kind: "custom" })}
                className="flex h-full w-full flex-col gap-3 rounded-xl border border-dashed border-border bg-surface/50 p-4 text-left transition hover:border-accent/60"
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-background text-accent">
                    <Plus aria-hidden className="h-5 w-5" />
                  </span>
                  <span className="font-medium">{t.custom}</span>
                </span>
                <span className="text-sm text-muted">{t.customHint}</span>
              </button>
            </li>
          )}
        </ul>
      </section>

      {modal && (
        <Dialog title={modalTitle(modal, t)} onClose={() => setModal(null)} closeLabel={t.close}>
          {modal.kind === "catalog" && (
            <CatalogConnect {...p} entry={modal.entry} onDone={(n) => (setModal(null), setNotice(n))} onCancel={() => setModal(null)} />
          )}
          {modal.kind === "custom" && <CustomConnect {...p} onDone={(n) => (setModal(null), setNotice(n))} onCancel={() => setModal(null)} />}
          {modal.kind === "teams" && (
            <EditTeams {...p} connector={modal.connector} onDone={(n) => (setModal(null), setNotice(n))} onCancel={() => setModal(null)} />
          )}
        </Dialog>
      )}
    </div>
  );
}

function initialNotice(p: Props): { tone: "ok" | "error"; text: string } | null {
  const { t, flash } = p;
  if (flash.error) {
    if (flash.github) return { tone: "error", text: flash.error === "exists" ? t.github.exists : t.github.error };
    const known = t.errors[flash.error as keyof T["errors"]];
    return { tone: "error", text: typeof known === "string" ? known : t.errors.generic };
  }
  if (flash.connected) return { tone: "ok", text: t.flash.connected };
  if (flash.github) return { tone: "ok", text: t.flash.githubConnected };
  return null;
}

function modalTitle(m: NonNullable<Modal>, t: T): string {
  if (m.kind === "catalog") return m.entry.name;
  if (m.kind === "custom") return t.custom;
  return `${t.teamsLabel} · ${m.connector.name}`;
}

function badgeTone(e: CatalogEntry): "ok" | "warn" | "muted" | "accent" {
  if (e.availability === "unavailable") return "muted";
  if (e.availability === "own_app") return "warn";
  return "accent";
}

function badgeText(e: CatalogEntry, t: T): string {
  if (e.availability === "unavailable") return t.badge.unavailable;
  if (e.availability === "own_app") return t.badge.own_app;
  const first = e.methods[0]?.kind;
  if (first === "oauth") return t.badge.oauth;
  if (first === "none" || (first === "token" && e.methods[0].kind === "token" && e.methods[0].optional)) return t.badge.none;
  return t.badge.token;
}

function Badge({ tone, children }: { tone: "ok" | "warn" | "muted" | "accent" | "error"; children: ReactNode }) {
  const cls = {
    ok: "bg-[#dcfce7] text-[#166534]",
    warn: "bg-[#fef3c7] text-[#92400e]",
    error: "bg-[#fee2e2] text-[#991b1b]",
    muted: "bg-background text-muted",
    accent: "bg-accent/10 text-accent",
  }[tone];
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}>{children}</span>;
}

function Logo({ entry, name, size = "md" }: { entry?: CatalogEntry; name?: string; size?: "sm" | "md" }) {
  const label = entry?.name ?? name ?? "?";
  const dim = size === "sm" ? "h-8 w-8 text-xs" : "h-10 w-10 text-sm";
  if (entry?.id === "github") {
    return (
      <span aria-hidden className={`flex ${dim} shrink-0 items-center justify-center rounded-lg bg-[#24292f] text-white`}>
        <svg viewBox="0 0 16 16" width="60%" height="60%" fill="currentColor">
          <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
        </svg>
      </span>
    );
  }
  return (
    <span
      aria-hidden
      style={{ backgroundColor: entry?.color ?? "var(--color-foreground, #333)" }}
      className={`flex ${dim} shrink-0 items-center justify-center rounded-lg font-semibold tracking-tight text-white`}
    >
      {monogram(label)}
    </span>
  );
}

function Dialog({ title, onClose, closeLabel, children }: { title: string; onClose: () => void; closeLabel: string; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-xl rounded-2xl border border-border bg-surface shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <h3 className="font-semibold">{title}</h3>
          <button type="button" aria-label={closeLabel} onClick={onClose} className="rounded-md p-1 text-muted hover:bg-background hover:text-foreground">
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[75vh] overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Tus conectores
// ---------------------------------------------------------------------------------------------------------

function ConnectorCard({
  c,
  lang,
  t,
  teams,
  manager,
  onTeams,
  onNotice,
}: Props & { c: Connector; onTeams: () => void; onNotice: (n: { tone: "ok" | "error"; text: string }) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<string | null>(null);
  const entry = CATALOG.find((e) => e.id === c.catalogId);
  const assigned = teams.filter((tm) => c.teamIds.includes(tm.id));
  const statusTone = c.status === "connected" ? "ok" : c.status === "needs_auth" ? "warn" : "error";

  const test = () =>
    start(async () => {
      const r = await testConnectorAction({ lang, id: c.id });
      if (!r) return;
      setResult(r.ok ? fill(t.tools, { n: r.tools.length }) : errorText(r.error, t));
      router.refresh();
    });

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
      <div className="flex items-start gap-3">
        <Logo entry={entry} name={c.name} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{c.name}</p>
          <p className="truncate font-mono text-xs text-muted">{c.url}</p>
        </div>
        <Badge tone={statusTone}>{t.status[c.status]}</Badge>
      </div>
      {c.status === "error" && c.lastError && <p className="text-xs text-danger">{errorText(c.lastError, t)}</p>}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {assigned.length === 0 ? (
          <span className="text-muted">{t.noTeams}</span>
        ) : (
          assigned.map((tm) => (
            <span key={tm.id} className="flex items-center gap-1 rounded-full border border-border bg-background py-0.5 pr-2 pl-0.5">
              <CategoryIcon category={tm.category} size="sm" />
              {tm.name}
            </span>
          ))
        )}
      </div>
      {result && (
        <p role="status" className="text-xs text-muted">
          {result}
        </p>
      )}
      {manager && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-sm">
          {c.authType === "oauth" && c.status === "needs_auth" ? (
            <a
              href={`/api/connectors/oauth/start?id=${c.id}&lang=${lang}`}
              className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 font-medium text-accent-foreground hover:opacity-90"
            >
              <LogIn aria-hidden className="h-4 w-4" /> {t.signIn}
            </a>
          ) : (
            <button type="button" onClick={test} disabled={pending} className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 hover:bg-background disabled:opacity-60">
              {pending ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Wrench aria-hidden className="h-4 w-4" />}
              {pending ? t.testing : t.test}
            </button>
          )}
          <button type="button" onClick={onTeams} className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 hover:bg-background">
            <Users aria-hidden className="h-4 w-4" /> {t.editTeams}
          </button>
          <button
            type="button"
            onClick={() =>
              confirm(t.deleteConfirm) &&
              start(async () => {
                if (await deleteConnectorAction({ lang, id: c.id })) router.refresh();
                else onNotice({ tone: "error", text: t.errors.generic });
              })
            }
            className="ml-auto flex items-center gap-1.5 rounded-md px-2 py-1.5 text-danger hover:bg-danger/5"
          >
            <Trash2 aria-hidden className="h-4 w-4" /> {t.delete}
          </button>
        </div>
      )}
    </li>
  );
}

function errorText(code: string, t: T): string {
  if (code === "needs_auth") return t.errors.needs_auth;
  if (code === "unauthorized") return t.errors.unauthorized;
  return fill(t.errors.test, { error: code });
}

// ---------------------------------------------------------------------------------------------------------
// Conectar
// ---------------------------------------------------------------------------------------------------------

type DoneProps = { onDone: (n: { tone: "ok" | "error"; text: string }) => void; onCancel: () => void };

function TeamPicker({ teams, value, onChange, t }: { teams: Team[]; value: string[]; onChange: (v: string[]) => void; t: T }) {
  if (teams.length === 0) return <p className="text-sm text-muted">{t.noTeamsYet}</p>;
  const all = value.length === teams.length;
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{t.assignTeams}</legend>
      <p className="-mt-1 text-xs text-muted">{t.assignHint}</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={all} onChange={() => onChange(all ? [] : teams.map((x) => x.id))} /> {t.selectAll}
      </label>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {teams.map((tm) => (
          <label
            key={tm.id}
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-sm ${
              value.includes(tm.id) ? "border-accent bg-accent/5" : "border-border"
            }`}
          >
            <input
              type="checkbox"
              checked={value.includes(tm.id)}
              onChange={(e) => onChange(e.target.checked ? [...value, tm.id] : value.filter((v) => v !== tm.id))}
            />
            <CategoryIcon category={tm.category} size="sm" />
            <span className="truncate">{tm.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ApprovalPicker({ value, onChange, t }: { value: string; onChange: (v: string) => void; t: T }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{t.approval}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={field}>
        <option value="always">{t.approvalAlways}</option>
        <option value="read_only_auto">{t.approvalReadOnly}</option>
      </select>
    </label>
  );
}

/** Tras guardar: OAuth → al servicio; con clave → aviso con el resultado de la prueba. */
function useAfterConnect(lang: Locale, t: T, onDone: DoneProps["onDone"]) {
  const router = useRouter();
  return (r: ConnectResult): string | null => {
    if (!r.ok) return t.errors[r.error];
    if (r.oauth) {
      // Ruta de API (no una página): navegación completa para que el servidor redirija al servicio.
      window.location.assign(new URL(`/api/connectors/oauth/start?id=${r.id}&lang=${lang}`, window.location.origin));
      return null;
    }
    router.refresh();
    const test = r.test;
    onDone(
      !test || test.ok
        ? { tone: "ok", text: test?.ok ? `${t.flash.connected} ${fill(t.tools, { n: test.tools.length })}` : t.flash.saved }
        : { tone: "error", text: `${t.flash.saved} ${errorText(test.error, t)}` },
    );
    return null;
  };
}

function CatalogConnect({ entry, lang, t, teams, manager, github, loginLabel, redirectUrl, onDone, onCancel }: Props & DoneProps & { entry: CatalogEntry }) {
  const [method, setMethod] = useState<AuthKind | undefined>(entry.methods[0]?.kind);
  const [values, setValues] = useState({ token: "", email: "", clientId: "", clientSecret: "" });
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [approval, setApproval] = useState("always");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const after = useAfterConnect(lang, t, onDone);
  const m = entry.methods.find((x) => x.kind === method);
  const set = (k: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!method) return;
    setError(null);
    start(async () => {
      setError(after(await connectCatalogAction({ lang, catalogId: entry.id, method, values, teamIds, approvalMode: approval })));
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <Logo entry={entry} />
        <div className="flex-1">
          <p className="text-sm text-muted">{entry.description[lang]}</p>
          <a href={entry.docsUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-accent hover:underline">
            {t.docs} <ExternalLink aria-hidden className="h-3 w-3" />
          </a>
        </div>
      </div>

      {entry.id === "github" && <GitHubAppPanel lang={lang} t={t} github={github} manager={manager} loginLabel={loginLabel} />}

      {entry.availability === "unavailable" ? (
        <div className="rounded-xl border border-border bg-background p-4 text-sm">
          <p className="font-medium">{t.unavailableTitle}</p>
          <p className="mt-1 text-muted">{entry.note?.[lang]}</p>
        </div>
      ) : !manager ? (
        <p className="text-sm text-muted">{t.errors.forbidden}</p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          {entry.id === "github" && (
            <div className="-mb-1">
              <p className="font-medium">{t.github.mcpTitle}</p>
              <p className="text-sm text-muted">{t.github.mcpBody}</p>
            </div>
          )}
          {entry.methods.length > 1 && (
            <div role="radiogroup" className="flex flex-wrap gap-2">
              {entry.methods.map((x) => (
                <button
                  key={x.kind}
                  type="button"
                  role="radio"
                  aria-checked={method === x.kind}
                  onClick={() => setMethod(x.kind)}
                  className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm ${
                    method === x.kind ? "border-accent bg-accent/5 font-medium" : "border-border text-muted hover:text-foreground"
                  }`}
                >
                  {x.kind === "oauth" ? <LogIn aria-hidden className="h-4 w-4" /> : <KeyRound aria-hidden className="h-4 w-4" />}
                  {fill(t.method[x.kind], { name: entry.name })}
                </button>
              ))}
            </div>
          )}
          {entry.note && entry.availability === "own_app" && <p className="rounded-lg bg-[#fef3c7] px-3 py-2 text-xs text-[#92400e]">{entry.note[lang]}</p>}

          {m?.kind === "oauth" && <p className="text-sm text-muted">{fill(t.methodHint.oauth, { name: entry.name })}</p>}
          {m?.kind === "none" && <p className="text-sm text-muted">{t.methodHint.none}</p>}
          {(m?.kind === "token" || m?.kind === "url_param" || m?.kind === "basic") && (
            <div className="flex flex-col gap-3">
              {m.kind === "basic" && (
                <label className="flex flex-col gap-1 text-sm">
                  {t.email}
                  <input type="email" required value={values.email} onChange={set("email")} className={field} />
                </label>
              )}
              <label className="flex flex-col gap-1 text-sm">
                {m.kind === "token" && m.optional ? t.tokenOptional : t.token}
                <input
                  type="password"
                  autoComplete="off"
                  required={!(m.kind === "token" && m.optional)}
                  value={values.token}
                  onChange={set("token")}
                  placeholder={"placeholder" in m ? m.placeholder : undefined}
                  className={`${field} font-mono`}
                />
              </label>
              <a href={m.helpUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 self-start text-xs text-accent hover:underline">
                {t.getKey} <ExternalLink aria-hidden className="h-3 w-3" />
              </a>
            </div>
          )}
          {m?.kind === "own_app" && (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted">{t.methodHint.own_app}</p>
              <label className="flex flex-col gap-1 text-sm">
                {t.redirectUrl}
                <input readOnly value={redirectUrl} onFocus={(e) => e.target.select()} className={`${field} font-mono text-xs`} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t.clientId}
                <input required value={values.clientId} onChange={set("clientId")} className={`${field} font-mono`} />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t.clientSecret}
                <input type="password" autoComplete="off" value={values.clientSecret} onChange={set("clientSecret")} className={`${field} font-mono`} />
              </label>
              <a href={m.helpUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 self-start text-xs text-accent hover:underline">
                {entry.name} <ExternalLink aria-hidden className="h-3 w-3" />
              </a>
            </div>
          )}

          <TeamPicker teams={teams} value={teamIds} onChange={setTeamIds} t={t} />
          <ApprovalPicker value={approval} onChange={setApproval} t={t} />
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCancel} className="rounded-md border border-border px-4 py-2 text-sm hover:bg-background">
              {t.cancel}
            </button>
            <button type="submit" disabled={pending} className="flex items-center gap-2 rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60">
              {pending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              {pending ? t.connecting : m?.kind === "oauth" || m?.kind === "own_app" ? fill(t.method.oauth, { name: entry.name }) : t.connect}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function CustomConnect({ lang, t, teams, manager, onDone, onCancel }: Props & DoneProps) {
  const [v, setV] = useState({ name: "", url: "", headerName: "", headerValue: "", oauth: false });
  const [teamIds, setTeamIds] = useState<string[]>([]);
  const [approval, setApproval] = useState("always");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const after = useAfterConnect(lang, t, onDone);
  if (!manager) return <p className="text-sm text-muted">{t.errors.forbidden}</p>;
  const set = (k: "name" | "url" | "headerName" | "headerValue") => (e: React.ChangeEvent<HTMLInputElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => setError(after(await connectCustomAction({ lang, ...v, teamIds, approvalMode: approval }))));
      }}
      className="flex flex-col gap-4"
    >
      <p className="text-sm text-muted">{t.customHint}</p>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <label className="flex flex-col gap-1 text-sm">
          {t.name}
          <input required maxLength={40} value={v.name} onChange={set("name")} className={field} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t.url}
          <input required type="url" placeholder="https://…/mcp" value={v.url} onChange={set("url")} className={`${field} font-mono`} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.oauth} onChange={(e) => setV((x) => ({ ...x, oauth: e.target.checked }))} /> {t.customOauth}
      </label>
      {!v.oauth && (
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <label className="flex flex-col gap-1 text-sm">
            {t.headerName}
            <input placeholder="Authorization" value={v.headerName} onChange={set("headerName")} className={`${field} font-mono`} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t.headerValue}
            <input type="password" autoComplete="off" value={v.headerValue} onChange={set("headerValue")} className={`${field} font-mono`} />
          </label>
        </div>
      )}
      <TeamPicker teams={teams} value={teamIds} onChange={setTeamIds} t={t} />
      <ApprovalPicker value={approval} onChange={setApproval} t={t} />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-md border border-border px-4 py-2 text-sm hover:bg-background">
          {t.cancel}
        </button>
        <button type="submit" disabled={pending} className="flex items-center gap-2 rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60">
          {pending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
          {pending ? t.connecting : t.connect}
        </button>
      </div>
    </form>
  );
}

function EditTeams({ connector, lang, t, teams, onDone, onCancel }: Props & DoneProps & { connector: Connector }) {
  const router = useRouter();
  const [teamIds, setTeamIds] = useState(connector.teamIds);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-4">
      <TeamPicker teams={teams} value={teamIds} onChange={setTeamIds} t={t} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-md border border-border px-4 py-2 text-sm hover:bg-background">
          {t.cancel}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const ok = await setConnectorTeamsAction({ lang, id: connector.id, teamIds });
              router.refresh();
              onDone(ok ? { tone: "ok", text: t.flash.teamsSaved } : { tone: "error", text: t.errors.generic });
            })
          }
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60"
        >
          {t.save}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------
// GitHub App
// ---------------------------------------------------------------------------------------------------------

function GitHubAppPanel({ lang, t, github, manager, loginLabel }: { lang: Locale; t: T; github: GitHubState; manager: boolean; loginLabel: string }) {
  const router = useRouter();
  const [org, setOrg] = useState("");
  const [, start] = useTransition();
  const g = t.github;
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4">
      <div>
        <p className="font-medium">{g.appTitle}</p>
        <p className="text-sm text-muted">{g.appBody}</p>
      </div>
      {!github.configured ? (
        github.canCreate && manager ? (
          <form method="post" action={manifestTarget(github.state, org)} className="flex flex-col gap-3">
            <input type="hidden" name="manifest" value={github.manifest} />
            <p className="text-sm">{g.notConfigured}</p>
            <label className="flex flex-col gap-1 text-sm">
              {g.githubOrg}
              <input value={org} onChange={(e) => setOrg(e.target.value)} placeholder="mi-empresa" className={field} />
              <span className="text-xs text-muted">{g.githubOrgHint}</span>
            </label>
            <p className="text-xs text-muted">{g.createHint}</p>
            <button type="submit" className="flex items-center justify-center gap-2 self-start rounded-md bg-[#24292f] px-4 py-2 text-sm font-medium text-white hover:bg-[#32383f]">
              {g.create}
            </button>
          </form>
        ) : (
          <p className="text-sm text-muted">{manager ? g.cannotCreate : g.notConfigured}</p>
        )
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <p className="flex flex-wrap items-center gap-2">
            <Badge tone="ok">{g.configured}</Badge>
            <span className="text-muted">
              {github.slug} · {github.source === "env" ? g.fromEnv : g.stored}
            </span>
            <a href={github.htmlUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-accent hover:underline">
              {g.manage} <ExternalLink aria-hidden className="h-3 w-3" />
            </a>
          </p>
          {github.needsRestart && <p className="rounded-lg bg-[#fef3c7] px-3 py-2 text-xs text-[#92400e]">{g.restart}</p>}
          <div>
            <p className="mb-1 text-xs font-medium text-muted uppercase">{g.installs}</p>
            {github.installations.length === 0 ? (
              <p className="text-muted">{g.noInstalls}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {github.installations.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-2">
                    <strong>{i.login}</strong>
                    {manager && (
                      <button
                        type="button"
                        onClick={() =>
                          confirm(g.disconnectConfirm) &&
                          start(async () => {
                            await disconnectGitHubInstallAction({ lang, installationId: i.id });
                            router.refresh();
                          })
                        }
                        className="text-xs text-danger hover:underline"
                      >
                        {g.disconnect}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {manager && (
            <form action={installGitHubAction}>
              <input type="hidden" name="lang" value={lang} />
              <button type="submit" className="rounded-md bg-[#24292f] px-4 py-2 text-sm font-medium text-white hover:bg-[#32383f]">
                {g.install}
              </button>
            </form>
          )}
          {!github.userLinked && !github.needsRestart && (
            <div className="flex max-w-xs flex-col gap-2">
              <p className="text-xs text-muted">{g.linkAccount}</p>
              <GitHubLoginButton label={loginLabel} callbackURL={`/${lang}/office/connectors?github=1`} mode="link" />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
