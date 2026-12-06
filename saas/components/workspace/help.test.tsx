import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Help } from "./admin";

vi.mock("@/lib/workspace/actions", () => ({ workspaceAction: vi.fn() }));

describe("Hilfe", () => {
  it("verlinkt vorhandene Arbeitsbereiche und öffnet Antworten", () => {
    render(<Help />);

    expect(screen.getByRole("link", { name: /Platz finden und buchen/ })).toHaveAttribute("href", "/buchen");
    expect(screen.getByRole("link", { name: /Buchung ändern oder stornieren/ })).toHaveAttribute("href", "/meine-buchungen");
    expect(screen.getByRole("link", { name: /Belegung im Kalender ansehen/ })).toHaveAttribute("href", "/kalender");
    expect(screen.getByRole("link", { name: /Arbeitsplätze im Grundriss/ })).toHaveAttribute("href", "/grundriss");

    const summary = screen.getByText("Wie funktioniert der Check-in?");
    const details = summary.closest("details");
    expect(details).not.toHaveAttribute("open");
    fireEvent.click(summary);
    expect(details).toHaveAttribute("open");
    expect(within(details!).getByText(/frühestens 15 Minuten vor Beginn/)).toBeVisible();
  });

  it("erklärt den vertraulichen Kalenderlink und den Umgang mit ungeprüfter Verfügbarkeit", () => {
    render(<Help />);

    fireEvent.click(screen.getByText("Wie abonniere ich meine Buchungen im Kalender?"));
    expect(screen.getByText(/gewährt ohne Anmeldung Lesezugriff/)).toBeVisible();
    expect(screen.getByText(/Ein neuer Link macht den bisherigen ungültig/)).toBeVisible();

    fireEvent.click(screen.getByText("Warum kann ich einen Platz nicht buchen?"));
    expect(screen.getByText(/Bei „Ungeprüft“ fehlen vollständige Belegungsdaten/)).toBeVisible();
  });
});
