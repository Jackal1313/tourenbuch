import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeftIcon } from "lucide-react";
import { PublicTourView } from "@/components/public/public-tour-view";
import { getPublicTour } from "@/lib/db/repos/public-share";
import { requireLink } from "@/lib/public-page";

export const dynamic = "force-dynamic";

/** Tour innerhalb eines Links; bei Listen-Links nur Touren, die in der Liste stehen. */
export default async function PublicShareTourPage({ params }: { params: Promise<{ token: string; tourId: string }> }) {
  const { token, tourId } = await params;
  const link = await requireLink(token);
  const tour = await getPublicTour(link, tourId);
  if (!tour) notFound();
  return (
    <div className="space-y-4">
      {link.kind === "list" && (
        <Link prefetch={false} href={`/s/${token}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-2 hover:underline">
          <ChevronLeftIcon className="size-4" aria-hidden /> Zur Liste
        </Link>
      )}
      <PublicTourView tour={tour} token={token} />
    </div>
  );
}
