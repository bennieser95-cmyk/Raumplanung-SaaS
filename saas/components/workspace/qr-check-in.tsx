import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import type { WorkspaceData } from "@/lib/workspace/types";
import { Panel } from "./common";
import { kindLabels } from "./dates";
import { QrBookingList } from "./qr-booking-list";

export function QrCheckIn({ data, spaceId, now }: { data: WorkspaceData; spaceId: string; now: string }) {
  const space = data.spaces.find(item => item.id === spaceId);
  if (!space) return <div className="workspace-root space-y-6">
    <PageHeader title="QR-Check-in" />
    <Panel><p role="alert">Dieser Platz wurde nicht gefunden oder ist in deinem Arbeitsbereich nicht verfügbar.</p><Link className="mt-4 inline-block text-primary underline" href="/meine-buchungen">Zu meinen Buchungen</Link></Panel>
  </div>;

  const floor = data.floors.find(item => item.id === space.floorId);
  const location = data.locations.find(item => item.id === floor?.locationId);
  const timezone = location?.timezone || data.organization.defaultTimezone;
  const bookings = data.bookings
    .filter(booking => booking.spaceId === space.id && booking.userId === data.currentUser.id && booking.isOwn
      && (booking.status === "confirmed" || booking.status === "checked_in") && Date.parse(booking.endsAt) > Date.parse(now))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map(({ id, startsAt, endsAt, status }) => ({ id, startsAt, endsAt, status }));

  return <div className="workspace-root space-y-6">
    <PageHeader title="QR-Check-in" description="Wähle die Buchung aus, für die du an diesem Platz einchecken möchtest." />
    <Panel title={space.name}>
      <p className="text-sm text-muted-foreground">{[location?.name, floor?.name, kindLabels[space.kind]].filter(Boolean).join(" · ")}</p>
      <p className="mt-4 text-sm">Es werden nur deine eigenen bestätigten Buchungen für diesen Platz angezeigt. Es wird keine Buchung erstellt.</p>
      <p className="mt-2 text-sm text-muted-foreground">Der Server prüft beim Einchecken erneut die Berechtigung und das Zeitfenster. Der Check-in ist frühestens 15 Minuten vor Beginn und vor dem Buchungsende möglich.</p>
    </Panel>
    <QrBookingList bookings={bookings} spaceId={space.id} timezone={timezone} now={now} />
  </div>;
}
