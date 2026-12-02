import { NextResponse } from "next/server";
import { githubConfig, readState, saveInstallation, verifyInstallationOwnership } from "@/lib/github";
import { canManage, getOrgContext } from "@/lib/org-context";

/**
 * Vuelta de GitHub tras instalar la App ("Setup URL" + "Request user authorization during installation").
 * Tres comprobaciones antes de vincular la instalación a la organización:
 *  1) `state` firmado y vigente, emitido para ESTA organización y ESTE usuario;
 *  2) la sesión actual es ese usuario, sigue siendo admin/dueño de esa organización;
 *  3) con el `code` OAuth, GitHub confirma que ese usuario tiene acceso a esa instalación.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const state = readState(url.searchParams.get("state") ?? "");
  const lang = state?.lang === "en" ? "en" : "es";
  const back = (q: string) => NextResponse.redirect(new URL(`/${lang}/office/connectors?github=1&${q}`, url.origin));

  const cfg = githubConfig();
  const ctx = await getOrgContext(req.headers);
  const installationId = url.searchParams.get("installation_id") ?? "";
  const code = url.searchParams.get("code") ?? "";
  if (!cfg || !state || !ctx || !/^\d+$/.test(installationId) || !code) return back("error=1");
  if (state.orgId !== ctx.organizationId || state.userId !== ctx.userId || !canManage(ctx)) return back("error=1");

  try {
    const owned = await verifyInstallationOwnership(cfg, code, installationId);
    if (!owned) return back("error=1");
    await saveInstallation(ctx.organizationId, ctx.userId, installationId, owned.accountLogin);
  } catch (err) {
    console.error("[github] fallo al verificar la instalación", err);
    return back("error=1");
  }
  return back("connected=1");
}
