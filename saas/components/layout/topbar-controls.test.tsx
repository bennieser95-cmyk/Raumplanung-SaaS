import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { UserMenu } from "./topbar-controls"

const mocks = vi.hoisted(() => ({ signOut: vi.fn() }))
vi.mock("@/app/(auth)/actions", () => ({ signOut: mocks.signOut }))
vi.mock("next/link", () => ({
  default: (props: React.ComponentProps<"a">) => <a {...props} />,
}))

describe("Benutzermenü", () => {
  beforeEach(() => {
    mocks.signOut.mockReset()
  })

  it("hat unabhängig von sichtbarem Namen und Initialen eine eindeutige Beschriftung", () => {
    render(<UserMenu name="Anna Beispiel" role="Administratorin" />)
    expect(
      screen.getByRole("button", {
        name: "Benutzermenü für Anna Beispiel, Administratorin",
      })
    ).toBeInTheDocument()
  })

  it("ermöglicht ohne geladene Profildaten die Abmeldung per Tastatur", async () => {
    mocks.signOut.mockResolvedValue(undefined)
    render(<UserMenu />)
    fireEvent.keyDown(screen.getByRole("button", { name: "Benutzermenü" }), {
      key: "Enter",
    })
    const logout = await screen.findByRole("menuitem", { name: "Abmelden" })
    expect(screen.getByRole("menuitem", { name: "Hilfe" })).toHaveAttribute("href", "/hilfe")
    logout.focus()
    fireEvent.keyDown(logout, { key: "Enter" })
    await waitFor(() => expect(mocks.signOut).toHaveBeenCalledOnce())
  })

  it("sendet das Abmeldeformular bei Auswahl per Klick genau einmal", async () => {
    mocks.signOut.mockResolvedValue(undefined)
    render(<UserMenu name="Anna Beispiel" role="Administratorin" />)
    fireEvent.keyDown(screen.getByRole("button", { name: /Benutzermenü/ }), {
      key: "Enter",
    })

    fireEvent.click(await screen.findByRole("menuitem", { name: "Abmelden" }))
    await waitFor(() => expect(mocks.signOut).toHaveBeenCalledOnce())
  })
})
