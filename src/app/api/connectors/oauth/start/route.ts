import { NextResponse } from "next/server";
import { trustedOrigins } from "@/lib/mcp";
import { startOAuth } from "@/lib/mcp/oauth";
import { canManage, getOrgContext } from "@/lib/org-context";

/**
 * Inicia sesión en el servicio de un conector OAuth: descubre su servidor de autorización, registra el
 * cliente si hace falta y redirige a su pantalla de permiso. Solo dueños/admins de la organización.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const lang = url.searchParams.get("lang") === "en" ? "en" : "es";
  const id = url.searchParams.get("id") ?? "";
  const back = (q: string) => NextResponse.redirect(new URL(`/${lang}/office/connectors?${q}`, url.origin));
  const ctx = await getOrgContext(req.headers);
  if (!ctx || !canManage(ctx) || !/^[0-9a-f-]{36}$/i.test(id)) return back("error=forbidden");
  try {
    const target = await startOAuth(ctx.organizationId, id, trustedOrigins());
    if (!target) return back(`connected=${id}`);
    const res = NextResponse.redirect(target);
    // Idioma para la vuelta (el servicio no lo devuelve).
    res.cookies.set("mo_conn_lang", lang, { httpOnly: true, sameSite: "lax", path: "/api/connectors", maxAge: 900 });
    return res;
  } catch (err) {
    console.error("[connectors] no se pudo iniciar OAuth", err);
    return back(`error=oauth&id=${id}`);
  }
}
