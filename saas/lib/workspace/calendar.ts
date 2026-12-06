export type FeedBooking = { id: string; startsAt: string; endsAt: string; title: string; location: string };
export class CalendarDateRangeError extends RangeError {
  constructor() {
    super("Calendar timestamp is outside the four-digit year range");
  }
}
const escape = (text: string) => text
  // RFC 5545 TEXT permits tabs and line breaks, but not other ASCII controls.
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
  .replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
const stamp = (date: string) => {
  const parsed = new Date(date);
  if (!Number.isFinite(parsed.getTime())) return null;
  if (parsed.getUTCFullYear() < 0 || parsed.getUTCFullYear() > 9999) throw new CalendarDateRangeError();
  return parsed.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
};

function fold(line: string) {
  const lines: string[] = [];
  let chunk = "";
  let size = 0;
  for (const char of line) {
    const bytes = new TextEncoder().encode(char).length;
    if (size + bytes > 75) { lines.push(chunk); chunk = " "; size = 1; }
    chunk += char;
    size += bytes;
  }
  lines.push(chunk);
  return lines.join("\r\n");
}

export function renderCalendar(bookings: FeedBooking[], now = new Date()): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Raumplanung//Persoenlicher Kalender//DE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const b of bookings) {
    if (!/^[\da-f-]{36}$/i.test(b.id)) continue;
    const startsAt = stamp(b.startsAt);
    const endsAt = stamp(b.endsAt);
    if (!startsAt || !endsAt) continue;
    const dtstamp = stamp(now.toISOString());
    if (!dtstamp) throw new RangeError("Calendar timestamp is outside the four-digit year range");
    lines.push("BEGIN:VEVENT", `UID:${b.id}@raumplanung`, `DTSTAMP:${dtstamp}`,
      `DTSTART:${startsAt}`, `DTEND:${endsAt}`, `SUMMARY:${escape(b.title || "Platzbuchung")}`,
      `LOCATION:${escape(b.location)}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
