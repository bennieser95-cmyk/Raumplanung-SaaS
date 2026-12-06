import { PageHeader } from "@/components/layout/page-header";
import { FloorplanEditor } from "@/components/floorplan/floorplan-editor";
import { getWorkspace } from "@/lib/workspace/actions";

export default async function EditorPage() {
  const workspace = await getWorkspace();
  if (workspace.membership.role !== "admin" || !workspace.membership.active)
    return <div role="alert" className="rounded-xl border p-6"><h1 className="text-xl font-semibold">Kein Zugriff</h1><p>Nur aktive Administratoren dürfen Grundrisse bearbeiten.</p></div>;
  return <div className="mx-auto max-w-7xl space-y-6">
    <PageHeader title="Grundriss-Editor" description="Bestätigte Geometrie bearbeiten und versioniert in der Datenbank speichern." />
    <FloorplanEditor workspace={workspace} />
  </div>;
}
