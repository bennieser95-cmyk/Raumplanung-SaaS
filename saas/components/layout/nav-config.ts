import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CalendarCheck,
  LayoutDashboard,
  LifeBuoy,
  MapPin,
  Settings,
  Users,
  Map,
  PenTool,
  ShieldCheck,
  CalendarX,
  type LucideIcon,
} from "lucide-react"

export type NavItem = {
  href: string
  label: string
  icon: LucideIcon
  /** Optionaler serverseitig geladener Zähler. */
  badge?: number
}

export const mainNav: NavItem[] = [
  { href: "/dashboard", label: "Übersicht", icon: LayoutDashboard },
  { href: "/buchen", label: "Platz buchen", icon: MapPin },
  { href: "/meine-buchungen", label: "Meine Buchungen", icon: CalendarCheck },
  { href: "/kalender", label: "Kalender", icon: CalendarDays },
  { href: "/grundriss", label: "Grundriss", icon: Map },
  { href: "/mitarbeiter", label: "Mitarbeiter & Teams", icon: Users },
  { href: "/berichte", label: "Berichte & Analysen", icon: BarChart3 },
  { href: "/buero-verwalten", label: "Büro verwalten", icon: Building2 },
  { href: "/editor", label: "Grundriss-Editor", icon: PenTool },
  { href: "/regeln", label: "Buchungsregeln", icon: ShieldCheck },
  { href: "/sperrzeiten", label: "Sperrzeiten", icon: CalendarX },
  { href: "/einstellungen", label: "Einstellungen", icon: Settings },
  {
    href: "/benachrichtigungen",
    label: "Benachrichtigungen",
    icon: Bell,
  },
  { href: "/hilfe", label: "Hilfe", icon: LifeBuoy },
]

export function isActivePath(pathname: string | null, href: string): boolean {
  if (!pathname) return false
  return pathname === href || pathname.startsWith(`${href}/`)
}
