"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isBudgetExceeded } from "@/lib/usage/budget-rules";
import { isLocale } from "@/i18n/config";
import en from "@/i18n/dictionaries/en";
import es from "@/i18n/dictionaries/es";
import { acceptDelivery, approvePlan, cancelTask, createTask, resolveStepApprovals, retryTaskFromFailedStep, updateTaskPlan } from "@/lib/office/orchestrator";
import {
  createDepartment,
  createTeam,
  addExistingTeamMember,
  createTeamMember,
  deleteTeam,
  getTeam,
  moveDepartment,
  setDepartmentColor,
  setTeamCategory,
  setTeamModel,
  setTeamCodeSettings,
  setTeamDirection,
  setTeamMembers,
  teamMembers,
} from "@/lib/office/teams";
import { isRepoFullName } from "@/lib/github/core";
import { listUserInstallationRepos, listUserInstallations, saveInstallation, userGitHubToken } from "@/lib/github";
import { createProgrammingDepartment } from "@/lib/office/templates";
import { setTeamAutonomy } from "@/lib/office/room";
import { isTeamCategory } from "@/lib/office/categories";
import { applyPresetToAll, applySuggestedPrompts } from "@/lib/office/agent-prompts-server";
import { availableProviders } from "@/lib/providers";
import { isProvider, isValidModelId } from "@/lib/providers/catalog";
import { openTaskPullRequest } from "@/lib/workspace";
import { canManage, getOrgContext } from "@/lib/org-context";
import { dispatchTeam } from "@/lib/office/dispatch";
import { setTeamSkills } from "@/lib/skills";

export type FormState = { status: "idle" | "saved" | "error" | "forbidden" | "budget" };

const lang = z.string().refine(isLocale);
const uuid = z.string().uuid();

async function managerCtx() {
  const ctx = await getOrgContext(await headers());
  return ctx && canManage(ctx) ? ctx : null;
}

