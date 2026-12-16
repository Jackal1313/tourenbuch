"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { EllipsisIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { ADD_NAV_ITEM, ADMIN_NAV_ITEMS, NAV_ITEMS, isActivePath, isItemActive } from "./nav-items";

/** Untere Navigationsleiste auf kleinen Bildschirmen: Touren, Karte, [+], Hütten, Mehr. */
export function MobileNav({ isAdmin, stravaPending = 0 }: { isAdmin: boolean; stravaPending?: number }) {
  const pathname = usePathname();
  const barItems = NAV_ITEMS.filter((i) => i.mobile === "bar");
  const moreItems = [...NAV_ITEMS.filter((i) => i.mobile === "more"), ...(isAdmin ? ADMIN_NAV_ITEMS : [])];
  const moreActive = moreItems.some((i) => isItemActive(pathname, i));
  const AddIcon = ADD_NAV_ITEM.icon;

  const itemClass = (active: boolean) =>
    cn(
      "flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted-foreground",
      active && "text-primary",
    );

  const link = (item: (typeof barItems)[number]) => {
    const active = isItemActive(pathname, item);
    const Icon = item.icon;
    return (
      <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={itemClass(active)}>
        <Icon className="size-5" aria-hidden />
        {item.label}
      </Link>
    );
  };

  return (
    <nav
      aria-label="Hauptnavigation"
      className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      {barItems.slice(0, 2).map(link)}
      <Link
        href={ADD_NAV_ITEM.href}
        aria-label={ADD_NAV_ITEM.label}
        aria-current={isActivePath(pathname, ADD_NAV_ITEM.href) ? "page" : undefined}
        className="flex flex-1 items-center justify-center"
      >
        <span className="-mt-4 inline-flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md ring-4 ring-card">
          <AddIcon className="size-6" aria-hidden />
        </span>
      </Link>
      {barItems.slice(2).map(link)}
      <DropdownMenu>
        <DropdownMenuTrigger className={cn(itemClass(moreActive), "relative")}>
          <EllipsisIcon className="size-5" aria-hidden />
          Mehr
          {stravaPending > 0 && <span className="absolute top-1.5 right-[calc(50%-1.1rem)] size-2 rounded-full bg-alpenglow" aria-hidden />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" className="min-w-48">
          {moreItems.map((item) => {
            const Icon = item.icon;
            return (
              <DropdownMenuItem key={item.href} asChild>
                <Link href={item.href}>
                  <Icon aria-hidden />
                  {item.label}
                  {item.badge === "strava" && stravaPending > 0 && (
                    <span className="ml-auto rounded-full bg-alpenglow px-1.5 text-[11px] leading-4 font-semibold text-alpenglow-foreground tabular-nums">
                      {stravaPending > 99 ? "99+" : stravaPending}
                    </span>
                  )}
                </Link>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}
