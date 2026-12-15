import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Hütten" };

export default function Page() {
  return <ComingSoon title="Hütten" description="Hüttenkatalog mit Besuchen, Übernachtungen und Einkehr." />;
}
