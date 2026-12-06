import { notFound } from "next/navigation";
import { WorkspacePage } from "@/components/workspace/server";

const pages = ["buchen", "meine-buchungen", "kalender", "mitarbeiter", "berichte", "buero-verwalten", "einstellungen", "regeln", "sperrzeiten", "benachrichtigungen", "hilfe", "systemstatus"];

export const instant = false;

export default async function WorkspaceRoute({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!pages.includes(slug)) notFound();
  return <WorkspacePage page={slug} />;
}
