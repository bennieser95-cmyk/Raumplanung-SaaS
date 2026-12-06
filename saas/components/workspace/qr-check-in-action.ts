"use server";

import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { getWorkspace, workspaceAction } from "@/lib/workspace/actions";
import type { ActionResult } from "@/lib/workspace/types";

const requestSchema = z.object({ spaceId: z.uuid(), bookingId: z.uuid() });

export async function qrCheckInAction(formData: FormData): Promise<ActionResult> {
  const parsed = requestSchema.safeParse({
    spaceId: formData.get("spaceId"),
    bookingId: formData.get("bookingId"),
  });
  if (!parsed.success) return { action: "checkIn", success: false, error: "Ungültiger Platz oder ungültige Buchung." };

  try {
    const data = await getWorkspace();
    const { spaceId, bookingId } = parsed.data;
    const booking = data.bookings.find(b =>
      b.id === bookingId && b.spaceId === spaceId && b.userId === data.currentUser.id && b.isOwn && b.status === "confirmed",
    );
    if (!data.spaces.some(space => space.id === spaceId) || !booking) {
      return { action: "checkIn", success: false, error: "Diese Buchung passt nicht zu diesem Platz oder ist nicht mehr verfügbar." };
    }

    const request = new FormData();
    request.set("action", "checkIn");
    request.set("bookingId", bookingId);
    request.set("spaceId", spaceId);
    return await workspaceAction(request);
  } catch (error) {
    unstable_rethrow(error);
    return { action: "checkIn", success: false, error: "Der Check-in konnte nicht bestätigt werden. Bitte aktualisiere die Seite und prüfe den Buchungsstatus." };
  }
}
