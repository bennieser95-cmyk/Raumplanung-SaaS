import { getWorkspaceSession } from "@/lib/supabase/session";
import { workspaceDb } from "@/lib/db/client";
import type { NextRequest } from "next/server";

async function change(request: NextRequest, revoke: boolean) {
  if (request.headers.get("origin") !== request.nextUrl.origin) return Response.json({ error: "Ungültiger Ursprung." }, { status: 403 });
  try {
    const session = await getWorkspaceSession();
    if (!session) return Response.json({ error: "Anmeldung erforderlich." }, { status: 401, headers: { "Cache-Control": "no-store" } });
    const { membership, claims } = session;
    const rows = await workspaceDb(claims).withRls(tx => tx.$queryRaw<{ token: string | null }[]>`
      SELECT public.rotate_calendar_token(${membership.orgId}::uuid,${revoke}) AS token`);
    const token = rows[0]?.token;
    if (!revoke && !token) throw new Error("Token nicht bestätigt.");
    return Response.json(revoke ? { success: true } : { success: true, feedUrl: `${request.nextUrl.origin}/api/calendar/feed/${token}` }, {
      headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
    });
  } catch {
    return Response.json({ success: false, error: "Kalenderzugang konnte nicht geändert werden." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
export async function POST(request: NextRequest) { return change(request, false); }
export async function DELETE(request: NextRequest) { return change(request, true); }
