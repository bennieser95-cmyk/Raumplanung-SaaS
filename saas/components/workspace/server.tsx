import { unstable_rethrow } from "next/navigation";
import Link from "next/link";
import { getWorkspace } from "@/lib/workspace/actions";
import { Workspace } from "./workspace";

export async function WorkspacePage({ page }: { page: string }) {
  let data;
  try {
    data = await getWorkspace();
  } catch (error) {
    unstable_rethrow(error);
  }
  if (!data) return <section className="workspace-panel" role="alert"><h1 className="text-2xl font-bold">Workspace nicht verfügbar</h1><p className="mt-3 text-muted-foreground">Die Organisationsdaten konnten nicht geladen werden. Bitte Verbindung und Datenbankkonfiguration prüfen oder die Seite erneut laden. Es werden keine Beispieldaten angezeigt.</p><Link className="mt-4 inline-block text-primary underline" href="/dashboard">Zum Dashboard</Link></section>;
  return <Workspace data={data} page={page} now={new Date().toISOString()} />;
}
