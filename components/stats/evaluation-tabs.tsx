import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/stats", label: "Statistik" },
  { href: "/peaks", label: "Gipfelbuch" },
] as const;

/** Reiter der Auswertung: Statistik und Gipfelbuch (zwei Seiten, ein Nav-Eintrag). */
export function EvaluationTabs({ active }: { active: "/stats" | "/peaks" }) {
  return (
    <nav aria-label="Auswertung" className="flex gap-1 border-b">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.href === active ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
            t.href === active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
