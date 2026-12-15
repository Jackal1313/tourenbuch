import { cn } from "@/lib/utils";
import { TOUR_ABORTED_LABEL, TOUR_STATUS_LABELS } from "@/lib/labels";
import type { TourStatus } from "@/lib/types";

/** Status laut Farbthema: gemacht = Latschengruen gefuellt, Idee = Alpengluehen umrandet, abgebrochen = Fels. */
const STYLES: Record<TourStatus | "aborted", string> = {
  done: "bg-status-done text-primary-foreground border-status-done",
  idea: "bg-transparent text-status-idea border-status-idea",
  aborted: "bg-status-aborted/15 text-status-aborted border-status-aborted/40",
};

/** Statusbadge; gemachte Touren mit `aborted` zeigen "Abgebrochen". */
export function StatusBadge({ status, aborted = false, className }: { status: TourStatus; aborted?: boolean; className?: string }) {
  const key = status === "done" && aborted ? "aborted" : status;
  return (
    <span
      data-status={key}
      className={cn("inline-flex h-5 items-center rounded-full border px-2 text-xs font-medium whitespace-nowrap", STYLES[key], className)}
    >
      {key === "aborted" ? TOUR_ABORTED_LABEL : TOUR_STATUS_LABELS[status]}
    </span>
  );
}
