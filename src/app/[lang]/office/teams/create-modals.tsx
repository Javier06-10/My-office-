"use client";

import { ChevronRight, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CategoryIcon } from "@/components/category-icon";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { TEAM_CATEGORIES, type TeamCategory } from "@/lib/office/categories";
import type { ProviderId } from "@/lib/providers/catalog";
import { createDepartmentAction, createTeamAction, type FormState } from "./actions";
import { ProgrammingTemplateForm } from "./code-forms";
import { field, primaryButton, StatusLine } from "./forms";

type Department = { id: string; name: string; color: string };

/** Colores sugeridos para un departamento nuevo (pasteles legibles en la oficina). */
const SWATCHES = ["#dbeafe", "#dcfce7", "#fce7f3", "#ede9fe", "#fef3c7", "#ffedd5", "#ccfbf1", "#e2e8f0"];

/**
 * Modales de creación, abiertos por la URL: `?new=team` (con `&department=<id>` para fijarlo) o
 * `?new=department`. Así se pueden abrir desde cualquier página con un enlace y se cierran quitando el parámetro.
 */
export function CreateModals({
  lang,
  dict,
  departments,
  providers,
}: {
  lang: Locale;
  dict: Dictionary;
  departments: Department[];
  providers: ProviderId[];
}) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const kind = params.get("new");
  const close = () => router.replace(pathname, { scroll: false });

  if (kind === "team") {
    return (
      <Modal title={dict.create.teamTitle} subtitle={dict.create.teamSubtitle} onClose={close} t={dict.create}>
        <TeamCreateForm lang={lang} dict={dict} departments={departments} preset={params.get("department")} onCancel={close} />
      </Modal>
    );
  }
  if (kind === "department") {
    return (
      <Modal title={dict.create.deptTitle} subtitle={dict.create.deptSubtitle} onClose={close} t={dict.create}>
        <DepartmentCreateForm
          lang={lang}
          dict={dict}
          providers={providers}
          onCancel={close}
          onDone={() => {
            close();
            router.refresh();
          }}
        />
      </Modal>
    );
  }
  return null;
}

/** Diálogo nativo (<dialog>): foco atrapado, Escape y fondo oscurecido sin librerías. */
function Modal({
  title,
  subtitle,
  onClose,
  children,
  t,
}: {
  title: string;
  subtitle: string;
  onClose: () => void;
  children: ReactNode;
  t: Dictionary["create"];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close();
      }}
      className="m-auto w-[min(40rem,calc(100vw-2rem))] rounded-2xl border border-border bg-surface p-0 text-foreground shadow-2xl backdrop:bg-black/40 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex max-h-[85vh] flex-col">
        <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div>
            <OrgPath steps={t.orgPath} />
            <h2 id={titleId} className="mt-1 text-xl font-semibold tracking-tight">
              {title}
            </h2>
            <p className="mt-0.5 text-sm text-muted">{subtitle}</p>
          </div>
          <button type="button" onClick={() => ref.current?.close()} aria-label={t.close} className="rounded-md p-1 text-muted hover:bg-background hover:text-foreground">
            <X aria-hidden className="h-5 w-5" />
          </button>
        </header>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </dialog>
  );
}

/** "Empresa › Departamento › Equipo › Agentes": recuerda dónde encaja lo que se crea en el organigrama. */
function OrgPath({ steps }: { steps: string[] }) {
  return (
    <ol className="flex flex-wrap items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-muted">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-1">
          {i > 0 && <ChevronRight aria-hidden className="h-3 w-3" />}
          {s}
        </li>
      ))}
    </ol>
  );
}

function Footer({ cancel, submit, pending, onCancel }: { cancel: string; submit: string; pending: boolean; onCancel: () => void }) {
  return (
    <div className="flex justify-end gap-2 border-t border-border pt-4">
      <button type="button" onClick={onCancel} className="rounded-md border border-border px-4 py-2 text-sm hover:bg-background">
        {cancel}
      </button>
      <button type="submit" disabled={pending} className={primaryButton}>
        {submit}
      </button>
    </div>
  );
}

