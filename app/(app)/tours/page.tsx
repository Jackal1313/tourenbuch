import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Touren" };

export default function Page() {
  return <ComingSoon title="Touren" description="Gemachte und geplante Touren: Liste, Filter, Detail mit Karte und Höhenprofil." />;
}
