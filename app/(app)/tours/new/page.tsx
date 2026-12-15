import type { Metadata } from "next";
import { TourForm } from "@/components/tours/tour-form";
import { requireUser } from "@/lib/session";
import { emptyTourFormInitial } from "@/lib/tour-form-initial";

export const metadata: Metadata = { title: "Neue Tour" };

export default async function NewTourPage() {
  await requireUser();
  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-semibold">Neue Tour</h1>
      <TourForm initial={emptyTourFormInitial()} />
    </div>
  );
}
