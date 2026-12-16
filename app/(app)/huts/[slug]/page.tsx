import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BedDoubleIcon, ExternalLinkIcon, GlobeIcon, MailIcon, MapPinIcon, MountainIcon, PencilIcon, PhoneIcon, StarIcon, Trash2Icon, UsersIcon } from "lucide-react";
import { ConfirmActionButton } from "@/components/confirm-action-button";
import { HutBadges } from "@/components/huts/hut-list-item";
import { HutMapLoader } from "@/components/huts/hut-map-loader";
import { CommentForm, PrivateNoteForm, SuggestForm } from "@/components/huts/hut-feedback";
import { VisitDialog } from "@/components/huts/visit-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateDE, todayBerlin } from "@/lib/dates";
import { canEditCustomHut } from "@/lib/authz";
import { listHutVisitCompanions } from "@/lib/db/repos/companions";
import { getHutView, getPrivateNote, listComments, listOwnSuggestions, listVisitsForHut } from "@/lib/db/repos/huts";
import { bookingLinks, BOOKING_LABELS, HUT_SOURCE_LABELS, mailHref, formatFieldValue, OVERRIDE_LABELS, safeWebsite, slugToRef, telHref } from "@/lib/hut-utils";
import { HUT_STAY_KIND_LABELS, SEASON_LABELS } from "@/lib/labels";
import { requireUser } from "@/lib/session";
import { getCustomHut } from "@/lib/db/repos/huts";
import { deleteCommentAction, deleteCustomHutAction, deleteVisitAction } from "../actions";

async function load(userId: string, slug: string) {
  const ref = slugToRef(slug);
  if (!ref) return null;
  const hut = await getHutView(userId, ref);
  return hut ? { ref, hut } : null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const user = await requireUser();
  const found = await load(user.id, (await params).slug);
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
  const found = await load(user.id, slug);
  if (!found) notFound();
  const { ref, hut } = found;

  const [visits, privateNote, comments, suggestions, customRow] = await Promise.all([
    listVisitsForHut(user.id, ref),
    getPrivateNote(user.id, ref),
    listComments(ref),
    listOwnSuggestions(user.id, ref),
    ref.startsWith("custom:") ? getCustomHut(ref.slice(7)) : Promise.resolve(null),
  ]);
  const companionsByVisit = await listHutVisitCompanions(
    user.id,
    visits.map((v) => v.id),
  );
  const hutresBase = process.env.HUTRES_BASE_URL;
  const links = bookingLinks(hut, hutresBase);
  const tel = telHref(hut.phone);
  const mail = mailHref(hut.email);
  const web = safeWebsite(hut.website);
  const canEdit = customRow ? canEditCustomHut(user, { createdBy: customRow.createdBy }) : false;
  const today = todayBerlin();
  const nightsTotal = visits.reduce((n, v) => n + v.nights, 0);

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
              {!tel && !mail && !web && <li className="text-muted-foreground">Keine Kontaktdaten bekannt. Du kannst sie unten als Änderung vorschlagen.</li>}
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
            {customRow?.notes && (
              <p className="rounded-lg bg-accent/50 p-3 text-sm whitespace-pre-line">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">Hinweis zum Eintrag</span>
                {customRow.notes}
              </p>
            )}
          </CardContent>
        </Card>
        <div className="space-y-2">
          <HutMapLoader huts={[{ ref, name: hut.name, lat: hut.lat, lon: hut.lon, ele: hut.ele, visited: visits.length > 0 }]} single />
          <p className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
            <MapPinIcon className="size-3.5" aria-hidden /> {hut.lat.toFixed(5)}, {hut.lon.toFixed(5)}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>
            Meine Besuche{visits.length > 0 ? ` (${visits.length}${nightsTotal > 0 ? `, ${nightsTotal} ${nightsTotal === 1 ? "Nacht" : "Nächte"}` : ""})` : ""}
          </CardTitle>
          <VisitDialog hutRef={ref} hutName={hut.name} today={today} />
        </CardHeader>
        <CardContent>
          {visits.length === 0 ? (
            <p className="text-sm text-muted-foreground">Noch kein Besuch eingetragen.</p>
          ) : (
            <ul className="space-y-3">
              {visits.map((v) => (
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
                        visit={{ id: v.id, date: v.date, kind: v.kind, nights: v.nights, season: v.season, winterraum: v.winterraum, tourId: v.tourId, rating: v.rating, notes: v.notes, companions: (companionsByVisit.get(v.id) ?? []).map((c) => ({ userId: c.userId, name: c.name })) }}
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
                  {(companionsByVisit.get(v.id) ?? []).length > 0 && (
                    <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground" data-testid="visit-companions">
                      <UsersIcon className="size-3.5 shrink-0" aria-hidden />
                      <span>Begleitung: {(companionsByVisit.get(v.id) ?? []).map((c) => c.name).join(", ")}</span>
                    </p>
                  )}
                  {v.notes && <p className="mt-2 text-sm whitespace-pre-line">{v.notes}</p>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Kommentare ({comments.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Für alle Nutzer sichtbar, z. B. Tipps zu Winterraum, Wasser oder Anreise.</p>
          {comments.length > 0 && (
            <ul className="space-y-2" data-testid="hut-comments">
              {comments.map((c) => (
                <li key={c.id} className="rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      <span className="font-medium text-foreground">{c.author}</span> · {formatDateDE(c.createdAt.toISOString().slice(0, 10))}
                    </span>
                    {(c.userId === user.id || user.isAdmin) && (
                      <form action={deleteCommentAction}>
                        <input type="hidden" name="id" value={c.id} />
                        <Button type="submit" variant="ghost" size="xs">
                          Löschen
                        </Button>
                      </form>
                    )}
                  </div>
                  <p className="mt-1 whitespace-pre-line">{c.body}</p>
                </li>
              ))}
            </ul>
          )}
          <CommentForm hutRef={ref} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Meine private Notiz</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">Nur für dich sichtbar. Leer speichern entfernt die Notiz. Notizen zu einem Aufenthalt gehören zu deinen Besuchen.</p>
          <PrivateNoteForm hutRef={ref} note={privateNote ?? ""} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Änderung vorschlagen</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Stimmt ein Wert nicht, z. B. Telefon, Höhe oder Betten? Schlage den richtigen vor. Der Admin prüft und übernimmt ihn dann für alle.</p>
          {suggestions.length > 0 && (
            <ul className="space-y-1.5 text-sm" data-testid="own-suggestions">
              {suggestions.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5">
                  <span>
                    <span className="text-muted-foreground">{OVERRIDE_LABELS[s.field as keyof typeof OVERRIDE_LABELS] ?? s.field}: </span>
                    <span className="font-medium">{formatFieldValue(s.value)}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{s.status === "open" ? "wartet auf Prüfung" : s.status === "accepted" ? "übernommen" : "abgelehnt"}</span>
                </li>
              ))}
            </ul>
          )}
          <SuggestForm hutRef={ref} />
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
