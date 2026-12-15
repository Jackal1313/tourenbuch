/**
 * Hauptnavigation. Neue Bereiche hier eintragen; Header (Desktop) und
 * Bottom-Navigation (Mobil) lesen diese Liste.
 * - `mobile: "bar"`  -> direkt in der unteren Leiste (links und rechts der Mitte)
 * - `mobile: "more"` -> im "Mehr"-Menue
 * - `desktop: false` -> nicht in der Desktop-Navbar (Einstellungen: nur im Personenmenue)
 * - `badge: "strava"` -> Zaehler offener Strava-Eintraege
 */
import {
  BarChart3Icon,
  HouseIcon,
  ListIcon,
  MapIcon,
  MountainIcon,
  PlusIcon,
  RefreshCwIcon,
  SettingsIcon,
  ShieldIcon,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  mobile: "bar" | "more";
  /** Auf dem Desktop in der Navbar zeigen (Standard: ja). */
  desktop?: boolean;
  /** Weitere Pfade, bei denen der Eintrag als aktiv gilt. */
  match?: string[];
  badge?: "strava";
  /** Nur fuer Admins sichtbar. */
  adminOnly?: boolean;
}

/** Eintraege links der Mitte, in der mobilen Leiste: Touren, Karte | + | Huetten. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/tours", label: "Touren", icon: MountainIcon, mobile: "bar" },
  { href: "/map", label: "Karte", icon: MapIcon, mobile: "bar" },
  { href: "/huts", label: "Hütten", icon: HouseIcon, mobile: "bar" },
  { href: "/lists", label: "Listen", icon: ListIcon, mobile: "more" },
  { href: "/stats", label: "Auswertung", icon: BarChart3Icon, mobile: "more", match: ["/peaks"] },
  { href: "/strava/inbox", label: "Strava", icon: RefreshCwIcon, mobile: "more", match: ["/strava"], badge: "strava" },
  { href: "/settings", label: "Einstellungen", icon: SettingsIcon, mobile: "more", desktop: false },
];

/** Hervorgehobener Plus-Button (Desktop: rechts der Navigation, Mobil: Mitte der Leiste). */
export const ADD_NAV_ITEM = { href: "/tours/add", label: "Tour hinzufügen", icon: PlusIcon } as const;

export const ADMIN_NAV_ITEMS: NavItem[] = [
  { href: "/admin/invites", label: "Einladungen", icon: ShieldIcon, mobile: "more", adminOnly: true },
];

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function isItemActive(pathname: string, item: Pick<NavItem, "href" | "match">): boolean {
  return [item.href, ...(item.match ?? [])].some((h) => isActivePath(pathname, h));
}
