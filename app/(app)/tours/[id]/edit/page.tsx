import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TourForm } from "@/components/tours/tour-form";
import { listGroupOptions } from "@/lib/db/repos/groups";
import { getOwnTourShareGroupIds, getTourDetail } from "@/lib/db/repos/tours";
import { requireUser } from "@/lib/session";
import { tourToFormInitial } from "@/lib/tour-form-initial";

export const metadata: Metadata = { title: "Tour bearbeiten" };

export default async function EditTourPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const detail = await getTourDetail(user.id, id);
  if (!detail || !detail.canEdit) notFound();
  const [groups, shareIds] = await Promise.all([listGroupOptions(user.id), getOwnTourShareGroupIds(user.id, id)]);
  return (
    <div className="space-y-5">
      <h1 className="text-3xl font-semibold">Tour bearbeiten</h1>
      <TourForm initial={await tourToFormInitial(detail, shareIds)} groups={groups} />
    </div>
  );
}
