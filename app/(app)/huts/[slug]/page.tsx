import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BedDoubleIcon, ExternalLinkIcon, GlobeIcon, MailIcon, MapPinIcon, MountainIcon, PencilIcon, PhoneIcon, StarIcon, Trash2Icon, UsersIcon } from "lucide-react";
import { ConfirmActionButton } from "@/components/confirm-action-button";
import { HutBadges } from "@/components/huts/hut-list-item";
import { HutMapLoader } from "@/components/huts/hut-map-loader";
import { OverrideForm } from "@/components/huts/override-form";
import { VisitDialog } from "@/components/huts/visit-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateDE, todayBerlin } from "@/lib/dates";
import { canEditCustomHut } from "@/lib/authz";
import { getHutView, listOverridesForHut, listVisitsForHut } from "@/lib/db/repos/huts";
import { bookingLinks, BOOKING_LABELS, HUT_SOURCE_LABELS, mailHref, OVERRIDE_LABELS, safeWebsite, slugToRef, telHref } from "@/lib/hut-utils";
import { getCatalogHut } from "@/lib/huts";
import { HUT_STAY_KIND_LABELS, SEASON_LABELS } from "@/lib/labels";
import { requireUser } from "@/lib/session";
import { getCustomHut } from "@/lib/db/repos/huts";
import { deleteCustomHutAction, deleteVisitAction, clearOverrideAction } from "../actions";

async function load(slug: string) {
  const ref = slugToRef(slug);
  if (!ref) return null;
  const hut = await getHutView(ref);
  return hut ? { ref, hut } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  await requireUser();
  const found = await load((await params).slug);
  return { title: found?.hut.name ?? "Hütte" };
}

