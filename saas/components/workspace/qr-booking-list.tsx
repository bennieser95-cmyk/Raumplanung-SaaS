"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Booking } from "@/lib/workspace/types";
import { Empty, Status } from "./common";
import { displayDate } from "./dates";
import { QrCheckInButton } from "./qr-check-in-button";

type QrBooking = Pick<Booking, "id" | "startsAt" | "endsAt" | "status">;

export function QrBookingList({ bookings, spaceId, timezone, now }: {
  bookings: QrBooking[]; spaceId: string; timezone: string; now: string;
}) {
  const [clock, setClock] = useState({ base: now, time: Date.parse(now) });
  const clockAnchor = useRef<{ base: string; started: number } | null>(null);
  const currentTime = clock.base === now ? clock.time : Date.parse(now);
  useEffect(() => {
    const baseTime = Date.parse(now);
    if (clockAnchor.current?.base !== now) clockAnchor.current = { base: now, started: Date.now() };
    const started = clockAnchor.current.started;
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      const current = baseTime + Math.max(0, Date.now() - started);
      setClock({ base: now, time: current });
      const next = Math.min(...bookings.map(booking => Date.parse(booking.endsAt)).filter(end => end > current));
      if (Number.isFinite(next)) timer = setTimeout(update, Math.min(next - current, 2_147_483_647));
    };
    timer = setTimeout(update, 0);
    return () => clearTimeout(timer);
  }, [bookings, now]);

  const active = bookings.filter(booking => Date.parse(booking.endsAt) > currentTime);
  return <>
    {active.length === 0 && <Empty>Für diesen Platz hast du keine laufende oder zukünftige bestätigte Buchung. <Link href="/meine-buchungen" className="text-primary underline">Meine Buchungen ansehen</Link></Empty>}
    {active.map(booking => {
      const starts = displayDate(booking.startsAt, timezone);
      return <article className="workspace-panel space-y-4" key={booking.id} aria-label={`Buchung ab ${starts}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="font-semibold">Deine Buchung</h2><p className="mt-2 text-sm">{starts} – {displayDate(booking.endsAt, timezone)} ({timezone})</p></div>
          <Status tone={booking.status === "checked_in" ? "green" : "blue"}>{booking.status === "checked_in" ? "Eingecheckt" : "Bestätigt"}</Status>
        </div>
        {booking.status === "confirmed" && <QrCheckInButton spaceId={spaceId} bookingId={booking.id} startsLabel={starts} />}
      </article>;
    })}
  </>;
}
