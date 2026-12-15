import type { Metadata } from "next";
import { ImportTabs } from "@/components/tours/import-tabs";
import { TourForm } from "@/components/tours/tour-form";
import { listGroupOptions } from "@/lib/db/repos/groups";
import { requireUser } from "@/lib/session";
import { emptyTourFormInitial } from "@/lib/tour-form-initial";

export const metadata: Metadata = { title: "Tour importieren" };

export default async function ImportPage() {
  const user = await requireUser();
  const groups = await listGroupOptions(user.id);
  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-semibold">Tour importieren</h1>
      <ImportTabs groups={groups} fileForm={<TourForm initial={emptyTourFormInitial()} groups={groups} />} />
    </div>
  );
}
