"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { createMcpServer, deleteMcpServer, listMcpServers, trustedOrigins } from "@/lib/mcp";
import { checkMcpUrl, isApprovalMode } from "@/lib/mcp/policy";
import { canManage, getOrgContext } from "@/lib/org-context";

export type McpFormState = {
  status: "idle" | "saved" | "invalid" | "https_required" | "credentials" | "duplicate" | "forbidden" | "generic";
};

const input = z.object({
  lang: z.string().refine(isLocale),
  name: z.string().trim().min(1).max(40),
  url: z.string().trim().min(1).max(2000),
  headerName: z
    .string()
    .trim()
    .max(100)
    .refine((v) => v === "" || /^[A-Za-z0-9-]+$/.test(v)),
  headerValue: z.string().trim().max(4000),
  approvalMode: z.string().refine(isApprovalMode),
});

export async function saveMcpServerAction(_prev: McpFormState, formData: FormData): Promise<McpFormState> {
  const field = (k: string) => String(formData.get(k) ?? "");
  const parsed = input.safeParse({
    lang: field("lang"),
    name: field("name"),
    url: field("url"),
    headerName: field("headerName"),
    headerValue: field("headerValue"),
    approvalMode: field("approvalMode"),
  });
  if (!parsed.success) return { status: "invalid" };
  const d = parsed.data;
  if ((d.headerName === "") !== (d.headerValue === "")) return { status: "invalid" };

  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return { status: "forbidden" };

  const url = checkMcpUrl(d.url, trustedOrigins());
  if (!url.ok) return { status: url.error };
  const existing = await listMcpServers(ctx.organizationId);
  if (existing.some((s) => s.name.toLowerCase() === d.name.toLowerCase())) return { status: "duplicate" };

  try {
    await createMcpServer(ctx.organizationId, ctx.userId, {
      name: d.name,
      url: url.url.toString(),
      headers: d.headerName ? { [d.headerName]: d.headerValue } : {},
      approvalMode: d.approvalMode as "always" | "read_only_auto",
    });
  } catch (err) {
    console.error("[mcp] no se pudo guardar el servidor", err);
    return { status: "generic" };
  }
  revalidatePath(`/${d.lang}/office`, "layout");
  return { status: "saved" };
}

const del = z.object({ lang: z.string().refine(isLocale), serverId: z.string().uuid() });

export async function deleteMcpServerAction(formData: FormData) {
  const parsed = del.safeParse({ lang: formData.get("lang"), serverId: formData.get("serverId") });
  if (!parsed.success) return;
  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return;
  await deleteMcpServer(ctx.organizationId, parsed.data.serverId);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
}
