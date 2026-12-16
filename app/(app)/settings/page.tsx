import type { Metadata } from "next";
import Link from "next/link";
import { DownloadIcon, FileArchiveIcon, InboxIcon, LinkIcon, TriangleAlertIcon, UnlinkIcon } from "lucide-react";
import { disconnectStravaAction } from "@/app/(app)/strava/actions";
import { revokeLinkAction } from "@/app/(app)/settings/actions";
import { ConfirmActionButton } from "@/components/confirm-action-button";
import { LinkCompanionForm } from "@/components/settings/link-companion-form";
import { suggestCompanionNames } from "@/lib/db/repos/companions";
import { listShareCandidates } from "@/lib/db/repos/shares";
import { ProfileForm } from "@/components/settings/profile-form";
import { SignOutButton } from "@/components/settings/sign-out-button";
import { ThemeSelect } from "@/components/settings/theme-select";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateDE, berlinDate } from "@/lib/dates";
import { getImportStats } from "@/lib/db/repos/import-events";
import { listLinksForUser } from "@/lib/db/repos/share-links";
import { getStravaStatus } from "@/lib/db/repos/strava";
import { IMPORTERS } from "@/lib/importers";
import { requireUser } from "@/lib/session";
import { isStravaConfigured } from "@/lib/strava/config";

export const metadata: Metadata = { title: "Einstellungen" };

/** Unter dieser Erfolgsquote (ab MIN_IMPORTS Importen in 30 Tagen) warnt der Importer-Status. */
const WARN_RATE = 0.8;
const MIN_IMPORTS = 5;

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card id={id} aria-labelledby={`${id}-title`}>
      <CardHeader>
        <h2 id={`${id}-title`} className="font-heading text-lg leading-snug font-medium">
          {title}
        </h2>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

const dateTimeFmt = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" });

