import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Gruppen" };

export default function Page() {
  return <ComingSoon title="Gruppen" description="Gruppen anlegen und Touren mit ihnen teilen." />;
}
