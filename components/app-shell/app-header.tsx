import Link from "next/link";
import { ShieldIcon } from "lucide-react";
import { StravaInboxBadge } from "@/components/strava/inbox-badge";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import type { SessionUser } from "@/lib/types";
import { DesktopNav } from "./desktop-nav";
import { Logo } from "./logo";
import { UserMenu } from "./user-menu";

export function AppHeader({ user }: { user: SessionUser }) {
  const label = user.displayName || user.name || user.email.split("@")[0];
  return (
    <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
        <Logo />
        <DesktopNav />
        <div className="ml-auto flex items-center gap-1">
          {user.isAdmin && (
            <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex">
              <Link href="/admin/invites">
                <ShieldIcon /> Admin
              </Link>
            </Button>
          )}
          <StravaInboxBadge userId={user.id} />
          <ThemeToggle />
          <UserMenu label={label} email={user.email} isAdmin={user.isAdmin} />
        </div>
      </div>
    </header>
  );
}
