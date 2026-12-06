/** Resolve a wall-clock input in an IANA zone; do not silently shift DST gaps/folds. */
export function zonedTimeToIso(date: string, time: string, timezone: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) throw new Error("Datum und Uhrzeit vollständig angeben.");
  const [year, month, day] = date.split("-").map(Number), [hour, minute] = time.split(":").map(Number);
  const utc = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59)
    throw new Error("Ungültiges Datum oder Uhrzeit.");
  const formatter = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const components = (ms: number) => {
    const parts = formatter.formatToParts(new Date(ms));
    const get = (name: string) => Number(parts.find(p => p.type === name)?.value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  };
  const offsets = new Set<number>();
  for (let h = -36; h <= 36; h += 6) {
    const probe = utc + h * 3600000;
    offsets.add(components(probe) - probe);
  }
  const matches = [...offsets].map(offset => utc - offset).filter(ms => components(ms) === utc);
  if (!matches.length) throw new Error("Diese Uhrzeit existiert wegen der Zeitumstellung nicht.");
  if (matches.length > 1) throw new Error("Diese Uhrzeit ist wegen der Zeitumstellung doppeldeutig. Bitte eine andere Uhrzeit wählen.");
  return new Date(matches[0]).toISOString();
}

export function dateInZone(timezone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (name: string) => parts.find(p => p.type === name)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
