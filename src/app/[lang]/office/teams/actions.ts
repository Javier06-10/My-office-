"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { approvePlan, cancelTask, createTask, resolveStepApprovals } from "@/lib/office/orchestrator";
import {
  createDepartment,
  createTeam,
  deleteTeam,
  getTeam,
  moveDepartment,
  setDepartmentColor,
  setTeamMembers,
  teamMembers,
} from "@/lib/office/teams";
import { canManage, getOrgContext } from "@/lib/org-context";

export type FormState = { status: "idle" | "saved" | "error" | "forbidden" };

const lang = z.string().refine(isLocale);
const uuid = z.string().uuid();

async function managerCtx() {
  const ctx = await getOrgContext(await headers());
  return ctx && canManage(ctx) ? ctx : null;
}

export async function createDepartmentAction(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z.object({ lang, name: z.string().trim().min(1).max(60) }).safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  await createDepartment(ctx.organizationId, parsed.data.name);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return { status: "saved" };
}

export async function createTeamAction(_p: FormState, fd: FormData): Promise<FormState> {
  const parsed = z
    .object({
      lang,
      departmentId: uuid,
      name: z.string().trim().min(1).max(60),
      description: z.string().trim().max(300),
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { status: "error" };
  const ctx = await managerCtx();
  if (!ctx) return { status: "forbidden" };
  let teamId: string;
  try {
    teamId = await createTeam(ctx.organizationId, parsed.data);
  } catch {
    return { status: "error" };
  }
  redirect(`/${parsed.data.lang}/office/teams/${teamId}`);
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
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { status: "error" };
  // Cualquier miembro de la organización puede encargar tareas a un equipo.
  const ctx = await getOrgContext(await headers());
  if (!ctx) return { status: "forbidden" };
  const team = await getTeam(ctx.organizationId, parsed.data.teamId);
  if (!team || (await teamMembers(ctx.organizationId, team.id)).length === 0) return { status: "error" };
  const taskId = await createTask(ctx.organizationId, team.id, ctx.userId, parsed.data.title, parsed.data.brief);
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

export async function cancelTaskAction(fd: FormData) {
  const parsed = taskInput.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return;
  const ctx = await getOrgContext(await headers());
  if (ctx) await cancelTask(ctx.organizationId, parsed.data.taskId);
  revalidatePath(`/${parsed.data.lang}/office/teams/${parsed.data.teamId}/tasks/${parsed.data.taskId}`);
}

export async function stepApprovalsAction(input: {
  stepId: string;
  decisions: { id: string; approved: boolean }[];
}): Promise<"ok" | "error"> {
  const parsed = z
    .object({
      stepId: uuid,
      decisions: z.array(z.object({ id: z.string().min(1).max(200), approved: z.boolean() })).min(1).max(50),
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
