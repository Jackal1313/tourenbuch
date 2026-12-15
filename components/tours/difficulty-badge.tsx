import { gradeColor, SCALES } from "@/lib/difficulty";
import { cn } from "@/lib/utils";
import type { DifficultyScale } from "@/lib/types";

/**
 * Schwierigkeit als farbiges Badge. SAC-Wanderskala: Wegmarkierung als kleines Streifensymbol
 * (T1 gelb, T2-T3 weiss-rot-weiss, T4-T6 weiss-blau-weiss); sonst Farbverlauf nach Grad.
 */
export function DifficultyBadge({ scale, grade, className }: { scale: DifficultyScale; grade: string; className?: string }) {
  const c = gradeColor(scale, grade);
  const striped = c.marking === "white-red-white" || c.marking === "white-blue-white";
  const base = "inline-flex h-5 items-center gap-1 rounded-md border border-black/20 px-1.5 text-xs font-semibold whitespace-nowrap tabular-nums";
  if (striped) {
    return (
      <span title={SCALES[scale].label} className={cn(base, "bg-white pl-1", className)} style={{ color: c.fg }}>
        <span
          aria-hidden
          className="inline-block h-3 w-4 rounded-[2px] border border-black/25"
          style={{ background: `linear-gradient(to bottom, #fff 0 30%, ${c.stripe} 30% 70%, #fff 70% 100%)` }}
        />
        {grade}
      </span>
    );
  }
  return (
    <span title={SCALES[scale].label} className={cn(base, className)} style={{ background: c.bg, color: c.fg }}>
      {grade}
    </span>
  );
}
