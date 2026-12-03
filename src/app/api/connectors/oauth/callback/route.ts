import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { testConnector } from "@/lib/connectors";
import { trustedOrigins } from "@/lib/mcp";
import { finishOAuth } from "@/lib/mcp/oauth";
import { canManage, getOrgContext } from "@/lib/org-context";

/**
 * Vuelta del servicio tras dar permiso. `finishOAuth` comprueba que el `state` es el guardado para ese
 * conector y que el conector es de la organización de quien vuelve; luego cambia el código por tokens.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const lang = (await cookies()).get("mo_conn_lang")?.value === "en" ? "en" : "es";
  const back = (q: string) => NextResponse.redirect(new URL(`/${lang}/office/connectors?${q}`, url.origin));
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  if (url.searchParams.get("error")) return back("error=denied");
  const ctx = await getOrgContext(req.headers);
  if (!ctx || !canManage(ctx) || !code || !state) return back("error=forbidden");
  try {
    const id = await finishOAuth(ctx.organizationId, state, code, trustedOrigins());
    // Prueba en el acto: confirma el acceso y guarda la lista de herramientas (para los permisos por agente).
    await testConnector(ctx.organizationId, id).catch(() => null);
    return back(`connected=${id}`);
  } catch (err) {
    console.error("[connectors] fallo al completar OAuth", err);
    return back("error=oauth");
  }
}
