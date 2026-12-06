import Link from "next/link"
import { Bell } from "lucide-react"
import { unstable_rethrow } from "next/navigation"

import { getWorkspace } from "@/lib/workspace/actions"
import { roleLabels } from "@/components/workspace/dates"

import { MobileNav } from "./mobile-nav"
import { UserMenu } from "./topbar-controls"

export async function Topbar() {
  let data
  try {
    data = await getWorkspace()
  } catch (error) {
    unstable_rethrow(error)
  }

  const count = data?.notifications.filter((notification) => !notification.readAt).length ?? 0
  const notificationLabel = data
    ? `Benachrichtigungen, ${count} ungelesene ${count === 1 ? "Benachrichtigung" : "Benachrichtigungen"}`
    : "Benachrichtigungen"

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur print:hidden">
      <div className="mx-auto flex max-w-content items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <MobileNav />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-bold text-heading sm:text-lg">
            {data?.organization.name || "Raumplanung"}
          </p>
          <p
            className={
              data
                ? "hidden truncate text-sm text-muted-foreground sm:block"
                : "text-xs text-muted-foreground sm:text-sm"
            }
          >
            {data ? `Willkommen, ${data.currentUser.displayName}` : "Arbeitsbereich derzeit nicht verfügbar"}
          </p>
        </div>
        <Link
          href="/benachrichtigungen"
          className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-full text-heading hover:bg-muted"
        >
          <Bell aria-hidden="true" className="size-5" />
          <span className="sr-only">{notificationLabel}</span>
          {count > 0 ? (
            <span
              aria-hidden="true"
              className="absolute top-0 right-0 inline-flex min-w-5 items-center justify-center rounded-full bg-notification px-1 text-[0.6875rem] leading-5 font-semibold text-notification-foreground"
            >
              {count}
            </span>
          ) : null}
        </Link>
        <UserMenu
          name={data?.currentUser.displayName}
          role={data ? roleLabels[data.membership.role] : undefined}
        />
      </div>
    </header>
  )
}
