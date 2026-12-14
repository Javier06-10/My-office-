"use client";

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { MAX_PLAN_STEPS } from "@/lib/office/plan";
import { saveTaskPlanAction } from "../../../actions";

type EditableStep = {
  key: string;
  title: string;
  instructions: string;
  agentId: string;
};

type MemberOption = { agentId: string; name: string; role: string };

/**
 * Editor de pasos del plan antes de aprobarlo: permite cambiar título, agente, instrucciones, orden y
 * añadir/quitar pasos (hasta MAX_PLAN_STEPS), con guardado directo o "Guardar y aprobar".
 */
export function PlanEditor({
  lang,
  teamId,
  taskId,
  initialSteps,
  members,
  t,
}: {
  lang: string;
  teamId: string;
  taskId: string;
  initialSteps: { id: string; title: string; instructions: string; agentId: string | null }[];
  members: MemberOption[];
  t: Dictionary["task"];
}) {
  const defaultAgent = members[0]?.agentId ?? "";
  const [open, setOpen] = useState(false);
  const [steps, setSteps] = useState<EditableStep[]>(() =>
    initialSteps.map((s) => ({
      key: s.id,
      title: s.title,
      instructions: s.instructions,
      agentId: s.agentId && members.some((m) => m.agentId === s.agentId) ? s.agentId : defaultAgent,
    })),
  );
  const [feedback, setFeedback] = useState<"idle" | "saved" | "error">("idle");
  const [pending, startTransition] = useTransition();

  if (members.length === 0) return null;

  const update = (idx: number, patch: Partial<EditableStep>) => {
    setFeedback("idle");
    setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const move = (idx: number, dir: -1 | 1) => {
    const to = idx + dir;
    if (to < 0 || to >= steps.length) return;
    setFeedback("idle");
    setSteps((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const remove = (idx: number) => {
    if (steps.length <= 1) return;
    setFeedback("idle");
    setSteps((prev) => prev.filter((_, i) => i !== idx));
  };

  const add = () => {
    if (steps.length >= MAX_PLAN_STEPS) return;
    setFeedback("idle");
    setSteps((prev) => [
      ...prev,
      { key: `new-${Date.now()}-${prev.length}`, title: "", instructions: "", agentId: defaultAgent },
    ]);
  };

  const submit = (approve: boolean) => {
    startTransition(async () => {
      const res = await saveTaskPlanAction({
        lang,
        teamId,
        taskId,
        approve,
        steps: steps.map(({ title, instructions, agentId }) => ({ title, instructions, agentId })),
      });
      if (res === "ok") {
        setFeedback("saved");
        if (approve) setOpen(false);
      } else {
        setFeedback("error");
      }
    });
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium hover:bg-background"
      >
        <Pencil aria-hidden className="h-4 w-4" />
        {t.editPlan}
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t.editPlan}</h3>
        {steps.length < MAX_PLAN_STEPS && (
          <button
            type="button"
            onClick={add}
            className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-background"
          >
            <Plus aria-hidden className="h-3.5 w-3.5" />
            {t.addStep}
          </button>
        )}
      </div>

      <ol className="flex flex-col gap-3">
        {steps.map((s, idx) => (
          <li key={s.key} className="flex flex-col gap-2 rounded-lg border border-border/80 bg-background p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-muted">#{idx + 1}</span>
              <input
                type="text"
                value={s.title}
                onChange={(e) => update(idx, { title: e.target.value })}
                placeholder={t.stepTitle}
                aria-label={t.stepTitle}
                maxLength={120}
                className="min-w-44 flex-1 rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
              />
              <select
                value={s.agentId}
                onChange={(e) => update(idx, { agentId: e.target.value })}
                aria-label={t.stepAgent}
                className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
              >
                {members.map((m) => (
                  <option key={m.agentId} value={m.agentId}>
                    {m.name}
                    {m.role ? ` (${m.role})` : ""}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => move(idx, -1)}
                  disabled={idx === 0}
                  aria-label={t.moveUp}
                  className="rounded border border-border p-1 text-muted hover:text-foreground disabled:opacity-40"
                >
                  <ArrowUp aria-hidden className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => move(idx, 1)}
                  disabled={idx === steps.length - 1}
                  aria-label={t.moveDown}
                  className="rounded border border-border p-1 text-muted hover:text-foreground disabled:opacity-40"
                >
                  <ArrowDown aria-hidden className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => remove(idx)}
                  disabled={steps.length <= 1}
                  aria-label={t.removeStep}
                  className="rounded border border-border p-1 text-danger hover:bg-surface disabled:opacity-40"
                >
                  <Trash2 aria-hidden className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <textarea
              value={s.instructions}
              onChange={(e) => update(idx, { instructions: e.target.value })}
              placeholder={t.stepInstructions}
              aria-label={t.stepInstructions}
              rows={2}
              maxLength={4000}
              className="w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm"
            />
          </li>
        ))}
      </ol>

      {feedback === "error" && (
        <p role="alert" className="text-sm text-danger">
          {t.planSaveError}
        </p>
      )}
      {feedback === "saved" && <p className="text-sm text-accent">{t.planSaved}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => submit(true)}
          className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60"
        >
          {t.saveAndApprove}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => submit(false)}
          className="rounded-md border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-surface disabled:opacity-60"
        >
          {t.savePlan}
        </button>
      </div>
    </div>
  );
}
