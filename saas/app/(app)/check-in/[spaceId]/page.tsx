import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { QrCheckIn } from "@/components/workspace/qr-check-in";
import { getWorkspace } from "@/lib/workspace/actions";

export const instant = false;

export default async function QrCheckInPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  if (!z.uuid().safeParse(spaceId).success) notFound();

  let data;
  try { data = await getWorkspace(); }
  catch (error) { unstable_rethrow(error); }
  if (!data) return <section className="workspace-panel" role="alert">
      <h1 className="text-2xl font-bold">QR-Check-in nicht verfügbar</h1>
      <p className="mt-3 text-muted-foreground">Die Buchungen konnten nicht geladen werden. Es wurde kein Check-in ausgeführt.</p>
      <Link className="mt-4 inline-block text-primary underline" href={`/check-in/${spaceId}`}>Erneut versuchen</Link>
  </section>;
  return <QrCheckIn data={data} spaceId={spaceId} now={new Date().toISOString()} />;
}
