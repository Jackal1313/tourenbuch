import type { Metadata } from "next";
import { ImportTabs } from "@/components/tours/import-tabs";
import { TourForm } from "@/components/tours/tour-form";
import { requireUser } from "@/lib/session";
import { emptyTourFormInitial } from "@/lib/tour-form-initial";

export const metadata: Metadata = { title: "Tour importieren" };

export default async function ImportPage() {
  await requireUser();
  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-semibold">Tour importieren</h1>
      <ImportTabs fileForm={<TourForm initial={emptyTourFormInitial()} />} />
    </div>
  );
}
