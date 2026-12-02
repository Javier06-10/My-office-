"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { buildConnection, catalogEntry, type AuthKind } from "@/lib/connectors/catalog";
import {
  connectorNameTaken,
  createConnector,
  deleteConnector,
  freeConnectorName,
  setConnectorTeams,
  testConnector,
  type TestResult,
} from "@/lib/connectors";
import { deleteInstallation, githubConfig, installUrl } from "@/lib/github";
import { trustedOrigins } from "@/lib/mcp";
import { checkMcpUrl, isApprovalMode } from "@/lib/mcp/policy";
import { canManage, getOrgContext } from "@/lib/org-context";

export type ConnectError =
  | "forbidden"
  | "invalid"
  | "missing_credentials"
  | "unavailable"
  | "bad_method"
  | "https_required"
  | "credentials"
  | "duplicate"
  | "generic";

/** `oauth`: el cliente debe ir a `/api/connectors/oauth/start?id=…` para iniciar sesión en el servicio. */
export type ConnectResult = { ok: true; id: string; oauth: boolean; test?: TestResult | null } | { ok: false; error: ConnectError };

async function manager() {
  const ctx = await getOrgContext(await headers());
  return ctx && canManage(ctx) ? ctx : null;
}

const common = {
  lang: z.string().refine(isLocale),
  teamIds: z.array(z.string().min(1).max(100)).max(200),
  approvalMode: z.string().refine(isApprovalMode),
};

const catalogInput = z.object({
  ...common,
  catalogId: z.string().min(1).max(60),
  method: z.enum(["oauth", "token", "url_param", "basic", "none", "own_app"]),
  values: z.object({
    token: z.string().max(4000).optional(),
    email: z.string().max(320).optional(),
    clientId: z.string().max(500).optional(),
    clientSecret: z.string().max(2000).optional(),
  }),
});

export async function connectCatalogAction(raw: z.input<typeof catalogInput>): Promise<ConnectResult> {
  const parsed = catalogInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const d = parsed.data;
  const ctx = await manager();
  if (!ctx) return { ok: false, error: "forbidden" };
  const entry = catalogEntry(d.catalogId);
  if (!entry) return { ok: false, error: "invalid" };
  const built = buildConnection(entry, d.method as AuthKind, d.values);
  if (!built.ok) return { ok: false, error: built.error };
  try {
    const id = await createConnector(ctx.organizationId, ctx.userId, {
      name: await freeConnectorName(ctx.organizationId, entry.name),
      url: built.url,
      headers: built.headers,
      authType: built.authType,
      catalogId: entry.id,
      approvalMode: d.approvalMode as "always" | "read_only_auto",
      teamIds: d.teamIds,
      ownApp: built.ownApp,
    });
    revalidatePath(`/${d.lang}/office`, "layout");
    if (built.authType === "oauth") return { ok: true, id, oauth: true };
    return { ok: true, id, oauth: false, test: await testConnector(ctx.organizationId, id) };
  } catch (err) {
    console.error("[connectors] no se pudo crear", err);
    return { ok: false, error: "generic" };
  }
}

const customInput = z.object({
  ...common,
  name: z.string().trim().min(1).max(40),
  url: z.string().trim().min(1).max(2000),
  headerName: z
    .string()
    .trim()
    .max(100)
    .refine((v) => v === "" || /^[A-Za-z0-9-]+$/.test(v)),
  headerValue: z.string().trim().max(4000),
  oauth: z.boolean(),
});

export async function connectCustomAction(raw: z.input<typeof customInput>): Promise<ConnectResult> {
  const parsed = customInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const d = parsed.data;
  if ((d.headerName === "") !== (d.headerValue === "")) return { ok: false, error: "invalid" };
  const ctx = await manager();
  if (!ctx) return { ok: false, error: "forbidden" };
  const url = checkMcpUrl(d.url, trustedOrigins());
  if (!url.ok) return { ok: false, error: url.error };
  if (await connectorNameTaken(ctx.organizationId, d.name)) return { ok: false, error: "duplicate" };
  try {
    const id = await createConnector(ctx.organizationId, ctx.userId, {
      name: d.name,
      url: url.url.toString(),
      headers: d.headerName ? { [d.headerName]: d.headerValue } : {},
      authType: d.oauth ? "oauth" : "headers",
      catalogId: null,
      approvalMode: d.approvalMode as "always" | "read_only_auto",
      teamIds: d.teamIds,
    });
    revalidatePath(`/${d.lang}/office`, "layout");
    if (d.oauth) return { ok: true, id, oauth: true };
    return { ok: true, id, oauth: false, test: await testConnector(ctx.organizationId, id) };
  } catch (err) {
    console.error("[connectors] no se pudo crear el personalizado", err);
    return { ok: false, error: "generic" };
  }
}

const idInput = z.object({ lang: z.string().refine(isLocale), id: z.string().uuid() });

export async function setConnectorTeamsAction(raw: { lang: string; id: string; teamIds: string[] }): Promise<boolean> {
  const parsed = idInput.extend({ teamIds: common.teamIds }).safeParse(raw);
  const ctx = await manager();
  if (!parsed.success || !ctx) return false;
  const ok = await setConnectorTeams(ctx.organizationId, parsed.data.id, parsed.data.teamIds);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return ok;
}

export async function testConnectorAction(raw: { lang: string; id: string }): Promise<TestResult | null> {
  const parsed = idInput.safeParse(raw);
  const ctx = await manager();
  if (!parsed.success || !ctx) return null;
  const r = await testConnector(ctx.organizationId, parsed.data.id);
  revalidatePath(`/${parsed.data.lang}/office/connectors`);
  return r;
}

export async function deleteConnectorAction(raw: { lang: string; id: string }): Promise<boolean> {
  const parsed = idInput.safeParse(raw);
  const ctx = await manager();
  if (!parsed.success || !ctx) return false;
  await deleteConnector(ctx.organizationId, parsed.data.id);
  revalidatePath(`/${parsed.data.lang}/office`, "layout");
  return true;
}

export async function disconnectGitHubInstallAction(raw: { lang: string; installationId: string }): Promise<boolean> {
  const ctx = await manager();
  if (!ctx || !isLocale(raw.lang) || !/^\d+$/.test(raw.installationId)) return false;
  await deleteInstallation(ctx.organizationId, raw.installationId);
  revalidatePath(`/${raw.lang}/office`, "layout");
  return true;
}

/** Instalar la GitHub App (o añadir repos a una instalación): redirige a GitHub con `state` firmado. */
export async function installGitHubAction(formData: FormData) {
  const lang = String(formData.get("lang") ?? "");
  if (!isLocale(lang)) return;
  const cfg = githubConfig();
  const ctx = await manager();
  if (!cfg || !ctx) return;
  redirect(installUrl(cfg, { orgId: ctx.organizationId, userId: ctx.userId, lang }));
}
