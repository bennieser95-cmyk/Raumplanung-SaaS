import { createClient } from "@supabase/supabase-js";
import { CalendarDateRangeError, renderCalendar, type FeedBooking } from "@/lib/workspace/calendar";

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
  if (!/^[a-f0-9]{64}$/.test(token)) return new Response("Nicht gefunden.", { status: 404, headers });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return new Response("Kalender nicht konfiguriert.", { status: 503, headers });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await supabase.rpc("calendar_feed", { p_token: token });
  if (error || !Array.isArray(data)) return new Response("Kalender nicht verfügbar.", { status: error?.code === "42501" ? 404 : error?.code === "54000" ? 429 : 503, headers });
  try {
    return new Response(renderCalendar(data as FeedBooking[]), { headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="raumplanung.ics"' } });
  } catch (error) {
    if (error instanceof CalendarDateRangeError) return new Response("Kalender nicht verfügbar.", { status: 503, headers });
    throw error;
  }
}
