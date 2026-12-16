import type { Metadata } from "next";
import { TourForm } from "@/components/tours/tour-form";
import { getPeakById } from "@/lib/peaks";
import { requireUser } from "@/lib/session";
import { emptyTourFormInitial } from "@/lib/tour-form-initial";

export const metadata: Metadata = { title: "Neue Tour" };

/** Manueller Weg (Notfall). `?status=idea|done` (Standard: gemacht). */
export default async function NewTourPage({ searchParams }: { searchParams: Promise<{ status?: string | string[]; peak?: string | string[] }> }) {
  await requireUser();
  const sp = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const status = first(sp.status) === "idea" ? "idea" : "done";
  const initial = emptyTourFormInitial(status);
  // `?peak=<OSM-ID>` (Gipfelbuch): Gipfel und Titel vorbelegen
  const peakId = Number(first(sp.peak));
  const peak = Number.isInteger(peakId) && peakId > 0 ? getPeakById(peakId) : null;
  if (peak) {
    initial.title = peak.name;
    initial.maxAltM = peak.ele != null ? String(peak.ele) : "";
    initial.peaks = [{ osmId: peak.id, name: peak.name, ele: peak.ele, up: null, down: null, showDown: false }];
  }
  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-semibold">{status === "idea" ? "Neue Tourenidee" : "Neue Tour"}</h1>
      <TourForm initial={initial} />
    </div>
  );
}
