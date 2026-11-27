"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { deleteInstallation, githubConfig, installUrl } from "@/lib/github";
import { canManage, getOrgContext } from "@/lib/org-context";

export async function connectGitHubAction(formData: FormData) {
  const lang = String(formData.get("lang") ?? "");
  if (!isLocale(lang)) return;
  const cfg = githubConfig();
  const ctx = await getOrgContext(await headers());
  if (!cfg || !ctx || !canManage(ctx)) return;
  redirect(installUrl(cfg, { orgId: ctx.organizationId, userId: ctx.userId, lang }));
}

export async function disconnectGitHubAction(formData: FormData) {
  const lang = String(formData.get("lang") ?? "");
  if (!isLocale(lang)) return;
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return;
  const installationId = String(formData.get("installationId") ?? "");
  if (!/^\d+$/.test(installationId)) return;
  await deleteInstallation(ctx.organizationId, installationId);
  revalidatePath(`/${lang}/office`, "layout");
}
