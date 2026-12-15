import Link from "next/link";
import { MountainSnowIcon } from "lucide-react";

/** Platzhalter-Logo, bis `public/logo.svg` existiert (PLAN.md "Logo & Farbthema"). */
export function Logo() {
  return (
    <Link href="/tours" className="flex items-center gap-2 font-heading text-xl font-semibold text-primary">
      <MountainSnowIcon className="size-6" aria-hidden />
      <span>Tourenbuch</span>
    </Link>
  );
}
