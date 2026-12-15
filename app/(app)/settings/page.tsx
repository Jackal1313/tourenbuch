import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { ComingSoon } from "@/components/coming-soon";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "Einstellungen" };

export default function Page() {
  return (
    <div className="space-y-6">
      <ComingSoon title="Einstellungen" description="Profil, Anzeigename und Darstellung." />
      <Card>
        <CardHeader>
          <CardTitle>Strava</CardTitle>
          <CardDescription>Konto verbinden oder trennen, Aktivitäten laden.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/settings/strava" className="inline-flex items-center gap-1.5 text-sm font-medium underline-offset-2 hover:underline">
            Zu den Strava-Einstellungen <ArrowRightIcon className="size-4" aria-hidden />
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
