import Link from "next/link";
import { InboxIcon } from "lucide-react";
import { countPendingInbox } from "@/lib/db/repos/strava";

/** Kopfzeilen-Link zum Strava-Eingang mit Anzahl offener Eintraege (nur sichtbar, wenn etwas offen ist). */
export async function StravaInboxBadge({ userId }: { userId: string }) {
  let n = 0;
  try {
    n = await countPendingInbox(userId);
  } catch {
    return null;
  }
  if (n <= 0) return null;
  const label = `${n} offene Strava-${n === 1 ? "Aktivität" : "Aktivitäten"}`;
  return (
    <Link
      href="/strava/inbox"
      title={label}
      aria-label={label}
      className="relative inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
    >
      <InboxIcon className="size-4" aria-hidden />
      <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-alpenglow px-1 text-center text-[10px] leading-4 font-semibold text-alpenglow-foreground tabular-nums">
        {n > 99 ? "99+" : n}
      </span>
    </Link>
  );
}
