"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { ADD_NAV_ITEM, NAV_ITEMS, isActivePath, isItemActive } from "./nav-items";

export function DesktopNav() {
  const pathname = usePathname();
  const AddIcon = ADD_NAV_ITEM.icon;
  return (
    <nav aria-label="Hauptnavigation" className="hidden items-center gap-1 lg:flex">
      {NAV_ITEMS.filter((i) => i.desktop !== false).map((item) => {
        const active = isItemActive(pathname, item);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
              active && "bg-accent text-accent-foreground",
            )}
          >
            {item.label}
          </Link>
        );
      })}
      <Link
        href={ADD_NAV_ITEM.href}
        aria-current={isActivePath(pathname, ADD_NAV_ITEM.href) ? "page" : undefined}
        className="ml-2 inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
      >
        <AddIcon className="size-4" aria-hidden /> {ADD_NAV_ITEM.label}
      </Link>
    </nav>
  );
}
