import type { Metadata } from "next";
import { TourForm } from "@/components/tours/tour-form";
import { requireUser } from "@/lib/session";
import { emptyTourFormInitial } from "@/lib/tour-form-initial";

export const metadata: Metadata = { title: "Neue Tour" };

/** Manueller Weg (Notfall). `?status=idea|done` (Standard: gemacht). */
export default async function NewTourPage({ searchParams }: { searchParams: Promise<{ status?: string | string[] }> }) {
  await requireUser();
  const raw = (await searchParams).status;
  const status = (Array.isArray(raw) ? raw[0] : raw) === "idea" ? "idea" : "done";
  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-semibold">{status === "idea" ? "Neue Tourenidee" : "Neue Tour"}</h1>
      <TourForm initial={emptyTourFormInitial(status)} />
    </div>
  );
}
