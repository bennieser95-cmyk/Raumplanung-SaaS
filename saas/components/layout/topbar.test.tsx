import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { Topbar } from "./topbar"

const mocks = vi.hoisted(() => ({ getWorkspace: vi.fn(), signOut: vi.fn() }))
vi.mock("@/lib/workspace/actions", () => ({ getWorkspace: mocks.getWorkspace }))
vi.mock("@/app/(auth)/actions", () => ({ signOut: mocks.signOut }))
vi.mock("next/navigation", () => ({ unstable_rethrow: () => undefined }))
vi.mock("next/link", () => ({
  default: (props: React.ComponentProps<"a">) => <a {...props} />,
}))
vi.mock("./mobile-nav", () => ({ MobileNav: () => null }))

describe("Kopfzeile", () => {
  beforeEach(() => {
    mocks.getWorkspace.mockReset()
  })

  it("erhält bei nicht ladbaren Arbeitsbereichsdaten einen Zugang zur Abmeldung", async () => {
    mocks.getWorkspace.mockRejectedValue(new Error("nicht verfügbar"))
    render(await Topbar())

    expect(screen.getByText("Arbeitsbereich derzeit nicht verfügbar")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Benutzermenü" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Benachrichtigungen" })).toHaveAttribute(
      "href",
      "/benachrichtigungen"
    )
  })

  it.each([
    { unread: 0, label: "Benachrichtigungen, 0 ungelesene Benachrichtigungen" },
    { unread: 1, label: "Benachrichtigungen, 1 ungelesene Benachrichtigung" },
    { unread: 2, label: "Benachrichtigungen, 2 ungelesene Benachrichtigungen" },
  ])("beschreibt $unread ungelesene Benachrichtigungen ohne Platzhalter", async ({ unread, label }) => {
    mocks.getWorkspace.mockResolvedValue({
      organization: { name: "Testorganisation" },
      currentUser: { displayName: "Anna Beispiel" },
      membership: { role: "admin" },
      notifications: [
        ...Array.from({ length: unread }, () => ({ readAt: null })),
        { readAt: "2026-01-01" },
      ],
    })
    render(await Topbar())

    expect(screen.getByRole("link", { name: label })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Benutzermenü für Anna Beispiel/ })).toBeInTheDocument()
  })
})
