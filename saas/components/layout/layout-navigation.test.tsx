import type { ComponentProps, MouseEvent } from "react"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AppSidebar } from "./app-sidebar"
import { MobileNav } from "./mobile-nav"
import { NavList } from "./sidebar-nav"

vi.mock("next/navigation", () => ({ usePathname: () => "/kalender" }))
vi.mock("next/link", () => ({
  default: ({
    href,
    onNavigate,
    ...props
  }: ComponentProps<"a"> & { onNavigate?: () => void }) => (
    <a
      {...props}
      href={href}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault()
        if (
          event.button === 0 &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey
        ) {
          onNavigate?.()
        }
      }}
    />
  ),
}))

function mockDesktopBreakpoint() {
  const listeners = new Set<(event: { matches: boolean }) => void>()
  const media = {
    matches: false,
    addEventListener: vi.fn(
      (_type: string, listener: (event: { matches: boolean }) => void) =>
        listeners.add(listener)
    ),
    removeEventListener: vi.fn(
      (_type: string, listener: (event: { matches: boolean }) => void) =>
        listeners.delete(listener)
    ),
  }
  vi.stubGlobal("matchMedia", vi.fn(() => media))

  return {
    media,
    resize(matches: boolean) {
      act(() => {
        media.matches = matches
        listeners.forEach((listener) => listener({ matches }))
      })
    },
  }
}

afterEach(() => vi.unstubAllGlobals())

describe("App-Navigation", () => {
  it("bietet vor der Seitenleiste einen Sprung direkt zum fokussierten Hauptinhalt", () => {
    render(
      <>
        <AppSidebar />
        <main id="main-content"><h1>Kalender</h1></main>
      </>
    )

    const skip = screen.getByRole("link", { name: "Zum Inhalt springen" })
    expect(document.querySelector("a")).toBe(skip)
    fireEvent.click(skip)
    expect(screen.getByRole("main")).toHaveFocus()
  })

  it("überlässt modifizierte Klicks auf den Sprunglink dem Browser", () => {
    render(
      <>
        <AppSidebar />
        <main id="main-content"><h1>Kalender</h1></main>
      </>
    )
    let alreadyPrevented = true
    document.addEventListener("click", (event) => {
      alreadyPrevented = event.defaultPrevented
      event.preventDefault()
    }, { once: true })

    fireEvent.click(screen.getByRole("link", { name: "Zum Inhalt springen" }), { ctrlKey: true })
    expect(alreadyPrevented).toBe(false)
    expect(screen.getByRole("main")).not.toHaveFocus()
  })

  it("kennzeichnet den aktuellen Bereich auch auf untergeordneten Seiten", () => {
    render(<NavList variant="full" pathname="/kalender/woche" />)

    expect(screen.getByRole("link", { name: "Kalender" })).toHaveAttribute(
      "aria-current",
      "page"
    )
    expect(screen.getByRole("link", { name: "Übersicht" })).not.toHaveAttribute(
      "aria-current"
    )
  })

  it("öffnet die mobile Navigation und schließt sie mit Escape samt Fokus-Rückgabe", async () => {
    mockDesktopBreakpoint()
    render(<MobileNav />)

    const trigger = screen.getByRole("button", { name: "Hauptnavigation öffnen" })
    trigger.focus()
    fireEvent.keyDown(trigger, { key: "Enter" })
    // Ein nativer Button erzeugt beim Drücken von Enter einen Klick.
    fireEvent.click(trigger)

    const dialog = await screen.findByRole("dialog", { name: "Hauptnavigation" })
    expect(within(dialog).getByRole("link", { name: "Kalender" })).toHaveAttribute(
      "aria-current",
      "page"
    )
    expect(within(dialog).getByRole("button", { name: "Hauptnavigation schließen" })).toBeVisible()

    fireEvent.keyDown(document, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
  })

  it("schließt nach interner Navigation, aber nicht beim Öffnen eines neuen Tabs", async () => {
    mockDesktopBreakpoint()
    render(<MobileNav />)
    fireEvent.click(screen.getByRole("button", { name: "Hauptnavigation öffnen" }))

    const kalender = await screen.findByRole("link", { name: "Kalender" })
    fireEvent.click(kalender, { ctrlKey: true })
    expect(screen.getByRole("dialog", { name: "Hauptnavigation" })).toBeInTheDocument()

    fireEvent.click(kalender)
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
  })

  it("schließt beim Wechsel zur Desktopbreite und legt den Fokus auf den Inhalt", async () => {
    const { media, resize } = mockDesktopBreakpoint()
    const { unmount } = render(
      <>
        <MobileNav />
        <main id="main-content"><h1>Kalender</h1></main>
      </>
    )
    fireEvent.click(screen.getByRole("button", { name: "Hauptnavigation öffnen" }))
    expect(await screen.findByRole("dialog", { name: "Hauptnavigation" })).toBeInTheDocument()

    resize(true)
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    expect(screen.getByRole("main")).toHaveFocus()

    unmount()
    expect(media.removeEventListener).toHaveBeenCalled()
  })
})
