"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDuration } from "@/lib/dates";
import { TOUR_TYPE_LABELS } from "@/lib/labels";
import type { Stats } from "@/lib/stats";

const nf0 = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];

const axis = { fontSize: 11, fill: "var(--muted-foreground)" } as const;
const tooltipStyle = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--popover-foreground)",
} as const;

interface Datum {
  label: string;
  ascentM: number;
  km: number;
  count: number;
  durationS: number;
}

function Tip({ active, payload }: { active?: boolean; payload?: { payload: Datum }[] }) {
  const d = active ? payload?.[0]?.payload : undefined;
  if (!d) return null;
  return (
    <div style={tooltipStyle} className="px-3 py-2">
      <p className="font-medium">{d.label}</p>
      <p>
        {d.count} {d.count === 1 ? "Tour" : "Touren"}
      </p>
      <p>{nf0.format(d.ascentM)} Hm</p>
      <p>{nf1.format(d.km)} km</p>
      {d.durationS > 0 && <p>{formatDuration(d.durationS)} h</p>}
    </div>
  );
}

function AscentBars({ data, label, height = 224 }: { data: Datum[]; label: string; height?: number }) {
  return (
    <div style={{ height }} className="w-full" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="label" tick={axis} stroke="var(--border)" interval={0} />
          <YAxis width={48} tick={axis} stroke="var(--border)" tickFormatter={(v: number) => nf0.format(v)} />
          <Tooltip content={<Tip />} cursor={{ fill: "var(--muted)", opacity: 0.5 }} />
          <Bar dataKey="ascentM" fill="var(--tb-alpenglow)" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function ChartCard({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const toDatum = (label: string, s: { count: number; ascentM: number; distanceM: number; durationS: number }): Datum => ({
  label,
  count: s.count,
  ascentM: s.ascentM,
  km: s.distanceM / 1000,
  durationS: s.durationS,
});

export function StatsCharts({ stats }: { stats: Stats }) {
  const months = stats.byMonth.map((m) => toDatum(MONTHS[m.month - 1]!, m));
  const years = stats.byYear.map((y) => toDatum(String(y.year), y));
  const types = stats.byType.map((t) => toDatum(TOUR_TYPE_LABELS[t.type] ?? t.type, t));
  const scope = stats.year ? String(stats.year) : "alle Jahre";

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartCard title="Höhenmeter pro Monat" hint={stats.year ? `Jahr ${stats.year}` : "Alle Jahre, nach Kalendermonat summiert"}>
        <AscentBars data={months} label={`Höhenmeter pro Monat (${scope})`} />
      </ChartCard>
      <ChartCard title="Höhenmeter pro Jahr">
        {years.length ? <AscentBars data={years} label="Höhenmeter pro Jahr" /> : <p className="text-sm text-muted-foreground">Keine Touren mit Datum.</p>}
      </ChartCard>
      <ChartCard title="Nach Tourtyp" hint="Anzahl Touren">
        <div style={{ height: Math.max(120, types.length * 36 + 24) }} className="w-full" role="img" aria-label="Touren nach Tourtyp">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={types} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={axis} stroke="var(--border)" />
              <YAxis type="category" dataKey="label" width={96} tick={axis} stroke="var(--border)" />
              <Tooltip content={<Tip />} cursor={{ fill: "var(--muted)", opacity: 0.5 }} />
              <Bar dataKey="count" fill="var(--tb-latsche)" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>
      {stats.difficulty.map((d) => (
        <ChartCard key={d.scale} title={d.label} hint="Touren je Grad">
          <div className="h-52 w-full" role="img" aria-label={`Verteilung ${d.label}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={d.grades.map((g) => ({ grade: g.grade, count: g.count }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="grade" tick={axis} stroke="var(--border)" interval={0} />
                <YAxis width={32} allowDecimals={false} tick={axis} stroke="var(--border)" />
                <Tooltip
                  formatter={(v) => [`${v} ${Number(v) === 1 ? "Tour" : "Touren"}`, "Anzahl"]}
                  contentStyle={tooltipStyle}
                  cursor={{ fill: "var(--muted)", opacity: 0.5 }}
                />
                <Bar dataKey="count" fill="var(--tb-glacier)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      ))}
    </div>
  );
}
