import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateDE, formatDuration } from "@/lib/dates";
import { formatKm, formatMeters } from "@/lib/format";
import { buildPlanComparison, planDateChanged, type PlanComparisonRow, type PlanSource } from "@/lib/plan";
import type { PlanSnapshot } from "@/lib/types";
import { cn } from "@/lib/utils";

function value(row: PlanComparisonRow, n: number | null): string {
  if (n == null) return "–";
  if (row.metric === "distanceM") return formatKm(n);
  if (row.metric === "durationS") return `${formatDuration(n)} h`;
  return formatMeters(n);
}

function diffText(row: PlanComparisonRow): string {
  if (row.diff == null) return "";
  if (row.diff === 0) return "±0";
  const sign = row.diff > 0 ? "+" : "−";
  const abs = Math.abs(row.diff);
  if (row.metric === "distanceM") return `${sign}${formatKm(abs)}`;
  if (row.metric === "durationS") return `${sign}${formatDuration(abs)} h`;
  return `${sign}${formatMeters(abs)}`;
}

/** Plan vs. Ist: Plan-Werte wurden beim Markieren als gemacht eingefroren. */
export function PlanCompareCard({ plan, actual }: { plan: PlanSnapshot; actual: PlanSource }) {
  const rows = buildPlanComparison(plan, actual);
  const dateChanged = planDateChanged(plan, actual);
  if (rows.length === 0 && !dateChanged) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Plan und Ist</CardTitle>
        <CardDescription>
          Geplant{plan.date ? ` für ${formatDateDE(plan.date)}` : ""}, tatsächlich{actual.date ? ` am ${formatDateDE(actual.date)}` : ""}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th scope="col" className="py-1.5 pr-3 font-medium" />
                <th scope="col" className="py-1.5 pr-3 text-right font-medium">Plan</th>
                <th scope="col" className="py-1.5 pr-3 text-right font-medium">Ist</th>
                <th scope="col" className="py-1.5 text-right font-medium">Differenz</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map((r) => (
                <tr key={r.metric} className="border-t">
                  <th scope="row" className="py-2 pr-3 text-left font-medium">{r.label}</th>
                  <td className="py-2 pr-3 text-right">{value(r, r.plan)}</td>
                  <td className="py-2 pr-3 text-right font-medium">{value(r, r.actual)}</td>
                  <td className={cn("py-2 text-right", r.diff != null && r.diff !== 0 && "text-glacier")}>{diffText(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
