import { Suspense } from "react"

import { TooltipProvider } from "@/components/ui/tooltip"

import { Brand } from "./brand"
import { ActiveNavList, NavList } from "./sidebar-nav"
import { SkipLink } from "./skip-link"
import styles from "./sidebar-scroll.module.css"

/**
 * Seitenleiste für Tablet (≥ 768 px, schmale Icon-Leiste mit Tooltips)
 * und Desktop (≥ 1024 px, volle Breite mit Beschriftung).
 * Auf Mobilgeräten übernimmt die MobileNav (Sheet) die Navigation.
 */
export function AppSidebar() {
  return (
    <TooltipProvider>
      <SkipLink />
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-sidebar-rail flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground [--ring:var(--sidebar-ring)] md:flex lg:w-sidebar">
        <div className="flex h-topbar shrink-0 items-center justify-center border-b border-sidebar-border px-3 lg:justify-start lg:px-6">
          <Brand
            className="justify-center lg:justify-start"
            labelClassName="sr-only lg:not-sr-only"
          />
        </div>

        <div className={`${styles.scrollArea} min-h-0 flex-1 overflow-y-auto px-3 py-4 lg:px-4`}>
          <p aria-hidden="true" className="mb-3 hidden px-4 text-xs font-semibold tracking-wider text-sidebar-muted uppercase lg:block">Arbeitsbereich</p>
          <nav aria-label="Hauptnavigation" className="lg:hidden">
            <Suspense fallback={<NavList variant="rail" pathname={null} />}>
              <ActiveNavList variant="rail" />
            </Suspense>
          </nav>
          <nav aria-label="Hauptnavigation" className="hidden lg:block">
            <Suspense fallback={<NavList variant="full" pathname={null} />}>
              <ActiveNavList variant="full" />
            </Suspense>
          </nav>
        </div>

        <p className="hidden border-t border-sidebar-border px-6 py-4 text-xs text-sidebar-muted lg:block">
          Dein Büro. Gemeinsam geplant.
        </p>
      </aside>
    </TooltipProvider>
  )
}