function TeamCreateForm({
  lang,
  dict,
  departments,
  preset,
  onCancel,
}: {
  lang: Locale;
  dict: Dictionary;
  departments: Department[];
  preset: string | null;
  onCancel: () => void;
}) {
  const t = dict.create;
  const [state, action, pending] = useActionState(createTeamAction, { status: "idle" } as FormState);
  const [category, setCategory] = useState<TeamCategory | null>(null);
  const initialDept = preset && departments.some((d) => d.id === preset) ? preset : (departments[0]?.id ?? "new");
  const [dept, setDept] = useState(initialDept);
  const [newName, setNewName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  // El departamento nuevo propone el nombre del área, mientras el usuario no lo cambie.
  const suggested = category ? dict.teamCategories[category] : "";

  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="lang" value={lang} />
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t.teamName}
        <input name="name" required maxLength={60} autoFocus placeholder={t.teamNamePlaceholder} className={`${field} font-normal`} />
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t.area}</legend>
        <p className="-mt-1 text-xs text-muted">{t.areaHint}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {TEAM_CATEGORIES.map((c) => (
            <label
              key={c}
              className={`flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
                category === c ? "border-accent bg-accent/5 font-medium" : "border-border hover:bg-background"
              }`}
            >
              <input type="radio" name="category" value={c} required checked={category === c} onChange={() => setCategory(c)} className="sr-only" />
              <CategoryIcon category={c} size="sm" />
              <span className="truncate">{dict.teamCategories[c]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="team-department" className="text-sm font-medium">
          {t.department}
        </label>
        <p className="-mt-1 text-xs text-muted">{t.departmentHint}</p>
        <select id="team-department" name="departmentId" value={dept} onChange={(e) => setDept(e.target.value)} className={field}>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
          <option value="new">{t.newDepartmentOption}</option>
        </select>
        {dept === "new" && (
          <label className="mt-1 flex flex-col gap-1 rounded-lg bg-background p-3 text-xs text-muted">
            {t.newDepartmentName}
            <input
              name="newDepartment"
              required
              maxLength={60}
              value={nameTouched ? newName : suggested}
              onChange={(e) => {
                setNameTouched(true);
                setNewName(e.target.value);
              }}
              placeholder={t.deptNamePlaceholder}
              className={`${field} text-sm text-foreground`}
            />
          </label>
        )}
      </div>

      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t.description}
        <textarea name="description" rows={2} maxLength={300} placeholder={t.descriptionPlaceholder} className={`${field} font-normal`} />
      </label>

      <StatusLine state={state} t={dict.teams} />
      <Footer cancel={t.cancel} submit={pending ? t.creating : t.createTeam} pending={pending} onCancel={onCancel} />
    </form>
  );
}

function DepartmentCreateForm({
  lang,
  dict,
  providers,
  onCancel,
  onDone,
}: {
  lang: Locale;
  dict: Dictionary;
  providers: ProviderId[];
  onCancel: () => void;
  onDone: () => void;
}) {
  const t = dict.create;
  const [state, action, pending] = useActionState(createDepartmentAction, { status: "idle" } as FormState);
  const [color, setColor] = useState(SWATCHES[0]);
  const [name, setName] = useState("");
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    if (state.status === "saved") done.current();
  }, [state]);

  return (
    <div className="flex flex-col gap-5">
      <form action={action} className="flex flex-col gap-5">
        <input type="hidden" name="lang" value={lang} />
        <input type="hidden" name="color" value={color} />
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t.deptName}
          <input
            name="name"
            required
            maxLength={60}
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.deptNamePlaceholder}
            className={`${field} font-normal`}
          />
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">{t.color}</legend>
          <div className="flex flex-wrap items-center gap-2">
            {SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                aria-label={c}
                aria-pressed={color === c}
                className={`h-8 w-8 rounded-full border transition ${color === c ? "border-accent ring-2 ring-accent ring-offset-2 ring-offset-surface" : "border-border"}`}
                style={{ backgroundColor: c }}
              />
            ))}
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label={t.color} className="h-8 w-10 cursor-pointer rounded border border-border bg-surface" />
          </div>
          {/* Vista previa: así se verá la cabecera del departamento */}
          <div className="mt-1 flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm" style={{ borderLeft: `4px solid ${color}`, backgroundColor: `${color}55` }}>
            <span className="h-3 w-3 rounded-full border border-border" style={{ backgroundColor: color }} aria-hidden />
            <span className="font-medium">{name || t.deptNamePlaceholder}</span>
          </div>
        </fieldset>
        <StatusLine state={state} t={dict.teams} />
        <Footer cancel={t.cancel} submit={pending ? t.creating : t.createDepartment} pending={pending} onCancel={onCancel} />
      </form>

      {providers.length > 0 && (
        <details className="rounded-xl border border-border">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">{t.template}</summary>
          <div className="px-1 pb-1">
            <ProgrammingTemplateForm lang={lang} providers={providers} t={dict.template} />
          </div>
        </details>
      )}
    </div>
  );
}
