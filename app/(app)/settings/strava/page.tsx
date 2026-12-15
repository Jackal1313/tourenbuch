import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2Icon, InboxIcon, LinkIcon, RotateCcwIcon, TriangleAlertIcon, UnlinkIcon } from "lucide-react";
import { disconnectStravaAction, restartBackfillAction, resumeBackfillAction } from "@/app/(app)/strava/actions";
import { ConfirmActionButton } from "@/components/confirm-action-button";
import { ImportProgress } from "@/components/strava/import-progress";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getStravaStatus } from "@/lib/db/repos/strava";
import { requireUser } from "@/lib/session";
import { isStravaConfigured } from "@/lib/strava/config";
import { BACKFILL_PAGE_SIZE } from "@/lib/strava/constants";

export const metadata: Metadata = { title: "Strava-Einstellungen" };

const MESSAGES: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Strava ist verbunden. Deine Aktivitäten werden jetzt in den Eingang geladen." },
  denied: { ok: false, text: "Die Verbindung wurde bei Strava abgelehnt." },
  state: { ok: false, text: "Die Anfrage war ungültig oder abgelaufen. Bitte erneut verbinden." },
  scope: { ok: false, text: "Ohne Zugriff auf deine Aktivitäten kann nichts übernommen werden. Bitte beim Verbinden zustimmen." },
  taken: { ok: false, text: "Dieses Strava-Konto ist bereits mit einem anderen Tourenbuch-Nutzer verbunden." },
  "not-configured": { ok: false, text: "Strava ist auf diesem Server nicht eingerichtet." },
  error: { ok: false, text: "Die Verbindung mit Strava ist fehlgeschlagen. Bitte später erneut versuchen." },
};

const dateFmt = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium" });

export default async function StravaSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const msgKey = typeof sp.strava === "string" ? sp.strava : "";
  const msg = MESSAGES[msgKey];
  const status = await getStravaStatus(user.id);
  const configured = isStravaConfigured();
  const pagesLoaded = Math.max(0, status.backfillPage - 1);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <h1 className="text-3xl font-semibold">Strava</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Verbinde dein Strava-Konto, um Aktivitäten in den Eingang zu laden. Touren entstehen erst, wenn du sie dort bestätigst.
        </p>
      </div>

      {msg && (
        <p
          role="status"
          className={
            msg.ok
              ? "flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm"
              : "flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
          }
        >
          {msg.ok ? <CheckCircle2Icon className="size-4 shrink-0" aria-hidden /> : <TriangleAlertIcon className="size-4 shrink-0" aria-hidden />}
          {msg.text}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Verbindung</CardTitle>
          <CardDescription>
            {status.connected
              ? `Verbunden seit ${dateFmt.format(status.connectedAt!)} (Athlet ${status.athleteId}).`
              : "Nicht verbunden."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {status.reauthRequired && (
            <p className="flex items-center gap-2 rounded-lg border border-alpenglow/50 bg-alpenglow/10 px-3 py-2 text-sm">
              <TriangleAlertIcon className="size-4 shrink-0 text-alpenglow" aria-hidden />
              Der Zugriff auf Strava ist abgelaufen oder wurde widerrufen. Bitte neu verbinden.
            </p>
          )}
          {status.connected && status.scope && !status.scope.includes("activity:read_all") && (
            <p className="text-sm text-muted-foreground">
              Hinweis: Private Aktivitäten sind nicht freigegeben. Zum Ändern neu verbinden und „private Aktivitäten“ erlauben.
            </p>
          )}
          {!configured ? (
            <p className="text-sm text-muted-foreground">Strava ist auf diesem Server nicht eingerichtet (STRAVA_CLIENT_ID/SECRET fehlen).</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {(!status.connected || status.reauthRequired) && (
                <Button asChild>
                  {/* Route-Handler mit Redirect zu Strava: normaler Link, kein Client-Routing */}
                  <a href="/api/strava/connect">
                    <LinkIcon aria-hidden /> {status.connected ? "Neu verbinden" : "Mit Strava verbinden"}
                  </a>
                </Button>
              )}
              {status.connected && (
                <ConfirmActionButton
                  action={disconnectStravaAction}
                  fields={{}}
                  label="Trennen"
                  title="Strava trennen?"
                  description="Der Zugriff wird bei Strava widerrufen und die gespeicherten Zugangsdaten werden gelöscht. Bereits übernommene Touren und der Eingang bleiben erhalten."
                  confirmLabel="Trennen"
                  variant="outline"
                  icon={<UnlinkIcon aria-hidden />}
                />
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {(status.connected || status.inboxTotal > 0) && (
        <Card>
          <CardHeader>
            <CardTitle>Erstbefüllung</CardTitle>
            <CardDescription>
              {status.backfillDone
                ? "Alle bisherigen Aktivitäten sind geladen. Neue kommen automatisch über den Strava-Webhook."
                : `Bisher ${pagesLoaded} ${pagesLoaded === 1 ? "Seite" : "Seiten"} à ${BACKFILL_PAGE_SIZE} Aktivitäten geladen.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <ImportProgress accepted={status.counts.accepted} backfillRunning={status.connected && !status.backfillDone && !status.reauthRequired} />
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              {(
                [
                  ["Offen", status.counts.pending],
                  ["In Arbeit", status.counts.accepted],
                  ["Importiert", status.counts.imported],
                  ["Ignoriert", status.counts.ignored],
                ] as const
              ).map(([label, n]) => (
                <div key={label} className="rounded-lg border bg-card px-3 py-2">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{n}</dd>
                </div>
              ))}
            </dl>
            {status.remoteChanged > 0 && (
              <p className="text-sm text-muted-foreground">
                {status.remoteChanged} importierte {status.remoteChanged === 1 ? "Aktivität wurde" : "Aktivitäten wurden"} in Strava
                geändert oder gelöscht. Die Touren bleiben unverändert.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href="/strava/inbox">
                  <InboxIcon aria-hidden /> Zum Eingang
                </Link>
              </Button>
              {status.connected && !status.reauthRequired && !status.backfillDone && (
                <form action={resumeBackfillAction}>
                  <SubmitButton variant="outline">Jetzt weiterladen</SubmitButton>
                </form>
              )}
              {status.connected && !status.reauthRequired && (
                <form action={restartBackfillAction}>
                  <SubmitButton variant="ghost">
                    <RotateCcwIcon aria-hidden /> Erneut starten
                  </SubmitButton>
                </form>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              „Erneut starten“ lädt die Übersicht aller Aktivitäten noch einmal. Ignorierte und bereits übernommene Einträge bleiben, wie sie
              sind.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
