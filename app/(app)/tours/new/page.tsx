import type { Metadata } from "next";
import { TourForm } from "@/components/tours/tour-form";
import { listGroupOptions } from "@/lib/db/repos/groups";
import { requireUser } from "@/lib/session";
import { emptyTourFormInitial } from "@/lib/tour-form-initial";

export const metadata: Metadata = { title: "Neue Tour" };

export default async function NewTourPage() {
  const user = await requireUser();
  const groups = await listGroupOptions(user.id);
  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-semibold">Neue Tour</h1>
      <TourForm initial={emptyTourFormInitial()} groups={groups} />
    </div>
  );
}
