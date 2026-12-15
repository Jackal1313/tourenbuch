import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { canEditCustomHut } from "@/lib/authz";
import { CustomHutForm } from "@/components/huts/custom-hut-form";
import { getCustomHut } from "@/lib/db/repos/huts";
import { slugToRef } from "@/lib/hut-utils";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Hütte bearbeiten" };

export default async function EditHutPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser();
  const { slug } = await params;
  const ref = slugToRef(slug);
  if (!ref?.startsWith("custom:")) notFound();
  const row = await getCustomHut(ref.slice(7));
  if (!row || !canEditCustomHut(user, row)) notFound();
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Link href={`/huts/${slug}`} className="text-sm text-muted-foreground underline-offset-2 hover:underline">
          ← {row.name}
        </Link>
        <h1 className="text-3xl font-semibold">Hütte bearbeiten</h1>
      </div>
      <div className="max-w-2xl">
        <CustomHutForm
          hut={{ id: row.id, name: row.name, lat: row.lat, lon: row.lon, ele: row.ele, type: row.type, mountainRange: row.mountainRange, website: row.website, notes: row.notes }}
        />
      </div>
    </div>
  );
}
