import { meetingView } from "@/lib/board";
import { getOrgContext } from "@/lib/org-context";

/** Estado de una junta (mensajes con el texto en vivo): la sala lo consulta cada poco mientras está en curso. */
export async function GET(req: Request, ctx: RouteContext<"/api/meetings/[meetingId]">) {
  const org = await getOrgContext(req.headers);
  if (!org) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { meetingId } = await ctx.params;
  const view = await meetingView(org.organizationId, meetingId);
  if (!view) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(view, { headers: { "cache-control": "no-store" } });
}
