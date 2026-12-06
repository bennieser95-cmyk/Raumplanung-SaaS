import { PageHeader } from "@/components/layout/page-header";
import { FloorplanView } from "@/components/floorplan/floorplan-view";
import { getWorkspace } from "@/lib/workspace/actions";

export default async function FloorplanPage() {
  const workspace = await getWorkspace();
  return <div className="mx-auto max-w-7xl space-y-6">
    <PageHeader title="Grundriss" description="Plätze finden, Verfügbarkeit prüfen und direkt buchen." />
    <FloorplanView workspace={workspace} />
  </div>;
}
