import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Statistik" };

export default function Page() {
  return <ComingSoon title="Statistik" description="Kennzahlen, Gipfelbuch und Hüttenbuch." />;
}