export default async function SettingsPage() {
  const user = await requireUser();
  const [strava, links, companionNames, candidates] = await Promise.all([
    getStravaStatus(user.id),
    listLinksForUser(user.id),
    suggestCompanionNames(user.id, "", 100),
    listShareCandidates(user.id),
  ]);
  const stravaConfigured = isStravaConfigured();
  const placeholder = user.name || user.email.split("@")[0];

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-3xl font-semibold">Einstellungen</h1>

      <Section id="profil" title="Profil" description="Dein Name für andere Nutzer.">
        <ProfileForm displayName={user.displayName ?? ""} placeholder={placeholder} />
      </Section>

      <Section id="strava" title="Strava" description="Aktivitäten in den Eingang laden und als Touren übernehmen.">
        <p className="text-sm">
          {strava.connected ? `Verbunden seit ${formatDateDE(berlinDate(strava.connectedAt!))}.` : "Nicht verbunden."}
          {strava.reauthRequired && (
            <span className="mt-2 flex items-center gap-2 rounded-lg border border-alpenglow/50 bg-alpenglow/10 px-3 py-2">
              <TriangleAlertIcon className="size-4 shrink-0 text-alpenglow" aria-hidden />
              Der Zugriff ist abgelaufen oder wurde widerrufen. Bitte neu verbinden.
            </span>
          )}
        </p>
        {!stravaConfigured ? (
          <p className="text-sm text-muted-foreground">Strava ist auf diesem Server nicht eingerichtet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {(!strava.connected || strava.reauthRequired) && (
              <Button asChild>
                {/* Route-Handler mit Redirect zu Strava: normaler Link, kein Client-Routing */}
                <a href="/api/strava/connect">
                  <LinkIcon aria-hidden /> {strava.connected ? "Neu verbinden" : "Mit Strava verbinden"}
                </a>
              </Button>
            )}
            {strava.connected && (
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
            <Button asChild variant="outline">
              <Link href="/strava/inbox">
                <InboxIcon aria-hidden /> Eingang{strava.counts.pending > 0 ? ` (${strava.counts.pending} offen)` : ""}
              </Link>
            </Button>
          </div>
        )}
        <p className="text-sm">
          <Link href="/settings/strava" className="underline underline-offset-2">
            Erstbefüllung und Details
          </Link>
        </p>
      </Section>

      <Section
        id="links"
        title="Freigabe-Links"
        description="Geheime Links, über die Außenstehende eine Tour oder Liste ohne Konto lesen können. Die Adresse wird nur beim Erzeugen angezeigt."
      >
        {links.length === 0 ? (
          <p className="text-sm text-muted-foreground">Keine aktiven Links.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {links.map((l) => {
              const href = l.kind === "tour" ? `/tours/${l.tourId}` : `/lists/${l.listId}`;
              const opts = [l.options.showNotes && "Notizen", l.options.showPhotos && "Fotos", l.options.showCompanions && "Begleitung", l.options.allowGpx && "GPX"].filter(Boolean);
              return (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm" data-testid="share-link-row">
                  <div className="min-w-0">
                    <Link href={href} className="font-medium underline-offset-2 hover:underline">
                      {l.kind === "tour" ? "Tour" : "Liste"}: {l.targetTitle || "ohne Titel"}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      Erstellt am {formatDateDE(berlinDate(l.createdAt))}
                      {l.expiresAt ? `, gültig bis ${formatDateDE(berlinDate(l.expiresAt))}` : ", unbegrenzt gültig"}
                      {" · "}
                      {opts.length ? opts.join(", ") : "nur Grunddaten"}
                    </p>
                  </div>
                  <ConfirmActionButton
                    action={revokeLinkAction}
                    fields={{ linkId: l.id }}
                    label="Widerrufen"
                    size="sm"
                    title="Link widerrufen?"
                    description={`Der Link zu „${l.targetTitle || "ohne Titel"}“ funktioniert danach nicht mehr. Das kann nicht rückgängig gemacht werden.`}
                    confirmLabel="Widerrufen"
                    variant="outline"
                  />
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section
        id="begleitung"
        title="Begleitung verknüpfen"
        description="Freitext-Namen aus Touren und Hüttenbesuchen einem App-Nutzer zuordnen."
      >
        <LinkCompanionForm names={companionNames} users={candidates} />
      </Section>

      <Section id="darstellung" title="Darstellung" description="Hell oder dunkel.">
        <ThemeSelect />
      </Section>

      <Section id="daten" title="Daten" description="Alle deine Touren herunterladen.">
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a href="/api/export/tours.csv" download>
              <DownloadIcon aria-hidden /> CSV
            </a>
          </Button>
          <Button asChild variant="outline">
            <a href="/api/export/gpx.zip" download title="Touren mit Track als ZIP (höchstens 150)">
              <FileArchiveIcon aria-hidden /> GPX (ZIP)
            </a>
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Exporte mit Filtern findest du auf der Tourenseite unter „Exportieren“.
        </p>
      </Section>

      <Section id="konto" title="Konto">
        <p className="text-sm">
          E-Mail: <span className="font-medium">{user.email}</span>
        </p>
        <SignOutButton />
      </Section>

      {user.isAdmin && <ImporterStatus />}
    </div>
  );
}

async function ImporterStatus() {
  const stats = await getImportStats({ days: 30 });
  const byId = new Map(stats.map((s) => [s.site, s]));
  const known = IMPORTERS.map((i) => ({ id: i.id, label: i.label }));
  const extra = stats.filter((s) => !known.some((k) => k.id === s.site)).map((s) => ({ id: s.site, label: s.site }));
  const rows = [...known, ...extra].map((k) => ({ ...k, stat: byId.get(k.id) ?? null }));
  const warn = rows.some((r) => r.stat && r.stat.total >= MIN_IMPORTS && (r.stat.successRate ?? 1) < WARN_RATE);

  return (
    <Section id="importer" title="Importer-Status" description="Admin: Erfolgsquote der URL-Importe der letzten 30 Tage je Seite.">
      {warn && (
        <p role="status" className="flex items-center gap-2 rounded-lg border border-alpenglow/50 bg-alpenglow/10 px-3 py-2 text-sm">
          <TriangleAlertIcon className="size-4 shrink-0 text-alpenglow" aria-hidden />
          Bei mindestens einer Seite liegt die Erfolgsquote unter {Math.round(WARN_RATE * 100)} % (ab {MIN_IMPORTS} Importen). Der Parser
          könnte nicht mehr passen.
        </p>
      )}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Seite</TableHead>
              <TableHead className="text-right">Importe</TableHead>
              <TableHead className="text-right">Quote</TableHead>
              <TableHead>Letzter Fehler</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ id, label, stat }) => {
              const low = stat != null && stat.total >= MIN_IMPORTS && (stat.successRate ?? 1) < WARN_RATE;
              return (
                <TableRow key={id}>
                  <TableCell className="font-medium">{label}</TableCell>
                  <TableCell className="text-right tabular-nums">{stat?.total ?? 0}</TableCell>
                  <TableCell className={low ? "text-right font-semibold text-destructive tabular-nums" : "text-right tabular-nums"}>
                    {stat?.successRate != null ? `${Math.round(stat.successRate * 100)} %` : "–"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {stat?.lastError ? `${stat.lastError.code} (${dateTimeFmt.format(stat.lastError.at)})` : "–"}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </Section>
  );
}
