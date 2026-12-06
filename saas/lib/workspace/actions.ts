"use server";

import type { ActionResult, BookingAvailabilityResult, FloorGeometryVersionPageResult, FloorGeometryVersionResult, WorkspaceData } from "./types";
import { cache } from "react";
import { unstable_rethrow } from "next/navigation";

const cachedWorkspace = cache(async () => {
  const { loadWorkspace } = await import("./service");
  return loadWorkspace();
});

export async function getWorkspace(): Promise<WorkspaceData> {
  return cachedWorkspace();
}

export async function workspaceAction(formData: FormData): Promise<ActionResult> {
  const { executeWorkspaceAction } = await import("./service");
  return executeWorkspaceAction(formData);
}

export async function getBookingAvailability(startsAt: string, endsAt: string): Promise<BookingAvailabilityResult> {
  try {
    const { loadBookingAvailability } = await import("./service");
    return { success: true, availability: await loadBookingAvailability(startsAt, endsAt) };
  } catch (error) {
    unstable_rethrow(error);
    return { success: false, error: "Verfügbarkeit konnte nicht geprüft werden. Bitte Verbindung und Anmeldung prüfen und erneut versuchen." };
  }
}

export async function getFloorGeometryVersions(floorId: string, before: number | null): Promise<FloorGeometryVersionPageResult> {
  try {
    const { loadFloorGeometryVersions } = await import("./service");
    return { success: true, page: await loadFloorGeometryVersions(floorId, before) };
  } catch (error) {
    unstable_rethrow(error);
    return { success: false, error: "Geometrieversionen konnten nicht geladen werden. Bitte Stockwerk, Anmeldung und Berechtigung prüfen." };
  }
}

export async function getFloorGeometryVersion(floorId: string, version: number): Promise<FloorGeometryVersionResult> {
  try {
    const { loadFloorGeometryVersion } = await import("./service");
    return { success: true, version: await loadFloorGeometryVersion(floorId, version) };
  } catch (error) {
    unstable_rethrow(error);
    return { success: false, error: "Geometrieversion konnte nicht geladen werden. Bitte Stockwerk, Anmeldung und Berechtigung prüfen." };
  }
}
