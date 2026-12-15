import Link from "next/link";
import { InboxIcon, LinkIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getStravaStatus } from "@/lib/db/repos/strava";
import { isStravaConfigured } from "@/lib/strava/config";

/** Strava als erster Weg fuer gemachte Touren: Eingang mit Zaehler oder Verbinden-Hinweis. */
export async function AddStravaCard({ userId }: { userId: string }) {
  const status = await getStravaStatus(userId);
  const open = status.counts.pending;
  const configured = isStravaConfigured();
  return (
    <Card data-testid="add-strava-card">
      <CardHeader>
        <CardTitle>Strava</CardTitle>
        <CardDescription>
          {status.connected
            ? "Deine Aktivitäten landen im Eingang. Dort wählst du aus, was ins Tourenbuch soll."
            : "Nicht verbunden. Nach dem Verbinden erscheinen deine Aktivitäten im Eingang und werden zu gemachten Touren."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {status.connected ? (
          <Button asChild size="lg">
            <Link href="/strava/inbox">
              <InboxIcon aria-hidden /> {open} {open === 1 ? "offene Aktivität" : "offene Aktivitäten"} im Eingang
            </Link>
          </Button>
        ) : (
          <>
            <Button asChild size="lg">
              {/* Route-Handler mit Redirect zu Strava: normaler Link, kein Client-Routing */}
              <a href="/api/strava/connect">
                <LinkIcon aria-hidden /> Mit Strava verbinden
              </a>
            </Button>
            {!configured && <p className="text-xs text-muted-foreground">Strava ist auf diesem Server noch nicht eingerichtet.</p>}
          </>
        )}
        {status.connected && status.reauthRequired && (
          <p className="text-sm text-destructive">
            Der Zugriff auf Strava ist abgelaufen.{" "}
            <a href="/api/strava/connect" className="underline">
              Neu verbinden
            </a>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
