import type { Metadata } from "next";
import { ComingSoon } from "@/components/coming-soon";

export const metadata: Metadata = { title: "Einstellungen" };

export default function Page() {
  return <ComingSoon title="Einstellungen" description="Profil, Anzeigename und Darstellung." />;
}
