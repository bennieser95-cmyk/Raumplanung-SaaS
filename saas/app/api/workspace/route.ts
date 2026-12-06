import { getWorkspace } from "@/lib/workspace/actions";
import { getWorkspaceSession } from "@/lib/supabase/session";
export async function GET() {
  try {
    if (!await getWorkspaceSession()) return Response.json({ error: "Anmeldung erforderlich." }, { status: 401, headers: { "Cache-Control": "no-store" } });
    return Response.json(await getWorkspace(), { headers: { "Cache-Control": "private, no-store" } });
  }
  catch { return Response.json({ error: "Arbeitsbereich nicht verfügbar. Anmeldung und Konfiguration prüfen." }, { status: 503, headers: { "Cache-Control": "no-store" } }); }
}
