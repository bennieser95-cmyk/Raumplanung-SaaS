import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionResult } from "@/lib/workspace/types";
import { ActionForm, TextField } from "./common";

const mocks = vi.hoisted(() => ({ action: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/workspace/actions", () => ({ workspaceAction: mocks.action }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

describe("Workspace-Mutationen", () => {
  beforeEach(() => { mocks.action.mockReset(); mocks.refresh.mockReset(); });

  it("zeigt eine serverseitig abgelehnte Buchung sichtbar an und bestätigt keinen Erfolg", async () => {
    mocks.action.mockResolvedValue({ action: "book", success: false, error: "Dieser Platz wurde inzwischen gebucht." });
    render(<ActionForm action="book" submit="Buchen" values={{ spaceId: "space-1" }}><TextField label="Titel" name="title" defaultValue="Fokuszeit" /></ActionForm>);
    fireEvent.change(screen.getByLabelText("Titel"), { target: { value: "Eingegebener Titel" } });
    fireEvent.click(screen.getByRole("button", { name: "Buchen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Dieser Platz wurde inzwischen gebucht.");
    expect(screen.getByLabelText("Titel")).toHaveValue("Eingegebener Titel");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
    const form = mocks.action.mock.calls[0][0] as FormData;
    expect(form.get("action")).toBe("book");
    expect(form.get("spaceId")).toBe("space-1");
    expect(form.get("title")).toBe("Eingegebener Titel");
  });

  it("zeigt Eingabefehler vor der Servermutation an", async () => {
    render(<ActionForm action="book" submit="Prüfen" transform={() => { throw new Error("Uhrzeit existiert nicht."); }}><TextField label="Titel" name="title" /></ActionForm>);
    fireEvent.change(screen.getByLabelText("Titel"), { target: { value: "Mein Entwurf" } });
    fireEvent.click(screen.getByRole("button", { name: "Prüfen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Uhrzeit existiert nicht.");
    expect(screen.getByLabelText("Titel")).toHaveValue("Mein Entwurf");
    expect(mocks.action).not.toHaveBeenCalled();
  });

  it("setzt Formulare erst nach einer bestätigten Änderung zurück", async () => {
    mocks.action.mockResolvedValue({ action: "book", success: true });
    render(<ActionForm action="book" submit="Buchen"><TextField label="Titel" name="title" defaultValue="Fokuszeit" /></ActionForm>);
    fireEvent.change(screen.getByLabelText("Titel"), { target: { value: "Mein Entwurf" } });
    fireEvent.click(screen.getByRole("button", { name: "Buchen" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Gespeichert.");
    expect(screen.getByLabelText("Titel")).toHaveValue("Fokuszeit");
  });

  it("sendet während einer ausstehenden Änderung keine zweite Anfrage", async () => {
    let complete: (result: ActionResult) => void = () => { throw new Error("Anfrage wurde nicht gestartet."); };
    const request = new Promise<ActionResult>(resolve => { complete = resolve; });
    mocks.action.mockReturnValue(request);
    render(<ActionForm action="book" submit="Buchen" />);
    const form = screen.getByRole("button", { name: "Buchen" }).closest("form");
    if (!form) throw new Error("Formular fehlt.");
    act(() => { fireEvent.submit(form); fireEvent.submit(form); });
    expect(mocks.action).toHaveBeenCalledOnce();
    await act(async () => { complete({ action: "book", success: false }); await request; });
  });

  it("bestätigt eine gespeicherte Einladung als Link, nicht als versendete E-Mail", async () => {
    const path = `/einladung/${"a".repeat(64)}`;
    mocks.action.mockResolvedValue({ action: "inviteMember", success: true, data: { invitationUrl: path } });
    render(<ActionForm action="inviteMember" submit="Einladen" />);
    fireEvent.click(screen.getByRole("button", { name: "Einladen" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Link sicher weitergeben");
    const link = `${window.location.origin}${path}`;
    expect(screen.getByRole("link")).toHaveAttribute("href", link);
    expect(screen.getByRole("link")).toHaveTextContent(link);
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
  });

  it("meldet eine erstellte Einladung ohne gültigen lokalen Einladungslink ausdrücklich", async () => {
    mocks.action.mockResolvedValue({ action: "inviteMember", success: true, data: { invitationUrl: "https://example.invalid/einladung/token" } });
    render(<ActionForm action="inviteMember" submit="Einladen" />);
    fireEvent.click(screen.getByRole("button", { name: "Einladen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Einladung wurde erstellt, aber der Link konnte nicht angezeigt werden.");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
