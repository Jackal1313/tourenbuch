import type { Metadata } from "next";
import { listToursForMap } from "@/lib/db/repos/tours";
import { requireUser } from "@/lib/session";
import { MapLoader } from "./map-loader";

export const metadata: Metadata = { title: "Karte" };

export default async function MapPage() {
  const user = await requireUser();
  const tours = await listToursForMap(user.id);
  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-semibold">Karte</h1>
      <MapLoader tours={tours} />
    </div>
  );
}