function Row({ icon: Icon, label, children }: { icon: typeof PhoneIcon; label: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="sr-only">{label}: </span>
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}

const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

export default async function HutDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const found = await load(slug);
  if (!found) notFound();
  const { ref, hut } = found;

  const [visits, overrides, customRow] = await Promise.all([
    listVisitsForHut(user.id, ref),
    listOverridesForHut(ref),
    ref.startsWith("custom:") ? getCustomHut(ref.slice(7)) : Promise.resolve(null),
  ]);
  const own = visits.filter((v) => v.isOwn);
  const others = visits.filter((v) => !v.isOwn);
  const catalog = ref.startsWith("custom:") ? undefined : getCatalogHut(ref);
  const hutresBase = process.env.HUTRES_BASE_URL;
  const links = bookingLinks(hut, hutresBase);
  const tel = telHref(hut.phone);
  const mail = mailHref(hut.email);
  const web = safeWebsite(hut.website);
  const canEdit = customRow ? canEditCustomHut(user, { createdBy: customRow.createdBy }) : false;
  const today = todayBerlin();
  const nightsTotal = own.reduce((n, v) => n + v.nights, 0);

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Link href="/huts" className="text-sm text-muted-foreground underline-offset-2 hover:underline">
          ← Alle Hütten
        </Link>
        <h1 className="text-3xl font-semibold">{hut.name}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {hut.ele ? (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <MountainIcon className="size-4" aria-hidden /> {hut.ele} m
            </span>
          ) : null}
          {hut.beds ? (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <BedDoubleIcon className="size-4" aria-hidden /> {hut.beds} Betten
            </span>
          ) : null}
          {hut.range && <span>{hut.range}</span>}
          {hut.club && <span>· {hut.club}</span>}
          {hut.country && <span>· {hut.country}</span>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <HutBadges hut={hut} />
        </div>
        {sp.hinweis === "nicht-loeschbar" && (
          <p role="alert" className="rounded-lg border border-alpenglow/50 bg-alpenglow/10 p-3 text-sm">
            Diese Hütte kann nicht gelöscht werden, solange Besuche eingetragen sind oder wenn du sie nicht angelegt hast.
          </p>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Kontakt und Buchung</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="space-y-2 text-sm">
              {tel && (
                <Row icon={PhoneIcon} label="Telefon">
                  <a href={tel} className="underline underline-offset-2">
                    {hut.phone}
                  </a>
                </Row>
              )}
              {mail && (
                <Row icon={MailIcon} label="E-Mail">
                  <a href={mail} className="underline underline-offset-2">
                    {hut.email}
                  </a>
                </Row>
              )}
              {web && (
                <Row icon={GlobeIcon} label="Website">
                  <a href={web} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
                    {web.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                  </a>
                </Row>
              )}
              {hut.warden && (
                <Row icon={UsersIcon} label="Hüttenwirt">
                  {hut.warden}
                </Row>
              )}
              {!tel && !mail && !web && <li className="text-muted-foreground">Keine Kontaktdaten bekannt. Du kannst sie unten als Korrektur ergänzen.</li>}
            </ul>
            {hut.src !== "osm" && hut.src !== "custom" && (
              <p className="text-sm text-muted-foreground">
                Buchbar über: <strong className="font-medium text-foreground">{BOOKING_LABELS[hut.booking]}</strong>
                {hut.tenantCode ? ` (Mandant ${hut.tenantCode})` : ""}
              </p>
            )}
            {links.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {links.map((l, i) => (
                  <Button key={l.url} asChild variant={i === 0 ? "default" : "outline"}>
                    <a href={l.url} {...(l.external ? { target: "_blank", rel: "noreferrer noopener" } : {})}>
                      {l.external ? <ExternalLinkIcon aria-hidden /> : <MailIcon aria-hidden />} {l.label}
                    </a>
                  </Button>
                ))}
              </div>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Selbstversorger</dt>
              <dd>{hut.selfCatering == null ? "unbekannt" : hut.selfCatering ? "ja" : "nein"}</dd>
              {hut.category && (
                <>
                  <dt className="text-muted-foreground">Kategorie</dt>
                  <dd>{hut.category}</dd>
                </>
              )}
              <dt className="text-muted-foreground">Quelle</dt>
              <dd>{HUT_SOURCE_LABELS[hut.src]}</dd>
            </dl>
            {hut.notes && (
              <p className="rounded-lg bg-accent/50 p-3 text-sm whitespace-pre-line">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Notiz (für alle)</span>
                {hut.notes}
              </p>
            )}
          </CardContent>
        </Card>
        <div className="space-y-2">
          <HutMapLoader huts={[{ ref, name: hut.name, lat: hut.lat, lon: hut.lon, ele: hut.ele, visited: own.length > 0 }]} single />
          <p className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
            <MapPinIcon className="size-3.5" aria-hidden /> {hut.lat.toFixed(5)}, {hut.lon.toFixed(5)}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>
            Meine Besuche{own.length > 0 ? ` (${own.length}${nightsTotal > 0 ? `, ${nightsTotal} ${nightsTotal === 1 ? "Nacht" : "Nächte"}` : ""})` : ""}
          </CardTitle>
          <VisitDialog hutRef={ref} hutName={hut.name} today={today} />
        </CardHeader>
        <CardContent>
          {own.length === 0 ? (
            <p className="text-sm text-muted-foreground">Noch kein Besuch eingetragen.</p>
          ) : (
            <ul className="space-y-3">
              {own.map((v) => (
                <li key={v.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium tabular-nums">{v.date ? formatDateDE(v.date) : "ohne Datum"}</span>
                      <span className="rounded-full border px-2 text-xs">{HUT_STAY_KIND_LABELS[v.kind]}</span>
                      {v.nights > 0 && <span className="text-muted-foreground">{v.nights} {v.nights === 1 ? "Nacht" : "Nächte"}</span>}
                      {v.season && <span className="text-muted-foreground">{SEASON_LABELS[v.season]}</span>}
                      {v.winterraum && <span className="text-muted-foreground">Winterraum</span>}
                      {v.rating != null && (
                        <span className="text-alpenglow" aria-label={`${v.rating} von 5 Sternen`}>
                          <StarIcon className="inline size-3.5 fill-current" aria-hidden /> {stars(v.rating)}
                        </span>
                      )}
                    </p>
                    <span className="flex items-center gap-1">
                      <VisitDialog
                        hutRef={ref}
                        hutName={hut.name}
                        today={today}
                        visit={{ id: v.id, date: v.date, kind: v.kind, nights: v.nights, season: v.season, winterraum: v.winterraum, tourId: v.tourId, rating: v.rating, notes: v.notes }}
                      />
                      <ConfirmActionButton
                        action={deleteVisitAction}
                        fields={{ id: v.id, hutRef: ref }}
                        label="Löschen"
                        size="sm"
                        variant="ghost"
                        icon={<Trash2Icon aria-hidden />}
                        title="Besuch löschen?"
                        description="Der Besuch wird aus deinem Hüttenbuch entfernt. Die Tour bleibt unverändert."
                        confirmLabel="Löschen"
                      />
                    </span>
                  </div>
                  {v.tourId && v.tourTitle && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      Tour:{" "}
                      <Link href={`/tours/${v.tourId}`} className="underline underline-offset-2">
                        {v.tourTitle}
                      </Link>
                    </p>
                  )}
                  {v.notes && <p className="mt-2 text-sm whitespace-pre-line">{v.notes}</p>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {others.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Besuche anderer (über geteilte Touren)</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-3">
              {others.map((v) => (
                <li key={v.id} className="rounded-lg border p-3 text-sm">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{v.ownerName}</span>
                    <span className="tabular-nums text-muted-foreground">{v.date ? formatDateDE(v.date) : "ohne Datum"}</span>
                    <span className="rounded-full border px-2 text-xs">{HUT_STAY_KIND_LABELS[v.kind]}</span>
                    {v.nights > 0 && <span className="text-muted-foreground">{v.nights} {v.nights === 1 ? "Nacht" : "Nächte"}</span>}
                    {v.rating != null && <span className="text-alpenglow">{stars(v.rating)}</span>}
                  </p>
                  {v.tourId && v.tourTitle && (
                    <p className="mt-1 text-muted-foreground">
                      Tour:{" "}
                      <Link href={`/tours/${v.tourId}`} className="underline underline-offset-2">
                        {v.tourTitle}
                      </Link>
                    </p>
                  )}
                  {v.notes && <p className="mt-2 whitespace-pre-line">{v.notes}</p>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Notiz und Korrekturen</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Gilt für alle Nutzer und bleibt auch nach einer Aktualisierung des Katalogs erhalten. Persönliche Notizen gehören zu deinen Besuchen.
          </p>
          {overrides.length > 0 && (
            <ul className="space-y-1.5 text-sm">
              {overrides.map((o) => (
                <li key={o.field} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5">
                  <span>
                    <span className="text-muted-foreground">{OVERRIDE_LABELS[o.field]}: </span>
                    <span className="font-medium">{typeof o.value === "boolean" ? (o.value ? "ja" : "nein") : String(o.value)}</span>
                    {catalog && o.field !== "notes" && <span className="ml-2 text-xs text-muted-foreground">Katalog: {formatCatalog(catalog, o.field)}</span>}
                    {o.updatedByName && <span className="ml-2 text-xs text-muted-foreground">von {o.updatedByName}</span>}
                  </span>
                  <form action={clearOverrideAction}>
                    <input type="hidden" name="hutRef" value={ref} />
                    <input type="hidden" name="field" value={o.field} />
                    <Button type="submit" variant="ghost" size="xs">
                      Entfernen
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <OverrideForm hutRef={ref} />
        </CardContent>
      </Card>

      {customRow && canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href={`/huts/${slug}/edit`}>
              <PencilIcon aria-hidden /> Eigenen Eintrag bearbeiten
            </Link>
          </Button>
          <ConfirmActionButton
            action={deleteCustomHutAction}
            fields={{ id: customRow.id }}
            label="Eintrag löschen"
            icon={<Trash2Icon aria-hidden />}
            title="Eigenen Eintrag löschen?"
            description="Nur möglich, solange keine Besuche eingetragen sind."
            confirmLabel="Löschen"
          />
        </div>
      )}
    </div>
  );
}

function formatCatalog(h: NonNullable<ReturnType<typeof getCatalogHut>>, field: string): string {
  const v = (h as unknown as Record<string, unknown>)[field];
  if (v == null || v === "") return "leer";
  if (typeof v === "boolean") return v ? "ja" : "nein";
  return String(v);
}
