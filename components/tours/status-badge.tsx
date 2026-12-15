import { cn } from "@/lib/utils";
import { TOUR_STATUS_LABELS } from "@/lib/labels";
import type { TourStatus } from "@/lib/types";

/** Status laut Farbthema: gemacht = Latschengruen gefuellt, geplant = Alpengluehen umrandet, abgebrochen = Fels. */
const STYLES: Record<TourStatus, string> = {
  done: "bg-status-done text-primary-foreground border-status-done",
  planned: "bg-transparent text-status-planned border-status-planned",
  aborted: "bg-status-aborted/15 text-status-aborted border-status-aborted/40",
};

export function StatusBadge({ status, className }: { status: TourStatus; className?: string }) {
  return (
    <span
      data-status={status}
      className={cn("inline-flex h-5 items-center rounded-full border px-2 text-xs font-medium whitespace-nowrap", STYLES[status], className)}
    >
      {TOUR_STATUS_LABELS[status]}
    </span>
  );
}
