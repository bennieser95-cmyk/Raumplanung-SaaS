"use client"

import Link from "next/link"
import { ChevronDown, LifeBuoy, LogOut, UserRound } from "lucide-react"

import { signOut } from "@/app/(auth)/actions"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export function UserMenu({ name, role }: { name?: string; role?: string }) {
  const displayName = name?.trim()
  const initials = displayName
    ?.split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toLocaleUpperCase("de")
  const label = displayName
    ? `Benutzermenü für ${displayName}${role ? `, ${role}` : ""}`
    : "Benutzermenü"

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          aria-label={label}
          className="h-11 gap-2 rounded-full px-1.5 lg:pr-3"
        >
          <Avatar size="lg" aria-hidden="true">
            <AvatarFallback className="bg-accent font-semibold text-primary">
              {initials || <UserRound aria-hidden="true" />}
            </AvatarFallback>
          </Avatar>
          {displayName ? (
            <span className="hidden max-w-40 flex-col items-start leading-tight lg:flex">
              <span className="max-w-full truncate text-sm font-semibold text-heading">
                {displayName}
              </span>
              {role ? <span className="text-xs text-muted-foreground">{role}</span> : null}
            </span>
          ) : null}
          <ChevronDown aria-hidden="true" className="hidden text-muted-foreground lg:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 max-w-[calc(100vw-1rem)]">
        <DropdownMenuLabel>
          <span className="block truncate">{displayName || "Konto"}</span>
          {role ? <span className="block font-normal">{role}</span> : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="min-h-11 px-3">
          <Link href="/einstellungen">
            <UserRound aria-hidden="true" />
            Profil &amp; Einstellungen
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="min-h-11 px-3">
          <Link href="/hilfe">
            <LifeBuoy aria-hidden="true" />
            Hilfe
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <form action={signOut}>
          <DropdownMenuItem asChild className="min-h-11 px-3">
            <button type="submit" className="w-full">
              <LogOut aria-hidden="true" />
              Abmelden
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
