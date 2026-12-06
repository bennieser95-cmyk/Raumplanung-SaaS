import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceData } from "@/lib/workspace/types";
import { OfficeAdmin } from "./admin";

const mocks = vi.hoisted(() => ({ action: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/workspace/actions", () => ({ workspaceAction: mocks.action }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

const data: WorkspaceData = {
  currentUser: { id: "admin", email: "admin@example.test", displayName: "Admin" },
  membership: { id: "member", userId: "admin", role: "admin", active: true },
  organization: { id: "org", name: "Test", slug: "test", defaultTimezone: "Europe/Berlin" },
  locations: [{ id: "berlin", name: "Berlin", address: "", timezone: "Europe/Berlin" }],
  floors: [
    { id: "eg", locationId: "berlin", name: "EG", sortOrder: 0, scaleMPerUnit: 1, floorHeightM: 3, elevationM: 0, geometryVersion: 0, walls: [], openings: [] },
    { id: "og", locationId: "berlin", name: "OG", sortOrder: 1, scaleMPerUnit: 1, floorHeightM: 3, elevationM: 3, geometryVersion: 0, walls: [], openings: [] },
    { id: "dg", locationId: "berlin", name: "DG", sortOrder: 2, scaleMPerUnit: 1, floorHeightM: 3, elevationM: 6, geometryVersion: 0, walls: [], openings: [] },
  ],
  zones: [
    { id: "quiet", floorId: "eg", name: "Ruhe", polygon: [], restricted: false },
    { id: "team", floorId: "eg", name: "Team", polygon: [], restricted: false },
    { id: "upstairs", floorId: "og", name: "Oben", polygon: [], restricted: false },
  ],
  spaces: [
    { id: "existing", floorId: "og", zoneId: "upstairs", name: "Fensterplatz", kind: "desk", capacity: 2, status: "active", polygon: [], position: { x: 1, y: 2 }, amenities: ["Monitor"] },
  ],
  bookings: [], blackouts: [], rules: [], members: [], teams: [], notifications: [], auditLog: [],
};

function openEditor(title: string) {
  const summary = screen.getByText(title, { selector: "summary" });
  fireEvent.click(summary);
  const form = summary.closest("details")?.querySelector("form");
  if (!form) throw new Error("Platzformular fehlt.");
  return within(form);
}

function optionValues(select: HTMLElement) {
  return within(select).getAllByRole("option").map(option => (option as HTMLOptionElement).value);
}

function selectedOption(select: HTMLElement) {
  return (select as HTMLSelectElement).selectedOptions[0];
}

function chooseOption(select: HTMLElement, name: string) {
  const option = within(select).getByRole("option", { name }) as HTMLOptionElement;
  fireEvent.change(select, { target: { value: option.value } });
}

function submitWithoutNativeValidation(select: HTMLElement) {
  const form = select.closest("form");
  if (!form) throw new Error("Platzformular fehlt.");
  fireEvent.submit(form);
}

beforeEach(() => {
  mocks.action.mockReset();
  mocks.refresh.mockReset();
  mocks.action.mockResolvedValue({ action: "saveSpace", success: false, error: "Nicht gespeichert." });
});

describe("Stockwerkformular: Standort", () => {
  const locations = [
    ...data.locations,
    { id: "hamburg", name: "Hamburg", address: "", timezone: "Europe/Berlin" },
  ];

  it("verhindert eine unbemerkte Standortänderung und bewahrt Entwurf und Serverfehler", async () => {
    mocks.action.mockResolvedValue({ action: "saveFloor", success: false, error: "Standort konnte nicht gespeichert werden." });
    const withLocations = { ...data, locations };
    const { rerender } = render(<OfficeAdmin data={withLocations} />);
    const form = openEditor("Berlin / EG");
    const location = form.getByRole("combobox", { name: "Standort des Stockwerks" });
    fireEvent.change(form.getByLabelText("Stockwerkname"), { target: { value: "Mein Entwurf" } });

    rerender(<OfficeAdmin data={{ ...withLocations, locations: [locations[1]] }} />);
    expect(location).toHaveAttribute("aria-invalid", "true");
    expect(location).toHaveAccessibleDescription(/Standort.*erneut/i);
    submitWithoutNativeValidation(location);
    expect(mocks.action).not.toHaveBeenCalled();
    expect(form.getByLabelText("Stockwerkname")).toHaveValue("Mein Entwurf");

    rerender(<OfficeAdmin data={withLocations} />);
    expect(location).toHaveAttribute("aria-invalid", "true");
    chooseOption(location, "Hamburg");
    fireEvent.click(form.getByRole("button", { name: "Stockwerk speichern" }));
    await form.findByText("Standort konnte nicht gespeichert werden.");
    expect(form.getByLabelText("Stockwerkname")).toHaveValue("Mein Entwurf");
    expect(location).toHaveValue("hamburg");
    expect((mocks.action.mock.calls[0][0] as FormData).get("locationId")).toBe("hamburg");
  });

  it("bewahrt den offenen Neuanlage-Entwurf beim Verlust des letzten Standorts", async () => {
    mocks.action.mockResolvedValue({ action: "saveFloor", success: true });
    const { rerender } = render(<OfficeAdmin data={data} />);
    const form = openEditor("+ Stockwerk anlegen");
    const location = form.getByRole("combobox", { name: "Standort des Stockwerks" });
    fireEvent.change(form.getByLabelText("Stockwerkname"), { target: { value: "Entwurf" } });
    rerender(<OfficeAdmin data={{ ...data, locations: [] }} />);

    expect(form.getByLabelText("Stockwerkname")).toHaveValue("Entwurf");
    expect(location).toHaveAttribute("aria-invalid", "true");
    submitWithoutNativeValidation(location);
    expect(mocks.action).not.toHaveBeenCalled();
    rerender(<OfficeAdmin data={data} />);
    expect(location).toHaveAttribute("aria-invalid", "true");
    chooseOption(location, "Berlin");
    fireEvent.click(form.getByRole("button", { name: "Stockwerk anlegen" }));
    await form.findByText("Gespeichert.");
    expect((mocks.action.mock.calls[0][0] as FormData).get("name")).toBe("Entwurf");
    expect((mocks.action.mock.calls[0][0] as FormData).get("locationId")).toBe("berlin");
    expect(form.getByLabelText("Stockwerkname")).toHaveValue("");
    expect(location).toHaveValue("berlin");
  });

  it("behält beim erfolgreichen Bearbeiten den gewählten Standort", async () => {
    mocks.action.mockResolvedValue({ action: "saveFloor", success: true });
    render(<OfficeAdmin data={{ ...data, locations }} />);
    const form = openEditor("Berlin / EG");
    const location = form.getByRole("combobox", { name: "Standort des Stockwerks" });
    chooseOption(location, "Hamburg");
    fireEvent.click(form.getByRole("button", { name: "Stockwerk speichern" }));
    await form.findByText("Gespeichert.");
    expect(location).toHaveValue("hamburg");
  });

  it("bewahrt die Auswahl bei unabhängigen Standortänderungen und setzt sie nach Neuanlage zurück", async () => {
    mocks.action.mockResolvedValue({ action: "saveFloor", success: true });
    const withLocations = { ...data, locations };
    const { rerender } = render(<OfficeAdmin data={withLocations} />);
    const form = openEditor("+ Stockwerk anlegen");
    const location = form.getByRole("combobox", { name: "Standort des Stockwerks" });
    chooseOption(location, "Hamburg");
    fireEvent.change(form.getByLabelText("Stockwerkname"), { target: { value: "Neue Etage" } });
    rerender(<OfficeAdmin data={{ ...withLocations, locations: [{ ...locations[0], name: "Berlin neu" }, locations[1]] }} />);
    expect(location).toHaveValue("hamburg");
    expect(location).not.toHaveAttribute("aria-invalid");
    fireEvent.click(form.getByRole("button", { name: "Stockwerk anlegen" }));
    await form.findByText("Gespeichert.");
    expect((mocks.action.mock.calls[0][0] as FormData).get("locationId")).toBe("hamburg");
    expect(location).toHaveValue("berlin");
    expect(form.getByLabelText("Stockwerkname")).toHaveValue("");
  });

  it("zeigt Nicht-Administratoren keine Stockwerkformulare", () => {
    render(<OfficeAdmin data={{ ...data, membership: { ...data.membership, role: "employee" } }} />);
    expect(screen.queryByText("+ Stockwerk anlegen")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Standort des Stockwerks", hidden: true })).not.toBeInTheDocument();
  });
});

describe("Zonenformular: Stockwerk", () => {
  it("verhindert eine unbemerkte Neuzuordnung nach Entfernen des gewählten Stockwerks", async () => {
    const { rerender } = render(<OfficeAdmin data={data} />);
    const form = openEditor("Oben · Freigegeben");
    const floor = form.getByRole("combobox", { name: "Stockwerk der Zone" });
    fireEvent.change(form.getByLabelText("Zonenname"), { target: { value: "Mein Entwurf" } });
    fireEvent.change(form.getByLabelText("Zonenpolygon (JSON-Punktliste)"), { target: { value: '[{"x":3,"y":4}]' } });

    rerender(<OfficeAdmin data={{ ...data, floors: data.floors.filter(f => f.id !== "og") }} />);
    expect(floor).toHaveAttribute("aria-invalid", "true");
    expect(floor).toHaveAccessibleDescription(/Stockwerk.*erneut/i);
    submitWithoutNativeValidation(floor);
    expect(mocks.action).not.toHaveBeenCalled();

    rerender(<OfficeAdmin data={data} />);
    expect(floor).toHaveAttribute("aria-invalid", "true");
    chooseOption(floor, "Berlin / OG");
    fireEvent.click(form.getByRole("button", { name: "Zone speichern" }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("id")).toBe("upstairs");
    expect(sent.get("floorId")).toBe("og");
    expect(sent.get("name")).toBe("Mein Entwurf");
    expect(sent.get("polygon")).toBe('[{"x":3,"y":4}]');
  });

  it("bewahrt den Neuanlage-Entwurf beim Verlust des letzten Stockwerks", async () => {
    const oneFloor = { ...data, floors: [data.floors[0]], zones: [], spaces: [] };
    const { rerender } = render(<OfficeAdmin data={oneFloor} />);
    const form = openEditor("+ Zone anlegen");
    const floor = form.getByRole("combobox", { name: "Stockwerk der Zone" });
    fireEvent.change(form.getByLabelText("Zonenname"), { target: { value: "Entwurf" } });
    fireEvent.change(form.getByRole("combobox", { name: "Zonenfreigabe" }), { target: { value: "true" } });
    rerender(<OfficeAdmin data={{ ...oneFloor, floors: [] }} />);

    expect(screen.getByText("+ Zone anlegen")).toBeInTheDocument();
    expect(form.getByLabelText("Zonenname")).toHaveValue("Entwurf");
    expect(floor).toHaveAttribute("aria-invalid", "true");
    submitWithoutNativeValidation(floor);
    expect(mocks.action).not.toHaveBeenCalled();
    rerender(<OfficeAdmin data={oneFloor} />);
    expect(floor).toHaveAttribute("aria-invalid", "true");
    chooseOption(floor, "Berlin / EG");
    fireEvent.click(form.getByRole("button", { name: "Zone anlegen" }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("floorId")).toBe("eg");
    expect(sent.get("name")).toBe("Entwurf");
    expect(sent.get("restricted")).toBe("true");
  });

  it("verlangt nach Verschieben des Stockwerks eine erneute Auswahl", () => {
    const withHamburg = { ...data, locations: [...data.locations, { id: "hamburg", name: "Hamburg", address: "", timezone: "Europe/Berlin" }] };
    const { rerender } = render(<OfficeAdmin data={withHamburg} />);
    const form = openEditor("+ Zone anlegen");
    const floor = form.getByRole("combobox", { name: "Stockwerk der Zone" });
    rerender(<OfficeAdmin data={{ ...withHamburg, floors: data.floors.map(f => f.id === "eg" ? { ...f, locationId: "hamburg" } : f) }} />);
    expect(floor).toHaveAttribute("aria-invalid", "true");
    submitWithoutNativeValidation(floor);
    expect(mocks.action).not.toHaveBeenCalled();
    chooseOption(floor, "Hamburg / EG");
    expect(floor).toHaveValue("eg");
    expect(floor).not.toHaveAttribute("aria-invalid");
  });

  it("behält beim erfolgreichen Bearbeiten das gewählte Stockwerk", async () => {
    mocks.action.mockResolvedValue({ action: "saveZone", success: true });
    render(<OfficeAdmin data={data} />);
    const form = openEditor("Ruhe · Freigegeben");
    const floor = form.getByRole("combobox", { name: "Stockwerk der Zone" });
    chooseOption(floor, "Berlin / OG");
    fireEvent.click(form.getByRole("button", { name: "Zone speichern" }));
    await form.findByText("Gespeichert.");
    expect(floor).toHaveValue("og");
  });

  it("setzt bei erfolgreicher Neuanlage das anfängliche Stockwerk zurück", async () => {
    mocks.action.mockResolvedValue({ action: "saveZone", success: true });
    render(<OfficeAdmin data={data} />);
    const form = openEditor("+ Zone anlegen");
    const floor = form.getByRole("combobox", { name: "Stockwerk der Zone" });
    fireEvent.change(form.getByLabelText("Zonenname"), { target: { value: "Neue Zone" } });
    chooseOption(floor, "Berlin / OG");
    fireEvent.click(form.getByRole("button", { name: "Zone anlegen" }));
    await form.findByText("Gespeichert.");
    expect(floor).toHaveValue("eg");
    expect((mocks.action.mock.calls[0][0] as FormData).get("floorId")).toBe("og");
  });
});

describe("Platzformular: Stockwerk und Zone", () => {
  it("zeigt bei der Neuanlage nur Zonen des anfänglichen Stockwerks und sendet die Auswahl", async () => {
    render(<OfficeAdmin data={data} />);
    const form = openEditor("+ Platz anlegen");
    const floor = form.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });

    expect(floor).toHaveValue("eg");
    expect(zone).toHaveValue("");
    expect(optionValues(zone)).toEqual(["", "quiet", "team"]);
    fireEvent.change(form.getByLabelText("Platzname"), { target: { value: "Neuer Platz" } });
    fireEvent.change(zone, { target: { value: "team" } });
    fireEvent.click(form.getByRole("button", { name: "Platz anlegen" }));

    await form.findByRole("alert");
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("action")).toBe("saveSpace");
    expect(sent.get("floorId")).toBe("eg");
    expect(sent.get("zoneId")).toBe("team");
    expect(sent.get("name")).toBe("Neuer Platz");
  });

  it("behält beim Bearbeiten eine gültige bestehende Zuordnung bei", async () => {
    render(<OfficeAdmin data={data} />);
    const form = openEditor("Fensterplatz · Arbeitsplatz · Aktiv");
    const floor = form.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });

    expect(floor).toHaveValue("og");
    expect(zone).toHaveValue("upstairs");
    expect(optionValues(zone)).toEqual(["", "upstairs"]);
    fireEvent.change(form.getByLabelText("Platzname"), { target: { value: "Fensterplatz neu" } });
    fireEvent.click(form.getByRole("button", { name: "Platz speichern" }));

    await form.findByRole("alert");
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("id")).toBe("existing");
    expect(sent.get("floorId")).toBe("og");
    expect(sent.get("zoneId")).toBe("upstairs");
    expect(form.getByLabelText("Platzname")).toHaveValue("Fensterplatz neu");
  });

  it("setzt beim Stockwerkwechsel nur die unpassende Zone zurück und bewahrt die übrigen Eingaben", async () => {
    render(<OfficeAdmin data={data} />);
    const form = openEditor("+ Platz anlegen");
    const floor = form.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    const position = '{"x":7,"y":8}';
    const polygon = '[{"x":0,"y":0},{"x":4,"y":0},{"x":0,"y":5}]';

    fireEvent.change(form.getByLabelText("Platzname"), { target: { value: "Mein Entwurf" } });
    fireEvent.change(form.getByLabelText("Platztyp"), { target: { value: "meeting_room" } });
    fireEvent.change(form.getByLabelText("Platzstatus"), { target: { value: "cleaning" } });
    fireEvent.change(form.getByLabelText("Kapazität"), { target: { value: "6" } });
    fireEvent.change(form.getByLabelText("Ausstattung (kommagetrennt)"), { target: { value: "Monitor, Dock" } });
    fireEvent.change(form.getByLabelText("Position (JSON, x/y)"), { target: { value: position } });
    fireEvent.change(form.getByLabelText("Umriss (JSON-Punktliste)"), { target: { value: polygon } });
    fireEvent.change(zone, { target: { value: "quiet" } });
    floor.focus();
    fireEvent.change(floor, { target: { value: "og" } });

    expect(floor).toHaveFocus();
    expect(zone).toHaveValue("");
    expect(optionValues(zone)).toEqual(["", "upstairs"]);
    expect(form.getByRole("status")).toHaveTextContent(/Zone.*zurückgesetzt/i);
    fireEvent.change(zone, { target: { value: "upstairs" } });
    fireEvent.change(floor, { target: { value: "eg" } });
    expect(zone).toHaveValue("");
    expect(optionValues(zone)).toEqual(["", "quiet", "team"]);
    fireEvent.change(floor, { target: { value: "og" } });
    expect(zone).toHaveValue("");
    fireEvent.change(zone, { target: { value: "upstairs" } });

    expect(form.getByLabelText("Platzname")).toHaveValue("Mein Entwurf");
    expect(form.getByLabelText("Platztyp")).toHaveValue("meeting_room");
    expect(form.getByLabelText("Platzstatus")).toHaveValue("cleaning");
    expect(form.getByLabelText("Kapazität")).toHaveValue(6);
    expect(form.getByLabelText("Ausstattung (kommagetrennt)")).toHaveValue("Monitor, Dock");
    expect(form.getByLabelText("Position (JSON, x/y)")).toHaveValue(position);
    expect(form.getByLabelText("Umriss (JSON-Punktliste)")).toHaveValue(polygon);

    fireEvent.click(form.getByRole("button", { name: "Platz anlegen" }));
    await form.findByRole("alert");
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("floorId")).toBe("og");
    expect(sent.get("zoneId")).toBe("upstairs");
    expect(sent.get("name")).toBe("Mein Entwurf");
    expect(sent.get("kind")).toBe("meeting_room");
    expect(sent.get("status")).toBe("cleaning");
    expect(sent.get("capacity")).toBe("6");
    expect(sent.get("amenities")).toBe('["Monitor","Dock"]');
    expect(sent.get("position")).toBe(position);
    expect(sent.get("polygon")).toBe(polygon);
  });

  it("erklärt ein Stockwerk ohne Zonen und erlaubt das Speichern ohne Zuordnung", async () => {
    render(<OfficeAdmin data={data} />);
    const form = openEditor("+ Platz anlegen");
    const floor = form.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    fireEvent.change(form.getByLabelText("Platzname"), { target: { value: "Dachplatz" } });
    fireEvent.change(zone, { target: { value: "quiet" } });
    fireEvent.change(floor, { target: { value: "dg" } });

    expect(zone).toBeEnabled();
    expect(zone).toHaveValue("");
    expect(optionValues(zone)).toEqual([""]);
    expect(zone).toHaveAccessibleDescription(/keine Zonen.*ohne Zone/i);
    expect(form.getByRole("status")).toHaveTextContent(/keine Zonen.*ohne Zone/i);
    fireEvent.click(form.getByRole("button", { name: "Platz anlegen" }));
    await form.findByRole("alert");
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("floorId")).toBe("dg");
    expect(sent.get("zoneId")).toBe("");

    fireEvent.change(floor, { target: { value: "eg" } });
    expect(zone).toHaveValue("");
    expect(optionValues(zone)).toEqual(["", "quiet", "team"]);
    expect(zone).not.toHaveAccessibleDescription(/keine Zonen/i);
  });

  it("erklärt bereits bei der Neuanlage eine vollständig leere Zonenliste", () => {
    render(<OfficeAdmin data={{ ...data, zones: [], spaces: [] }} />);
    const form = openEditor("+ Platz anlegen");
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    expect(zone).toHaveValue("");
    expect(optionValues(zone)).toEqual([""]);
    expect(zone).toHaveAccessibleDescription(/keine Zonen.*ohne Zone/i);
  });

  it("verlangt beim Bearbeiten einer bereits unpassenden Zuordnung eine neue Zonenauswahl", () => {
    const space = { ...data.spaces[0], zoneId: "quiet" };
    render(<OfficeAdmin data={{ ...data, spaces: [space] }} />);
    const form = openEditor("Fensterplatz · Arbeitsplatz · Aktiv");
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    expect(zone).toHaveAttribute("aria-invalid", "true");
    expect(zone).toHaveValue("");
    expect(selectedOption(zone)).toHaveTextContent(/erneut auswählen/i);
    expect(within(zone).getByRole("option", { name: "OG / Oben" })).toBeInTheDocument();
    submitWithoutNativeValidation(zone);
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("verwaltet gleichzeitig geöffnete Platzformulare und ihre Hinweise unabhängig", () => {
    render(<OfficeAdmin data={data} />);
    const newForm = openEditor("+ Platz anlegen");
    const editForm = openEditor("Fensterplatz · Arbeitsplatz · Aktiv");
    const newFloor = newForm.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const newZone = newForm.getByRole("combobox", { name: "Zugeordnete Zone" });
    const editFloor = editForm.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const editZone = editForm.getByRole("combobox", { name: "Zugeordnete Zone" });
    expect(newZone.getAttribute("aria-describedby")).not.toBe(editZone.getAttribute("aria-describedby"));

    fireEvent.change(newForm.getByLabelText("Platzname"), { target: { value: "Mein Entwurf" } });
    fireEvent.change(newFloor, { target: { value: "og" } });
    fireEvent.change(newZone, { target: { value: "upstairs" } });
    fireEvent.change(editFloor, { target: { value: "eg" } });
    expect(editZone).toHaveValue("");
    expect(optionValues(editZone)).toEqual(["", "quiet", "team"]);
    expect(newFloor).toHaveValue("og");
    expect(newZone).toHaveValue("upstairs");
    expect(newForm.getByLabelText("Platzname")).toHaveValue("Mein Entwurf");
  });

  it("verlangt nach Verschieben einer Zone auch nach einem Stockwerkwechsel eine bewusste Auswahl", async () => {
    const { rerender } = render(<OfficeAdmin data={data} />);
    const form = openEditor("+ Platz anlegen");
    const floor = form.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    fireEvent.change(form.getByLabelText("Platzname"), { target: { value: "Mein Entwurf" } });
    fireEvent.change(zone, { target: { value: "quiet" } });
    const movedZones = data.zones.map(z => z.id === "quiet" ? { ...z, floorId: "og" } : z);
    rerender(<OfficeAdmin data={{ ...data, zones: movedZones }} />);

    expect(zone).toHaveAttribute("aria-invalid", "true");
    expect(zone).toHaveAccessibleDescription(/Zone.*nicht mehr.*erneut/i);
    expect(selectedOption(zone)).toHaveTextContent(/erneut auswählen/i);
    expect(zone).toHaveValue("");
    expect(within(zone).queryByRole("option", { name: "OG / Ruhe" })).not.toBeInTheDocument();
    submitWithoutNativeValidation(zone);
    expect(mocks.action).not.toHaveBeenCalled();

    fireEvent.change(floor, { target: { value: "og" } });
    expect(zone).toHaveAttribute("aria-invalid", "true");
    expect(selectedOption(zone)).toHaveTextContent(/erneut auswählen/i);
    submitWithoutNativeValidation(zone);
    expect(mocks.action).not.toHaveBeenCalled();
    expect(form.getByLabelText("Platzname")).toHaveValue("Mein Entwurf");

    chooseOption(zone, "OG / Ruhe");
    expect(zone).toHaveValue("quiet");
    expect(zone).not.toHaveAttribute("aria-invalid");
    fireEvent.click(form.getByRole("button", { name: "Platz anlegen" }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("floorId")).toBe("og");
    expect(sent.get("zoneId")).toBe("quiet");
    expect(sent.get("name")).toBe("Mein Entwurf");
  });

  it("blockiert nach dem Entfernen der Zone bis zur ausdrücklichen Wahl von „Keine Zone“", async () => {
    const { rerender } = render(<OfficeAdmin data={data} />);
    const form = openEditor("Fensterplatz · Arbeitsplatz · Aktiv");
    const floor = form.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    fireEvent.change(form.getByLabelText("Platzname"), { target: { value: "Entwurf bleibt" } });
    fireEvent.change(form.getByLabelText("Kapazität"), { target: { value: "7" } });
    rerender(<OfficeAdmin data={{ ...data, zones: data.zones.filter(z => z.id !== "upstairs") }} />);

    expect(floor).toHaveValue("og");
    expect(zone).toBeRequired();
    expect(zone).toHaveAttribute("aria-invalid", "true");
    expect(zone).toHaveAccessibleDescription(/Zone.*nicht mehr.*erneut/i);
    expect(selectedOption(zone)).toHaveTextContent(/erneut auswählen/i);
    expect((within(zone).getByRole("option", { name: "Keine Zone" }) as HTMLOptionElement).selected).toBe(false);
    fireEvent.click(form.getByRole("button", { name: "Platz speichern" }));
    submitWithoutNativeValidation(zone);
    expect(mocks.action).not.toHaveBeenCalled();
    expect(form.getByLabelText("Platzname")).toHaveValue("Entwurf bleibt");
    expect(form.getByLabelText("Kapazität")).toHaveValue(7);

    chooseOption(zone, "Keine Zone");
    expect(zone).toHaveValue("");
    expect(zone).not.toHaveAttribute("aria-invalid");
    fireEvent.click(form.getByRole("button", { name: "Platz speichern" }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("id")).toBe("existing");
    expect(sent.get("floorId")).toBe("og");
    expect(sent.get("zoneId")).toBe("");
    expect(sent.get("name")).toBe("Entwurf bleibt");
    expect(sent.get("capacity")).toBe("7");
  });

  it("verlangt nach einem verschwundenen und wieder verfügbaren Stockwerk beide Auswahlen erneut", async () => {
    const { rerender } = render(<OfficeAdmin data={data} />);
    const form = openEditor("+ Platz anlegen");
    const floor = form.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    fireEvent.change(form.getByLabelText("Platzname"), { target: { value: "Offener Entwurf" } });
    fireEvent.change(form.getByLabelText("Position (JSON, x/y)"), { target: { value: '{"x":7,"y":8}' } });
    fireEvent.change(floor, { target: { value: "og" } });
    fireEvent.change(zone, { target: { value: "upstairs" } });
    rerender(<OfficeAdmin data={{ ...data, floors: data.floors.filter(f => f.id !== "og"), zones: data.zones.filter(z => z.id !== "upstairs") }} />);

    expect(floor).toHaveAttribute("aria-invalid", "true");
    expect(floor).toHaveAccessibleDescription(/Stockwerk.*nicht mehr.*erneut/i);
    expect(selectedOption(floor)).toHaveTextContent(/erneut auswählen/i);
    expect(zone).toBeDisabled();
    expect(zone).toHaveAttribute("aria-invalid", "true");
    submitWithoutNativeValidation(floor);
    expect(mocks.action).not.toHaveBeenCalled();
    expect(form.getByLabelText("Platzname")).toHaveValue("Offener Entwurf");
    expect(form.getByLabelText("Position (JSON, x/y)")).toHaveValue('{"x":7,"y":8}');

    rerender(<OfficeAdmin data={data} />);
    expect(floor).toHaveAttribute("aria-invalid", "true");
    expect(zone).toHaveAttribute("aria-invalid", "true");
    submitWithoutNativeValidation(floor);
    expect(mocks.action).not.toHaveBeenCalled();
    chooseOption(floor, "Berlin / OG");
    expect(zone).toBeEnabled();
    expect(zone).toHaveAttribute("aria-invalid", "true");
    submitWithoutNativeValidation(zone);
    expect(mocks.action).not.toHaveBeenCalled();
    chooseOption(zone, "OG / Oben");
    fireEvent.click(form.getByRole("button", { name: "Platz anlegen" }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("floorId")).toBe("og");
    expect(sent.get("zoneId")).toBe("upstairs");
    expect(sent.get("name")).toBe("Offener Entwurf");
    expect(sent.get("position")).toBe('{"x":7,"y":8}');
  });

  it("erkennt ein an einen anderen Standort verschobenes Stockwerk und erhält eine unveränderte Zone", async () => {
    const withHamburg: WorkspaceData = {
      ...data,
      locations: [...data.locations, { id: "hamburg", name: "Hamburg", address: "", timezone: "Europe/Berlin" }],
    };
    const { rerender } = render(<OfficeAdmin data={withHamburg} />);
    const form = openEditor("+ Platz anlegen");
    const floor = form.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    fireEvent.change(form.getByLabelText("Platzname"), { target: { value: "Mobiler Entwurf" } });
    fireEvent.change(zone, { target: { value: "quiet" } });
    const movedFloors = data.floors.map(f => f.id === "eg" ? { ...f, locationId: "hamburg" } : f);
    rerender(<OfficeAdmin data={{ ...withHamburg, floors: movedFloors }} />);

    expect(floor).toHaveAttribute("aria-invalid", "true");
    expect(floor).toHaveAccessibleDescription(/Stockwerk.*(?:verschoben|nicht mehr).*erneut/i);
    expect(zone).toBeDisabled();
    submitWithoutNativeValidation(floor);
    expect(mocks.action).not.toHaveBeenCalled();

    chooseOption(floor, "Hamburg / EG");
    expect(floor).toHaveValue("eg");
    expect(zone).toHaveValue("quiet");
    expect(form.getByLabelText("Platzname")).toHaveValue("Mobiler Entwurf");
    fireEvent.click(form.getByRole("button", { name: "Platz anlegen" }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("floorId")).toBe("eg");
    expect(sent.get("zoneId")).toBe("quiet");
  });

  it("bewahrt den offenen Neuanlage-Entwurf, wenn das letzte Stockwerk verschwindet", async () => {
    const oneFloor = { ...data, floors: [data.floors[0]], zones: data.zones.filter(z => z.floorId === "eg"), spaces: [] };
    const { rerender } = render(<OfficeAdmin data={oneFloor} />);
    const form = openEditor("+ Platz anlegen");
    const floor = form.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    fireEvent.change(form.getByLabelText("Platzname"), { target: { value: "Nicht verlieren" } });
    fireEvent.change(form.getByLabelText("Ausstattung (kommagetrennt)"), { target: { value: "Dock" } });
    fireEvent.change(zone, { target: { value: "quiet" } });
    rerender(<OfficeAdmin data={{ ...oneFloor, floors: [], zones: [] }} />);

    expect(form.getByLabelText("Platzname")).toHaveValue("Nicht verlieren");
    expect(form.getByLabelText("Ausstattung (kommagetrennt)")).toHaveValue("Dock");
    expect(floor).toHaveAttribute("aria-invalid", "true");
    expect(zone).toBeDisabled();
    submitWithoutNativeValidation(floor);
    expect(mocks.action).not.toHaveBeenCalled();

    rerender(<OfficeAdmin data={{ ...oneFloor, zones: [] }} />);
    expect(floor).toHaveAttribute("aria-invalid", "true");
    chooseOption(floor, "Berlin / EG");
    expect(zone).toHaveAttribute("aria-invalid", "true");
    chooseOption(zone, "Keine Zone");
    fireEvent.click(form.getByRole("button", { name: "Platz anlegen" }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("floorId")).toBe("eg");
    expect(sent.get("zoneId")).toBe("");
    expect(sent.get("name")).toBe("Nicht verlieren");
    expect(sent.get("amenities")).toBe('["Dock"]');
  });

  it("bewahrt gültige Auswahlen bei Änderungen anderer Stockwerke und Zonen", async () => {
    const { rerender } = render(<OfficeAdmin data={data} />);
    const form = openEditor("Fensterplatz · Arbeitsplatz · Aktiv");
    const floor = form.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    fireEvent.change(form.getByLabelText("Platzname"), { target: { value: "Unberührt" } });
    const otherFloors = data.floors.map(f => f.id === "eg" ? { ...f, name: "Neues EG" } : f);
    const otherZones = data.zones.map(z => z.id === "quiet" ? { ...z, floorId: "dg" } : z);
    rerender(<OfficeAdmin data={{ ...data, floors: otherFloors, zones: otherZones }} />);

    expect(floor).toHaveValue("og");
    expect(zone).toHaveValue("upstairs");
    expect(floor).not.toHaveAttribute("aria-invalid");
    expect(zone).not.toHaveAttribute("aria-invalid");
    fireEvent.click(form.getByRole("button", { name: "Platz speichern" }));
    await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
    const sent = mocks.action.mock.calls[0][0] as FormData;
    expect(sent.get("floorId")).toBe("og");
    expect(sent.get("zoneId")).toBe("upstairs");
    expect(sent.get("name")).toBe("Unberührt");
  });

  it("stellt nach erfolgreicher Neuanlage das anfängliche Stockwerk und dessen Zonen wieder her", async () => {
    mocks.action.mockResolvedValue({ action: "saveSpace", success: true });
    render(<OfficeAdmin data={data} />);
    const form = openEditor("+ Platz anlegen");
    const floor = form.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    fireEvent.change(form.getByLabelText("Platzname"), { target: { value: "Neuer Platz" } });
    fireEvent.change(floor, { target: { value: "og" } });
    fireEvent.change(zone, { target: { value: "upstairs" } });
    fireEvent.click(form.getByRole("button", { name: "Platz anlegen" }));

    await form.findByText("Gespeichert.");
    await waitFor(() => {
      expect(floor).toHaveValue("eg");
      expect(zone).toHaveValue("");
      expect(optionValues(zone)).toEqual(["", "quiet", "team"]);
    });
  });

  describe("Stockwerkformular: geometrische Grenzen", () => {
    it("akzeptiert genau die zulässigen Raumhöhen und Maßstäbe", async () => {
      mocks.action.mockResolvedValue({ action: "saveFloor", success: false, error: "Nicht gespeichert." });
      render(<OfficeAdmin data={data} />);
      const form = openEditor("+ Stockwerk anlegen");
      const height = form.getByLabelText("Raumhöhe (Meter)") as HTMLInputElement;
      const scale = form.getByLabelText("Maßstab (Meter pro Einheit)") as HTMLInputElement;
      fireEvent.change(form.getByLabelText("Stockwerkname"), { target: { value: "Neue Etage" } });

      for (const [value, valid] of [["0.9", false], ["1", true], ["100", true], ["100.1", false]] as const) {
        fireEvent.change(height, { target: { value } });
        expect(height.checkValidity()).toBe(valid);
      }
      fireEvent.click(form.getByRole("button", { name: "Stockwerk anlegen" }));
      expect(mocks.action).not.toHaveBeenCalled();

      fireEvent.change(height, { target: { value: "100" } });
      for (const [value, valid] of [["0.0000009", false], ["0.000001", true], ["0.00001", true], ["100", true], ["100.000001", false]] as const) {
        fireEvent.change(scale, { target: { value } });
        expect(scale.checkValidity()).toBe(valid);
      }
      fireEvent.click(form.getByRole("button", { name: "Stockwerk anlegen" }));
      expect(mocks.action).not.toHaveBeenCalled();

      fireEvent.change(scale, { target: { value: "0.000001" } });
      fireEvent.click(form.getByRole("button", { name: "Stockwerk anlegen" }));
      await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
      const sent = mocks.action.mock.calls[0][0] as FormData;
      expect(sent.get("action")).toBe("saveFloor");
      expect(sent.get("floorHeightM")).toBe("100");
      expect(sent.get("scaleMPerUnit")).toBe("0.000001");
    });
  });

  it("behält nach erfolgreichem Bearbeiten das gespeicherte Stockwerk und die gewählte Zone", async () => {
    mocks.action.mockResolvedValue({ action: "saveSpace", success: true });
    const { rerender } = render(<OfficeAdmin data={data} />);
    const form = openEditor("Fensterplatz · Arbeitsplatz · Aktiv");
    const floor = form.getByRole("combobox", { name: "Stockwerk des Platzes" });
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    fireEvent.change(floor, { target: { value: "eg" } });
    fireEvent.change(zone, { target: { value: "team" } });
    fireEvent.click(form.getByRole("button", { name: "Platz speichern" }));

    await form.findByText("Gespeichert.");
    await waitFor(() => {
      expect(floor).toHaveValue("eg");
      expect(zone).toHaveValue("team");
      expect(optionValues(zone)).toEqual(["", "quiet", "team"]);
    });
    const updatedSpace = { ...data.spaces[0], floorId: "eg", zoneId: "team" };
    rerender(<OfficeAdmin data={{ ...data, spaces: [updatedSpace] }} />);
    expect(floor).toHaveValue("eg");
    expect(zone).toHaveValue("team");
  });

  it("behält nach erfolgreichem Speichern eine unveränderte gültige Zone", async () => {
    mocks.action.mockResolvedValue({ action: "saveSpace", success: true });
    render(<OfficeAdmin data={data} />);
    const form = openEditor("Fensterplatz · Arbeitsplatz · Aktiv");
    const zone = form.getByRole("combobox", { name: "Zugeordnete Zone" });
    fireEvent.change(form.getByLabelText("Platzname"), { target: { value: "Fensterplatz neu" } });
    fireEvent.click(form.getByRole("button", { name: "Platz speichern" }));
    await form.findByText("Gespeichert.");
    expect(zone).toHaveValue("upstairs");
  });
});
