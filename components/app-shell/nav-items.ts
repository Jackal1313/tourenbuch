/**
 * Hauptnavigation. Neue Bereiche hier eintragen; Header (Desktop) und
 * Bottom-Navigation (Mobil) lesen diese Liste.
 * - `mobile: "bar"`  -> direkt in der unteren Leiste (max. 4)
 * - `mobile: "more"` -> im "Mehr"-Menue
 */
import {
  BarChart3Icon,
  BookOpenIcon,
  HeartIcon,
  HouseIcon,
  MapIcon,
  MountainIcon,
  RefreshCwIcon,
  SettingsIcon,
  ShieldIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  mobile: "bar" | "more";
  /** Nur fuer Admins sichtbar. */
  adminOnly?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/tours", label: "Touren", icon: MountainIcon, mobile: "bar" },
  { href: "/map", label: "Karte", icon: MapIcon, mobile: "bar" },
  { href: "/huts", label: "Hütten", icon: HouseIcon, mobile: "bar" },
  { href: "/groups", label: "Gruppen", icon: UsersIcon, mobile: "bar" },
  { href: "/wishlist", label: "Wunschliste", icon: HeartIcon, mobile: "more" },
  { href: "/stats", label: "Statistik", icon: BarChart3Icon, mobile: "more" },
  { href: "/peaks", label: "Gipfelbuch", icon: BookOpenIcon, mobile: "more" },
  { href: "/strava", label: "Strava", icon: RefreshCwIcon, mobile: "more" },
  { href: "/settings", label: "Einstellungen", icon: SettingsIcon, mobile: "more" },
];

export const ADMIN_NAV_ITEMS: NavItem[] = [
  { href: "/admin/invites", label: "Einladungen", icon: ShieldIcon, mobile: "more", adminOnly: true },
];

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
