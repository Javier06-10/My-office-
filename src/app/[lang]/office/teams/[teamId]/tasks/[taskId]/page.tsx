import { ArrowLeft, RotateCcw } from "lucide-react";
import type { UIMessage } from "ai";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { OfficeHeader } from "@/components/office-header";
import { StatusBadge } from "@/components/status-badge";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { listAgents } from "@/lib/agents";
import { isTerminal, type StepStatus, type TaskStatus } from "@/lib/office/events";
import { getTask, getTeam, taskDirection, taskSteps, teamMembers } from "@/lib/office/teams";
import { canManage } from "@/lib/org-context";
import { requireOrg } from "@/lib/session";
import { approvePlanAction, cancelTaskAction, openPullRequestAction, retryTaskAction } from "../../../actions";
import { ChangesView } from "@/components/changes-view";
import { TaskFiles } from "@/components/task-files";
import { extractCodeFiles } from "@/lib/workspace/preview";
import { taskChanges } from "@/lib/workspace";
import { AttentionPanel, DirectionPanel } from "./direction-panel";
import { LiveActivity, StepApprovals } from "./live";
import { PlanEditor } from "./plan-editor";

export default async function TaskPage({ params, searchParams }: PageProps<"/[lang]/office/teams/[teamId]/tasks/[taskId]">) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-6 py-10">
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Content lang={lang} dict={dict} params={params} searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function Content({
  lang,
  dict,
  params,
  searchParams,
}: {
  lang: Locale;
  dict: Dictionary;
  params: Promise<{ teamId: string; taskId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { teamId, taskId } = await params;
  const ctx = await requireOrg(lang);
  const task = await getTask(ctx.organizationId, taskId);
  if (!task || task.teamId !== teamId) notFound();
  const [steps, agents, team, members, changes, direction, parent, q] = await Promise.all([
    taskSteps(task.id),
    listAgents(ctx.organizationId),
    getTeam(ctx.organizationId, teamId),
    teamMembers(ctx.organizationId, teamId),
    taskChanges(task.id),
    taskDirection(task),
    task.parentTaskId ? getTask(ctx.organizationId, task.parentTaskId) : null,
    searchParams,
  ]);
  const prError = typeof q.prError === "string" && q.prError in dict.changes.prErrors ? (q.prError as keyof Dictionary["changes"]["prErrors"]) : null;
  const agentNames = Object.fromEntries(agents.map((a) => [a.id, a.name]));
  // Archivos para la vista previa: los del espacio de trabajo o, si no hay, el código de las respuestas.
  const workspaceFiles = changes.filter((c) => c.content !== null).map((c) => ({ path: c.path, content: c.content! }));
  const files = workspaceFiles.length
    ? workspaceFiles
    : extractCodeFiles([...steps.map((s) => s.output ?? ""), task.result ?? ""]);
  const t = dict.task;
  const status = task.status as TaskStatus;
  const hidden = (
    <>
      <input type="hidden" name="lang" value={lang} />
      <input type="hidden" name="teamId" value={teamId} />
      <input type="hidden" name="taskId" value={task.id} />
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href={`/${lang}/office/teams/${teamId}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
            <ArrowLeft aria-hidden className="h-4 w-4" /> {t.back}
          </Link>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">{task.title}</h1>
          {parent && (
            <p className="mt-1 text-sm text-muted">
              {dict.direction.partOf}{" "}
              <Link href={`/${lang}/office/teams/${parent.teamId}/tasks/${parent.id}`} className="underline">
                {parent.title}
              </Link>
            </p>
          )}
        </div>
        <div className="flex items-center gap-3">
          <StatusBadge status={status} label={t.status[status] ?? status} />
          {!isTerminal(status) && (
            <form action={cancelTaskAction}>
              {hidden}
              <ConfirmSubmit message={t.cancelConfirm} className="text-sm text-danger hover:underline">
                {t.cancel}
              </ConfirmSubmit>
            </form>
          )}
        </div>
      </div>

      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="mb-1 text-sm font-medium">{t.brief}</h2>
        <p className="whitespace-pre-wrap text-sm">{task.brief}</p>
      </section>

      {status === "queued" && <p className="text-sm text-muted">{task.dependsOnTaskIds.length > 0 ? dict.direction.queuedAfter : dict.direction.queuedHint}</p>}
      {status === "needs_attention" && <AttentionPanel lang={lang} teamId={teamId} task={task} canRaiseBudget={canManage(ctx)} t={dict.direction} />}
      <DirectionPanel lang={lang} data={direction} t={dict.direction} statusLabels={t.status} />
      {status === "planning" && <p className="text-sm text-muted">{t.planningHint}</p>}
      {status === "failed" && (
        <section className="flex flex-col gap-3 rounded-xl border border-danger/40 bg-surface p-4">
          {task.error && (
            <p role="alert" className="text-sm text-danger">
              {t.error}: {task.error}
            </p>
          )}
          {steps.some((s) => s.status === "failed" || s.status === "pending") && (
            <form action={retryTaskAction} className="flex flex-col gap-2">
              {hidden}
              <label className="text-xs font-medium text-muted">{t.retryTitle}</label>
              <textarea
                name="note"
                rows={2}
                maxLength={1500}
                placeholder={t.retryNotePlaceholder}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
              <div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground"
                >
                  <RotateCcw aria-hidden className="h-4 w-4" />
                  {t.retryButton}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {steps.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted">{t.plan}</h2>
          {status === "awaiting_plan_approval" && <p className="text-sm">{t.approvalHint}</p>}
          <ol className="flex flex-col gap-3">
            {steps.map((s, i) => {
              const st = s.status as StepStatus;
              const msgs = (s.messages ?? []) as UIMessage[];
              return (
                <li key={s.id} className="rounded-xl border border-border bg-surface p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {i + 1}. {s.title}
                      <span className="ml-2 text-sm font-normal text-muted">{agentNames[s.agentId ?? ""] ?? "—"}</span>
                    </span>
                    <StatusBadge status={st} label={t.stepStatus[st] ?? st} />
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-muted">{s.instructions}</p>
                  {st === "awaiting_approval" && msgs.length > 0 && (
                    <div className="mt-3">
                      <p className="text-sm">{t.toolApprovalHint}</p>
                      <StepApprovals stepId={s.id} message={msgs[msgs.length - 1]} t={dict.chat.tools} />
                    </div>
                  )}
                  {s.output && (
                    <details className="mt-3" open={st === "completed" && i === steps.length - 1}>
                      <summary className="cursor-pointer text-sm">{t.output}</summary>
                      <p className="mt-2 whitespace-pre-wrap text-sm">{s.output}</p>
                    </details>
                  )}
                </li>
              );
            })}
          </ol>
          {status === "awaiting_plan_approval" && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <form action={approvePlanAction}>
                  {hidden}
                  <button type="submit" className="rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground">
                    {t.approvePlan}
                  </button>
                </form>
                <PlanEditor
                  lang={lang}
                  teamId={teamId}
                  taskId={task.id}
                  initialSteps={steps.map((s) => ({ id: s.id, title: s.title, instructions: s.instructions, agentId: s.agentId }))}
                  members={members.map((m) => ({ agentId: m.agentId, name: m.name, role: m.role }))}
                  t={t}
                />
              </div>
            </div>
          )}
        </section>
      )}

      {files.length > 0 && <TaskFiles files={files} source={workspaceFiles.length ? "workspace" : "answers"} t={dict.files} />}

      {task.result && (
        <section className="rounded-xl border border-accent bg-surface p-4">
          <h2 className="mb-2 text-sm font-medium">{t.result}</h2>
          <p className="whitespace-pre-wrap text-sm">{task.result}</p>
        </section>
      )}

      {team?.workspace && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium uppercase tracking-wide text-muted">{dict.changes.title}</h2>
          <ChangesView changes={changes} t={dict.changes} />
          {task.prUrl ? (
            <p className="text-sm">
              {dict.changes.prOpened}:{" "}
              <a href={task.prUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline">
                {task.prUrl}
              </a>
            </p>
          ) : status === "completed" && changes.length > 0 ? (
            team.repoFullName ? (
              <form action={openPullRequestAction} className="flex flex-col gap-2">
                {hidden}
                <p className="text-xs text-muted">
                  {dict.changes.openPrHint} <code className="font-mono">{team.repoFullName}</code> ({team.baseBranch ?? "main"}).
                </p>
                <div>
                  <button type="submit" className="rounded-md bg-accent px-4 py-2 font-medium text-accent-foreground">
                    {dict.changes.openPr}
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-muted">{dict.changes.noRepo}</p>
            )
          ) : null}
          {prError && (
            <p role="alert" className="text-sm text-danger">
              {dict.changes.prErrors[prError]}
            </p>
          )}
        </section>
      )}

      <LiveActivity taskId={task.id} active={!isTerminal(status)} agentNames={agentNames} t={t} decisions={dict.direction.actions} />
    </div>
  );
}