export async function createDepartmentAction(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z
    .object({
      lang,
      name: z.string().trim().min(1).max(60),
      color: z.union([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.literal("")]).optional(),
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  await createDepartment(ctx.organizationId, parsed.data.name, parsed.data.color || null);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return { status: "saved" };
}

export async function createTeamAction(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z
    .object({
      lang,
      // "auto": el departamento con el nombre de la categoría (se crea si no existe).
      // "new": un departamento nuevo con el nombre de `newDepartment` (o el de la categoría si viene vacío).
      departmentId: z.union([uuid, z.literal("auto"), z.literal("new")]),
      newDepartment: z.string().trim().max(60).optional(),
      category: z.string().refine(isTeamCategory),
      name: z.string().trim().min(1).max(60),
      description: z.string().trim().max(300),
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success || !isTeamCategory(parsed.data.category)) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  const { departmentId, category, name, description } = parsed.data;
  const categoryName = (parsed.data.lang === "en" ? en : es).teamCategories[category];
  const roomName = departmentId === "new" && parsed.data.newDepartment ? parsed.data.newDepartment : categoryName;
  let teamId: string;
  try {
    teamId = await createTeam(ctx.organizationId, {
      departmentId: departmentId === "auto" || departmentId === "new" ? null : departmentId,
      roomName,
      category,
      name,
      description,
    });
  } catch {
    return { status: "error" };
  }
  redirect(`/${parsed.data.lang}/office/teams/${teamId}`);
}

export async function setTeamCategoryAction(fd: FormData): Promise<void> {
  const parsed = z
    .object({ lang, teamId: uuid, category: z.string().refine(isTeamCategory) })
    .safeParse({ lang: fd.get("lang"), teamId: fd.get("teamId"), category: fd.get("category") });
  if (!parsed.success || !isTeamCategory(parsed.data.category)) return;
  const ctx = await managerCtx();
  if (!ctx) return;
  await setTeamCategory(ctx.organizationId, parsed.data.teamId, parsed.data.category);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
}

export async function saveMembersAction(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z.object({ lang, teamId: uuid }).safeParse({ lang: fd.get("lang"), teamId: fd.get("teamId") });
  if (!parsed.success) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  const team = await getTeam(ctx.organizationId, parsed.data.teamId);
  if (!team) return { status: "error" };

  const selected = fd.getAll("agentIds").map(String).filter((id) => uuid.safeParse(id).success).slice(0, 20);
  const members = selected.map((agentId) => ({
    agentId,
    role: String(fd.get(`role:${agentId}`) ?? "").trim().slice(0, 60),
  }));
  const lead = String(fd.get("leadAgentId") ?? "");
  await setTeamMembers(ctx.organizationId, team.id, members, selected.includes(lead) ? lead : null);
  revalidatePath(`/${parsed.data.lang}/office/teams/${team.id}`);
  return { status: "saved" };
}

export async function deleteTeamAction(fd: FormData) {
  const parsed = z.object({ lang, teamId: uuid }).safeParse({ lang: fd.get("lang"), teamId: fd.get("teamId") });
  if (!parsed.success) return;
  const ctx = await managerCtx();
  if (ctx) await deleteTeam(ctx.organizationId, parsed.data.teamId);
  redirect(`/${parsed.data.lang}/office/teams`);
}

export async function createTaskAction(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z
    .object({
      lang,
      teamId: uuid,
      title: z.string().trim().min(1).max(120),
      brief: z.string().trim().min(1).max(20_000),
      priority: z.enum(["0", "1", "2"]).default("1"),
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { status: "error" };
  // Cualquier miembro de la organización puede encargar tareas a un equipo.
  const ctx = await getOrgContext(await headers());
  if (!ctx) return { status: "forbidden" };
  const team = await getTeam(ctx.organizationId, parsed.data.teamId);
  if (!team || (await teamMembers(ctx.organizationId, team.id)).length === 0) return { status: "error" };
  let taskId: string;
  try {
    taskId = await createTask(ctx.organizationId, team.id, ctx.userId, parsed.data.title, parsed.data.brief, { priority: Number(parsed.data.priority) });
  } catch (err) {
    if (isBudgetExceeded(err)) return { status: "budget" };
    throw err;
  }
  redirect(`/${parsed.data.lang}/office/teams/${team.id}/tasks/${taskId}`);
}

const taskInput = z.object({ lang, teamId: uuid, taskId: uuid });

export async function approvePlanAction(fd: FormData) {
  const parsed = taskInput.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return;
  const ctx = await getOrgContext(await headers());
  if (ctx) await approvePlan(ctx.organizationId, parsed.data.taskId);
  revalidatePath(`/${parsed.data.lang}/office/teams/${parsed.data.teamId}/tasks/${parsed.data.taskId}`);
}

export async function saveTaskPlanAction(input: {
  lang: string;
  teamId: string;
  taskId: string;
  steps: { title: string; instructions: string; agentId: string }[];
  approve?: boolean;
}): Promise<"ok" | "error"> {
  const parsed = z
    .object({
      lang,
      teamId: uuid,
      taskId: uuid,
      approve: z.boolean().optional(),
      steps: z
        .array(
          z.object({
            title: z.string().trim().min(1).max(120),
            instructions: z.string().trim().min(1).max(4000),
            agentId: z.string().min(1).max(100),
          }),
        )
        .min(1)
        .max(8),
    })
    .safeParse(input);
  if (!parsed.success) return "error";
  const ctx = await getOrgContext(await headers());
  if (!ctx) return "error";
  const ok = await updateTaskPlan(ctx.organizationId, parsed.data.taskId, parsed.data.steps);
  if (!ok) return "error";
  if (parsed.data.approve) await approvePlan(ctx.organizationId, parsed.data.taskId);
  revalidatePath(`/${parsed.data.lang}/office/teams/${parsed.data.teamId}/tasks/${parsed.data.taskId}`);
  return "ok";
}

export async function retryTaskAction(fd: FormData) {
  const parsed = z
    .object({ lang, teamId: uuid, taskId: uuid, note: z.string().max(1500).optional(), extraUsd: z.coerce.number().positive().max(1000).optional() })
    .safeParse({
      extraUsd: fd.get("extraUsd") || undefined,
      lang: fd.get("lang"),
      teamId: fd.get("teamId"),
      taskId: fd.get("taskId"),
      note: typeof fd.get("note") === "string" ? fd.get("note") : undefined,
    });
  if (!parsed.success) return;
  const ctx = await getOrgContext(await headers());
  if (!ctx) return;
  // Ampliar el gasto es cosa de quien gestiona la organización.
  if (parsed.data.extraUsd && !canManage(ctx)) return;
  await retryTaskFromFailedStep(ctx.organizationId, parsed.data.taskId, parsed.data.note ?? "", Math.round((parsed.data.extraUsd ?? 0) * 1_000_000));
  revalidatePath(`/${parsed.data.lang}/office/teams/${parsed.data.teamId}/tasks/${parsed.data.taskId}`);
}

export async function acceptDeliveryAction(fd: FormData) {
  const parsed = taskInput.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return;
  const ctx = await getOrgContext(await headers());
  if (ctx) await acceptDelivery(ctx.organizationId, parsed.data.taskId);
  revalidatePath(`/${parsed.data.lang}/office/teams/${parsed.data.teamId}/tasks/${parsed.data.taskId}`);
}

export async function saveTeamDirectionAction(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z
    .object({
      lang,
      teamId: uuid,
      maxActiveTasks: z.coerce.number().int().min(1).max(10),
      budgetUsd: z.union([z.literal("").transform(() => null), z.coerce.number().min(0.01).max(1000)]),
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  const team = await getTeam(ctx.organizationId, parsed.data.teamId);
  if (!team) return { status: "error" };
  await setTeamDirection(ctx.organizationId, team.id, {
    presidentManaged: fd.get("managed") === "on",
    maxActiveTasks: parsed.data.maxActiveTasks,
    taskBudgetMicros: parsed.data.budgetUsd === null ? null : Math.round(parsed.data.budgetUsd * 1_000_000),
  });
  // Si ahora caben más tareas, entran las que esperaban.
  await dispatchTeam(team.id);
  revalidatePath(`/${parsed.data.lang}/office/teams/${team.id}`);
  return { status: "saved" };
}

export async function saveTeamSkillsAction(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z
    .object({ lang, teamId: uuid, skillIds: z.array(uuid).max(200) })
    .safeParse({ lang: fd.get("lang"), teamId: fd.get("teamId"), skillIds: fd.getAll("skillIds") });
  if (!parsed.success) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  const team = await getTeam(ctx.organizationId, parsed.data.teamId);
  if (!team) return { status: "error" };
  await setTeamSkills(ctx.organizationId, team.id, parsed.data.skillIds);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return { status: "saved" };
}

export async function cancelTaskAction(fd: FormData) {
  const parsed = taskInput.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return;
  const ctx = await getOrgContext(await headers());
  if (ctx) await cancelTask(ctx.organizationId, parsed.data.taskId);
  revalidatePath(`/${parsed.data.lang}/office/teams/${parsed.data.teamId}/tasks/${parsed.data.taskId}`);
}

export async function stepApprovalsAction(input: {
  stepId: string;
  decisions: { id: string; approved: boolean; reason?: string }[];
}): Promise<"ok" | "error"> {
  const parsed = z
    .object({
      stepId: uuid,
      decisions: z.array(z.object({ id: z.string().min(1).max(200), approved: z.boolean(), reason: z.string().max(2000).optional() })).min(1).max(50),
    })
    .safeParse(input);
  if (!parsed.success) return "error";
  const ctx = await getOrgContext(await headers());
  if (!ctx) return "error";
  const r = await resolveStepApprovals(ctx.organizationId, parsed.data.stepId, parsed.data.decisions);
  return r === "ok" ? "ok" : "error";
}

export async function departmentColorAction(fd: FormData) {
  const parsed = z
    .object({ lang, departmentId: uuid, color: z.string().regex(/^#[0-9a-fA-F]{6}$/) })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return;
  const ctx = await managerCtx();
  if (ctx) await setDepartmentColor(ctx.organizationId, parsed.data.departmentId, parsed.data.color.toLowerCase());
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
}

export async function moveDepartmentAction(fd: FormData) {
  const parsed = z
    .object({ lang, departmentId: uuid, direction: z.enum(["-1", "1"]) })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return;
  const ctx = await managerCtx();
  if (ctx) await moveDepartment(ctx.organizationId, parsed.data.departmentId, parsed.data.direction === "1" ? 1 : -1);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
}

export async function saveTeamCodeAction(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z
    .object({ lang, teamId: uuid, baseBranch: z.string().trim().max(200) })
    .safeParse({ lang: fd.get("lang"), teamId: fd.get("teamId"), baseBranch: fd.get("baseBranch") ?? "" });
  if (!parsed.success) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  const team = await getTeam(ctx.organizationId, parsed.data.teamId);
  if (!team) return { status: "error" };
  const baseBranch = parsed.data.baseBranch || team.baseBranch;
  if (team.repoFullName && (!baseBranch || !/^[A-Za-z0-9._/-]{1,200}$/.test(baseBranch) || baseBranch.includes(".."))) {
    return { status: "error" };
  }
  await setTeamCodeSettings(ctx.organizationId, team.id, {
    workspace: fd.get("workspace") === "on" || Boolean(team.repoFullName),
    baseBranch: team.repoFullName ? baseBranch : null,
    autoPr: fd.get("autoPr") === "on",
  });
  revalidatePath(`/${parsed.data.lang}/office/teams/${team.id}`);
  return { status: "saved" };
}

export type ImportState = { status: "idle" | "error" | "link_github" | "forbidden" };

/**
 * Importa un repo a un equipo (como "Import Git Repository" de Vercel). Se vuelve a comprobar en el servidor,
 * con el token del USUARIO, que tiene acceso a esa instalación y a ese repo: nunca se confía en lo que manda
 * el navegador. Solo entonces se vincula la instalación a la organización.
 */
export async function importRepoAction(_p: ImportState, fd: FormData): Promise<ImportState> {
  const parsed = z
    .object({ lang, teamId: uuid, installationId: z.string().regex(/^\d+$/), repo: z.string().refine(isRepoFullName) })
    .safeParse({ lang: fd.get("lang"), teamId: fd.get("teamId"), installationId: fd.get("installationId"), repo: fd.get("repo") });
  if (!parsed.success) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  const team = await getTeam(ctx.organizationId, parsed.data.teamId);
  if (!team) return { status: "error" };
  const userToken = await userGitHubToken(ctx.userId);
  if (!userToken) return { status: "link_github" };
  try {
    const inst = (await listUserInstallations(userToken)).find((i) => i.id === parsed.data.installationId);
    if (!inst) return { status: "error" };
    const repo = (await listUserInstallationRepos(userToken, inst.id)).find((r) => r.fullName === parsed.data.repo);
    if (!repo) return { status: "error" };
    await saveInstallation(ctx.organizationId, ctx.userId, inst.id, inst.accountLogin);
    await setTeamCodeSettings(ctx.organizationId, team.id, {
      workspace: true,
      repoFullName: repo.fullName,
      baseBranch: repo.defaultBranch,
      githubInstallationId: inst.id,
    });
  } catch (err) {
    console.error("[github] no se pudo importar el repositorio", err);
    return { status: "error" };
  }
  redirect(`/${parsed.data.lang}/office/teams/${team.id}`);
}

export async function unlinkTeamRepoAction(fd: FormData) {
  const parsed = z.object({ lang, teamId: uuid }).safeParse({ lang: fd.get("lang"), teamId: fd.get("teamId") });
  if (!parsed.success) return;
  const ctx = await managerCtx();
  if (!ctx) return;
  await setTeamCodeSettings(ctx.organizationId, parsed.data.teamId, { repoFullName: null, baseBranch: null, githubInstallationId: null });
  revalidatePath(`/${parsed.data.lang}/office/teams/${parsed.data.teamId}`);
}

export async function createProgrammingTemplateAction(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z
    .object({ lang, provider: z.string(), model: z.string().trim() })
    .safeParse({ lang: fd.get("lang"), provider: fd.get("provider"), model: fd.get("model") });
  if (!parsed.success || !isProvider(parsed.data.provider) || !isValidModelId(parsed.data.model)) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  if (!(await availableProviders(ctx.organizationId)).includes(parsed.data.provider)) return { status: "error" };
  const t = (parsed.data.lang === "en" ? en : es).template;
  const teamId = await createProgrammingDepartment(ctx.organizationId, ctx.userId, {
    departmentName: t.departmentName,
    teamName: t.teamName,
    provider: parsed.data.provider,
    model: parsed.data.model,
  });
  redirect(`/${parsed.data.lang}/office/teams/${teamId}`);
}

export async function openPullRequestAction(fd: FormData): Promise<void> {
  const parsed = taskInput.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return;
  const ctx = await getOrgContext(await headers());
  if (!ctx) return;
  const r = await openTaskPullRequest(ctx.organizationId, parsed.data.taskId);
  const path = `/${parsed.data.lang}/office/teams/${parsed.data.teamId}/tasks/${parsed.data.taskId}`;
  revalidatePath(path);
  if (!r.ok) redirect(`${path}?prError=${r.error}`);
}

export type NewMemberState = { status: "idle" | "saved" | "error" | "provider" | "forbidden" };

export async function createTeamMemberAction(_p: NewMemberState, fd: FormData): Promise<NewMemberState> {
  const parsed = z
    .object({
      lang,
      teamId: uuid,
      name: z.string().trim().min(1).max(60),
      role: z.string().trim().max(60),
      provider: z.string(),
      model: z.string().trim(),
      systemPrompt: z.string().trim().max(20_000),
      expertise: z.string().trim().max(500),
    })
    .safeParse({
      lang: fd.get("lang"),
      teamId: fd.get("teamId"),
      name: fd.get("name"),
      role: fd.get("role") ?? "",
      provider: fd.get("provider"),
      model: fd.get("model"),
      systemPrompt: fd.get("systemPrompt") ?? "",
      expertise: fd.get("expertise") ?? "",
    });
  if (!parsed.success || !isProvider(parsed.data.provider) || !isValidModelId(parsed.data.model)) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  if (!(await availableProviders(ctx.organizationId)).includes(parsed.data.provider)) return { status: "provider" };
  try {
    await createTeamMember(ctx.organizationId, ctx.userId, parsed.data.teamId, parsed.data);
  } catch (err) {
    console.error("[equipos] no se pudo crear el miembro", err);
    return { status: "error" };
  }
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return { status: "saved" };
}

/** Añade al equipo un agente que ya existe (dueño/admin). */
export async function addExistingMemberAction(data: { lang: string; teamId: string; agentId: string; role: string }): Promise<boolean> {
  const parsed = z
    .object({ lang, teamId: uuid, agentId: z.string().min(1).max(100), role: z.string().trim().max(60) })
    .safeParse(data);
  if (!parsed.success) return false;
  const ctx = await managerCtx();
  if (!ctx) return false;
  try {
    await addExistingTeamMember(ctx.organizationId, parsed.data.teamId, parsed.data.agentId, parsed.data.role);
  } catch {
    return false;
  }
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return true;
}

/** Modo autónomo de un equipo (dueño/admin). Las herramientas solo se autoaprueban si se pide expresamente. */
export async function setTeamAutonomyAction(data: {
  lang: string;
  teamId: string;
  autonomous: boolean;
  autoApproveTools: boolean;
}): Promise<boolean> {
  const parsed = z
    .object({ lang, teamId: uuid, autonomous: z.boolean(), autoApproveTools: z.boolean() })
    .safeParse(data);
  if (!parsed.success) return false;
  const ctx = await managerCtx();
  if (!ctx) return false;
  await setTeamAutonomy(ctx.organizationId, parsed.data.teamId, parsed.data);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return true;
}

export type TeamModelState = { status: "idle" | "saved" | "error" | "provider" | "forbidden"; count?: number };

/** Pone el mismo proveedor y modelo a todos los miembros del equipo (dueño/admin). */
export async function setTeamModelAction(_p: TeamModelState, fd: FormData): Promise<TeamModelState> {
  const parsed = z
    .object({ lang, teamId: uuid, provider: z.string(), model: z.string().trim() })
    .safeParse({ lang: fd.get("lang"), teamId: fd.get("teamId"), provider: fd.get("provider"), model: fd.get("model") });
  if (!parsed.success || !isProvider(parsed.data.provider) || !isValidModelId(parsed.data.model)) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  if (!(await availableProviders(ctx.organizationId)).includes(parsed.data.provider)) return { status: "provider" };
  const team = await getTeam(ctx.organizationId, parsed.data.teamId);
  if (!team) return { status: "error" };
  const count = await setTeamModel(ctx.organizationId, team.id, parsed.data.provider, parsed.data.model);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return { status: "saved", count };
}

/** Escribe instrucciones completas a los agentes (solo a los que no tienen, o a todos). Dueño/admin. */
export async function applyPromptsAction(data: { lang: string; onlyEmpty: boolean }): Promise<number | null> {
  const parsed = z.object({ lang, onlyEmpty: z.boolean() }).safeParse(data);
  if (!parsed.success) return null;
  const ctx = await managerCtx();
  if (!ctx) return null;
  const count = await applySuggestedPrompts(ctx.organizationId, { onlyEmpty: parsed.data.onlyEmpty });
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return count;
}

/** Aplica un preajuste de parámetros a todos los agentes. Dueño/admin. */
export async function applyPresetAction(data: { lang: string; preset: "precise" | "balanced" | "max" }): Promise<number | null> {
  const parsed = z.object({ lang, preset: z.enum(["precise", "balanced", "max"]) }).safeParse(data);
  if (!parsed.success) return null;
  const ctx = await managerCtx();
  if (!ctx) return null;
  const count = await applyPresetToAll(ctx.organizationId, parsed.data.preset);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return count;
}
