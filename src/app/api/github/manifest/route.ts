import { NextResponse } from "next/server";
import { writeStoredGitHubApp } from "@/lib/github/app-store";
import { convertManifestCode, githubConfig, installUrl, readManifestState } from "@/lib/github";
import { canCreateGitHubApp } from "@/lib/github/manifest-server";
import { canManage, getOrgContext } from "@/lib/org-context";

/**
 * Vuelta de GitHub tras crear la App desde el manifiesto. Comprueba el `state` firmado (organización, usuario,
 * caducidad), que quien vuelve sigue siendo admin y que aún se puede crear; cambia el `code` por las
 * credenciales, las guarda cifradas y manda directamente a instalar la App.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const state = readManifestState(url.searchParams.get("state") ?? "");
  const lang = state?.lang === "en" ? "en" : "es";
  const back = (q: string) => NextResponse.redirect(new URL(`/${lang}/office/connectors?github=1&${q}`, url.origin));
  const code = url.searchParams.get("code") ?? "";
  const ctx = await getOrgContext(req.headers);
  if (!state || !ctx || !code || !/^[A-Za-z0-9_-]{1,200}$/.test(code)) return back("error=1");
  if (state.orgId !== ctx.organizationId || state.userId !== ctx.userId || !canManage(ctx)) return back("error=1");
  if (!(await canCreateGitHubApp())) return back("error=exists");

  try {
    const app = await convertManifestCode(code);
    writeStoredGitHubApp({
      appId: String(app.id),
      slug: app.slug,
      clientId: app.client_id,
      clientSecret: app.client_secret,
      privateKey: app.pem,
      htmlUrl: app.html_url,
      owner: app.owner?.login,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[github] no se pudo crear la App desde el manifiesto", err);
    return back("error=1");
  }
  const cfg = githubConfig();
  if (!cfg) return back("error=1");
  // Siguiente paso natural: instalarla en tu cuenta u organización y elegir repos.
  return NextResponse.redirect(installUrl(cfg, { orgId: ctx.organizationId, userId: ctx.userId, lang }));
}
