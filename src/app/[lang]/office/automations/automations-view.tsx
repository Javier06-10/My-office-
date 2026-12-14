"use client";

import { Bell, Clock, Pause, Play, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { CRON_PRESETS } from "@/lib/automation/cron";
import { WEBHOOK_EVENTS, WEBHOOK_KINDS, type WebhookEventType, type WebhookKind } from "@/lib/automation/webhook-types";
import {
  createScheduleAction,
  createWebhookAction,
  deleteScheduleAction,
  deleteWebhookAction,
  testWebhookAction,
  toggleScheduleAction,
  toggleWebhookAction,
  type ScheduleFormState,
  type WebhookFormState,
} from "./actions";

type ScheduleItem = {
  id: string;
  teamId: string;
  teamName: string;
  title: string;
  brief: string;
  cron: string;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string;
  lastTaskId: string | null;
};

type WebhookItem = {
  id: string;
  name: string;
  url: string;
  kind: string;
  events: string[];
  enabled: boolean;
  lastError: string | null;
  lastSentAt: string | null;
};

const initialSchedule: ScheduleFormState = { status: "idle" };
const initialWebhook: WebhookFormState = { status: "idle" };

export function AutomationsView({
  lang,
  canEdit,
  teams,
  schedules,
  webhooks,
  t,
}: {
  lang: Locale;
  canEdit: boolean;
  teams: { id: string; name: string }[];
  schedules: ScheduleItem[];
  webhooks: WebhookItem[];
  t: Dictionary["automations"];
}) {
  const [cronValue, setCronValue] = useState("0 9 * * 1-5");
  const [kind, setKind] = useState<WebhookKind>("slack");
  const [schedState, schedAction, schedPending] = useActionState(createScheduleAction, initialSchedule);
  const [hookState, hookAction, hookPending] = useActionState(createWebhookAction, initialWebhook);
  const [testResult, setTestResult] = useState<Record<string, "ok" | "fail">>({});
  const [testing, startTesting] = useTransition();

  const fmtDate = (iso: string) =>
    new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es-ES", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(new Date(iso)) + " UTC";

  const field = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent";

  return (
    <div className="flex flex-col gap-8">
      {!canEdit && <p className="text-sm text-muted">{t.readOnly}</p>}

      {/* Tareas programadas (Cron) */}
      <section className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6">
        <div className="flex items-center gap-2">
          <Clock aria-hidden className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-semibold">{t.schedulesTitle}</h2>
        </div>

        {canEdit &&
          (teams.length === 0 ? (
            <p className="text-sm text-muted">{t.noTeams}</p>
          ) : (
            <form action={schedAction} className="grid gap-3 rounded-lg border border-border/80 bg-background p-4">
              <input type="hidden" name="lang" value={lang} />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm font-medium">
                  {t.team}
                  <select name="teamId" required className={field}>
                    {teams.map((tm) => (
                      <option key={tm.id} value={tm.id}>
                        {tm.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm font-medium">
                  {t.taskTitle}
                  <input name="title" required maxLength={120} placeholder={t.taskTitlePlaceholder} className={field} />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t.brief}
                <textarea name="brief" required rows={2} maxLength={10_000} placeholder={t.briefPlaceholder} className={field} />
              </label>
              <div className="flex flex-col gap-2">
                <label className="flex flex-col gap-1 text-sm font-medium">
                  {t.cron}
                  <input
                    name="cron"
                    required
                    value={cronValue}
                    onChange={(e) => setCronValue(e.target.value)}
                    className={`${field} font-mono`}
                  />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {CRON_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setCronValue(p.cron)}
                      className="rounded-full border border-border bg-surface px-2.5 py-1 text-xs text-muted hover:text-foreground"
                    >
                      {t.presets[p.id as keyof typeof t.presets]}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted">{t.cronHint}</p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={schedPending}
                  className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60"
                >
                  {t.addSchedule}
                </button>
                {schedState.status === "saved" && <span className="text-sm text-accent">{t.saved}</span>}
                {schedState.status === "invalid_cron" && <span className="text-sm text-danger">{t.errorCron}</span>}
                {(schedState.status === "error" || schedState.status === "forbidden") && (
                  <span className="text-sm text-danger">{t.errorGeneric}</span>
                )}
              </div>
            </form>
          ))}

        {schedules.length === 0 ? (
          <p className="text-sm text-muted">{t.schedulesEmpty}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {schedules.map((s) => (
              <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border/80 bg-background p-4">
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{s.title}</span>
                    <span className="rounded-full bg-surface px-2 py-0.5 text-xs text-muted">{s.teamName}</span>
                    <code className="rounded bg-surface px-2 py-0.5 font-mono text-xs">{s.cron}</code>
                    <span className={`text-xs font-medium ${s.enabled ? "text-accent" : "text-muted"}`}>
                      {s.enabled ? t.active : t.paused}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-sm text-muted">{s.brief}</p>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
                    <span>
                      {t.nextRun}: {fmtDate(s.nextRunAt)}
                    </span>
                    {s.lastRunAt && (
                      <span>
                        {t.lastRun}: {fmtDate(s.lastRunAt)}
                      </span>
                    )}
                    {s.lastTaskId && (
                      <Link href={`/${lang}/office/teams/${s.teamId}/tasks/${s.lastTaskId}`} className="text-accent underline">
                        {t.viewLastTask}
                      </Link>
                    )}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    <form action={toggleScheduleAction}>
                      <input type="hidden" name="lang" value={lang} />
                      <input type="hidden" name="id" value={s.id} />
                      <input type="hidden" name="enabled" value={s.enabled ? "false" : "true"} />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-surface"
                      >
                        {s.enabled ? <Pause aria-hidden className="h-3.5 w-3.5" /> : <Play aria-hidden className="h-3.5 w-3.5" />}
                        {s.enabled ? t.pause : t.resume}
                      </button>
                    </form>
                    <form action={deleteScheduleAction}>
                      <input type="hidden" name="lang" value={lang} />
                      <input type="hidden" name="id" value={s.id} />
                      <button
                        type="submit"
                        aria-label={t.remove}
                        className="rounded-md border border-border p-1.5 text-danger hover:bg-surface"
                      >
                        <Trash2 aria-hidden className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Webhooks de notificación */}
      <section className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6">
        <div className="flex items-center gap-2">
          <Bell aria-hidden className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-semibold">{t.webhooksTitle}</h2>
        </div>

        {canEdit && (
          <form action={hookAction} className="grid gap-3 rounded-lg border border-border/80 bg-background p-4">
            <input type="hidden" name="lang" value={lang} />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t.webhookName}
                <input name="name" required maxLength={80} placeholder={t.webhookNamePlaceholder} className={field} />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t.webhookKind}
                <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as WebhookKind)} className={field}>
                  {WEBHOOK_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t.kinds[k]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t.webhookUrl}
              <input name="url" type="url" required placeholder={t.webhookUrlPlaceholder} className={`${field} font-mono`} />
            </label>
            {kind === "generic" && (
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t.webhookSecret}
                <input name="secret" type="password" autoComplete="off" className={`${field} font-mono`} />
              </label>
            )}
            <fieldset className="flex flex-col gap-1.5">
              <legend className="text-sm font-medium">{t.webhookEvents}</legend>
              <div className="flex flex-wrap gap-4">
                {WEBHOOK_EVENTS.map((ev: WebhookEventType) => (
                  <label key={ev} className="inline-flex items-center gap-2 text-sm">
                    <input type="checkbox" name="events" value={ev} defaultChecked />
                    {t.events[ev]}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={hookPending}
                className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60"
              >
                {t.addWebhook}
              </button>
              {hookState.status === "saved" && <span className="text-sm text-accent">{t.saved}</span>}
              {hookState.status === "invalid_url" && <span className="text-sm text-danger">{t.errorUrl}</span>}
              {(hookState.status === "error" || hookState.status === "forbidden") && (
                <span className="text-sm text-danger">{t.errorGeneric}</span>
              )}
            </div>
          </form>
        )}

        {webhooks.length === 0 ? (
          <p className="text-sm text-muted">{t.webhooksEmpty}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {webhooks.map((w) => (
              <li key={w.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border/80 bg-background p-4">
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{w.name}</span>
                    <span className="rounded-full bg-surface px-2 py-0.5 text-xs text-muted">
                      {t.kinds[(w.kind in t.kinds ? w.kind : "generic") as WebhookKind]}
                    </span>
                    <span className={`text-xs font-medium ${w.enabled ? "text-accent" : "text-muted"}`}>
                      {w.enabled ? t.active : t.paused}
                    </span>
                  </div>
                  <p className="break-all font-mono text-xs text-muted">{w.url}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {w.events.map((ev) => (
                      <span key={ev} className="rounded border border-border px-2 py-0.5 text-xs text-muted">
                        {t.events[ev as WebhookEventType] ?? ev}
                      </span>
                    ))}
                  </div>
                  {w.lastSentAt && (
                    <p className="text-xs text-muted">
                      {t.lastSent}: {fmtDate(w.lastSentAt)}
                    </p>
                  )}
                  {w.lastError && (
                    <p className="text-xs text-danger">
                      {t.lastError}: {w.lastError}
                    </p>
                  )}
                  {testResult[w.id] === "ok" && <p className="text-xs text-accent">{t.testOk}</p>}
                  {testResult[w.id] === "fail" && <p className="text-xs text-danger">{t.testFail}</p>}
                </div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={testing}
                      onClick={() =>
                        startTesting(async () => {
                          const ok = await testWebhookAction({ lang, id: w.id });
                          setTestResult((prev) => ({ ...prev, [w.id]: ok ? "ok" : "fail" }));
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-surface disabled:opacity-60"
                    >
                      <Send aria-hidden className="h-3.5 w-3.5" />
                      {t.testWebhook}
                    </button>
                    <form action={toggleWebhookAction}>
                      <input type="hidden" name="lang" value={lang} />
                      <input type="hidden" name="id" value={w.id} />
                      <input type="hidden" name="enabled" value={w.enabled ? "false" : "true"} />
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-surface"
                      >
                        {w.enabled ? <Pause aria-hidden className="h-3.5 w-3.5" /> : <Play aria-hidden className="h-3.5 w-3.5" />}
                        {w.enabled ? t.pause : t.resume}
                      </button>
                    </form>
                    <form action={deleteWebhookAction}>
                      <input type="hidden" name="lang" value={lang} />
                      <input type="hidden" name="id" value={w.id} />
                      <button
                        type="submit"
                        aria-label={t.remove}
                        className="rounded-md border border-border p-1.5 text-danger hover:bg-surface"
                      >
                        <Trash2 aria-hidden className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
