import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Strava" };

export default function Page() {
  return <ComingSoon title="Strava" description="Strava verbinden und Aktivitäten aus dem Eingang übernehmen." />;
}
