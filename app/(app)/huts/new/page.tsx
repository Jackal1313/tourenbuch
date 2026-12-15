import type { Metadata } from "next";
import Link from "next/link";
import { CustomHutForm } from "@/components/huts/custom-hut-form";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Neue Hütte" };

export default async function NewHutPage() {
  await requireUser();
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Link href="/huts" className="text-sm text-muted-foreground underline-offset-2 hover:underline">
          ← Alle Hütten
        </Link>
        <h1 className="text-3xl font-semibold">Neue Hütte</h1>
        <p className="text-sm text-muted-foreground">Für Almen, Gasthäuser, Biwaks oder Hütten, die im Katalog fehlen. Der Eintrag ist für alle Nutzer sichtbar.</p>
      </div>
      <div className="max-w-2xl">
        <CustomHutForm />
      </div>
    </div>
  );
}
