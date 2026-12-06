"use client"

import { Suspense, useEffect, useState } from "react"
import { Menu, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"

import { Brand } from "./brand"
import { ActiveNavList, NavList } from "./sidebar-nav"
import { focusMainContent } from "./skip-link"
import styles from "./sidebar-scroll.module.css"

/** Navigation als Drawer für Bildschirme unter 768 px. */
export function MobileNav() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return

    const breakpoint = window.matchMedia("(min-width: 48rem)")
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false)
    }
    breakpoint.addEventListener("change", closeOnDesktop)
    return () => breakpoint.removeEventListener("change", closeOnDesktop)
  }, [])

  const close = () => setOpen(false)

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon-lg"
          className="size-11 md:hidden"
          aria-label="Hauptnavigation öffnen"
        >
          <Menu aria-hidden="true" className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          if (
            typeof window.matchMedia === "function" &&
            window.matchMedia("(min-width: 48rem)").matches &&
            focusMainContent()
          ) {
            event.preventDefault()
          }
        }}
        className="max-w-[85vw] gap-0 border-sidebar-border bg-sidebar text-sidebar-foreground [--ring:var(--sidebar-ring)] data-[side=left]:h-dvh data-[side=left]:w-72"
      >
        <SheetHeader className="h-topbar shrink-0 justify-center border-b border-sidebar-border py-0 pl-5 pr-16">
          <SheetTitle className="sr-only">Hauptnavigation</SheetTitle>
          <SheetDescription className="sr-only">
            Hauptnavigation der Anwendung
          </SheetDescription>
          <Brand className="min-w-0" labelClassName="truncate" onNavigate={close} />
          <SheetClose asChild>
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label="Hauptnavigation schließen"
              className="absolute top-2.5 right-2 size-11 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
            >
              <X aria-hidden="true" className="size-5" />
            </Button>
          </SheetClose>
        </SheetHeader>
        <nav
          aria-label="Hauptnavigation"
          className={`${styles.scrollArea} min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4`}
        >
          <p aria-hidden="true" className="mb-3 px-4 text-xs font-semibold tracking-wider text-sidebar-muted uppercase">Arbeitsbereich</p>
          <Suspense fallback={<NavList variant="full" pathname={null} onNavigate={close} />}>
            <ActiveNavList variant="full" onNavigate={close} />
          </Suspense>
        </nav>
      </SheetContent>
    </Sheet>
  )
}
