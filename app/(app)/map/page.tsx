import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Karte" };

export default function Page() {
  return <ComingSoon title="Karte" description="Übersichtskarte aller sichtbaren Touren." />;
}
