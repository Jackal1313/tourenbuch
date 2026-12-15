"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ProfilePoint } from "@/lib/types";

interface Props {
  points: ProfilePoint[];
  /** Meldet die Distanz (m) unter dem Zeiger bzw. `null` beim Verlassen. */
  onHover: (distanceM: number | null) => void;
}

const nf = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });

/** Hoehenprofil (Recharts) mit Hover, der die Kartenposition mitfuehrt. */
export function ElevationChart({ points, onHover }: Props) {
  const data = points.map(([d, e]) => ({ km: d / 1000, e }));
  const eles = points.map((p) => p[1]);
  const min = Math.floor((Math.min(...eles) - 20) / 50) * 50;
  const max = Math.ceil((Math.max(...eles) + 20) / 50) * 50;
  return (
    <div className="h-48 w-full sm:h-56" data-testid="elevation-chart">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
          onMouseMove={(state) => {
            const i = Number(state?.activeTooltipIndex);
            const p = Number.isInteger(i) ? points[i] : undefined;
            onHover(p ? p[0] : null);
          }}
          onMouseLeave={() => onHover(null)}
        >
          <defs>
            <linearGradient id="eleFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--tb-alpenglow)" stopOpacity={0.45} />
              <stop offset="100%" stopColor="var(--tb-alpenglow)" stopOpacity={0.05} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey="km"
            type="number"
            domain={[0, "dataMax"]}
            tickFormatter={(v: number) => nf.format(v)}
            unit=" km"
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            stroke="var(--border)"
          />
          <YAxis
            domain={[min, max]}
            width={56}
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            stroke="var(--border)"
            tickFormatter={(v: number) => `${nf.format(v)} m`}
          />
          <Tooltip
            formatter={(v) => [`${nf.format(Number(v))} m`, "Höhe"]}
            labelFormatter={(l) => `${nf.format(Number(l))} km`}
            contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
            labelStyle={{ color: "var(--muted-foreground)" }}
            itemStyle={{ color: "var(--foreground)" }}
          />
          <Area type="monotone" dataKey="e" stroke="var(--tb-alpenglow)" strokeWidth={2} fill="url(#eleFill)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
