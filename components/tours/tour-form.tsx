"use client";

import { DateInputDE, firstInvalidDeInput, TimeInputDE } from "@/components/ui/de-date-time-input";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { FileUpIcon, LoaderCircleIcon, StarIcon } from "lucide-react";
import { saveTourAction, type TourFormState } from "@/app/(app)/tours/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { chipsToInput } from "@/lib/companions";
import { formatDuration } from "@/lib/dates";
import { DEFAULT_SCALE_FOR_TYPE } from "@/lib/difficulty";
import { TOUR_STATUS_LABELS, TOUR_TYPE_LABELS, TOUR_VISIBILITY_LABELS } from "@/lib/labels";
import { MAX_TRACK_BYTES } from "@/lib/tour-form";
import { TOUR_STATUSES, TOUR_TYPES, TOUR_VISIBILITIES, type DifficultyScale, type TourType } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CompanionEditor, useCompanionOptions } from "./companion-editor";
import { DifficultyEditor } from "./difficulty-editor";
import { newKey, type DifficultyDraft, type HutDraft, type PeakDraft, type TourFormInitial } from "./form-types";
import { HutEditor } from "./hut-editor";
import { PeakEditor } from "./peak-editor";

interface TrackPreview {
  title: string | null;
  date: string | null;
  startTime: string | null;
  distanceKm: number;
  ascentM: number | null;
  descentM: number | null;
  durationS: number | null;
  maxAltM: number | null;
  peaks: { osmId: number; name: string; ele: number | null }[];
  huts: { ref: string; name: string; ele: number | null }[];
  pointCount: number;
}

function Field({ label, htmlFor, error, hint, className, children }: { label: string; htmlFor: string; error?: string; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

/** Herkunft eines URL-Imports: Quell-Link und optional der GPX-Text, der wie ein Datei-Upload behandelt wird. */
export interface ImportSource {
  sourceUrl: string;
  gpx?: string;
  /** Huetten laut Quelle; `ref` gesetzt = eindeutig im Katalog gefunden (nur Vorschlag). */
  huts?: { name: string; ref: string | null; hutName: string | null; ele: number | null }[];
}

export function TourForm({ initial, importSource }: { initial: TourFormInitial; importSource?: ImportSource }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<TourFormState>(null);
  const errors = state?.fieldErrors ?? {};

  const [v, setV] = useState({
    title: initial.title,
    status: initial.status,
    date: initial.date,
    endDate: initial.endDate,
    startTime: initial.startTime,
    type: initial.type,
    distanceKm: initial.distanceKm,
    ascentM: initial.ascentM,
    descentM: initial.descentM,
    duration: initial.duration,
    maxAltM: initial.maxAltM,
    notes: initial.notes,
    visibility: initial.visibility,
    aborted: initial.aborted,
  });
  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) => setV((o) => ({ ...o, [k]: value }));
  const [rating, setRating] = useState<number | null>(initial.rating);
  const [peaks, setPeaks] = useState<PeakDraft[]>(() => initial.peaks.map((p) => ({ ...p, key: newKey() })));
  const [huts, setHuts] = useState<HutDraft[]>(() => initial.huts.map((h) => ({ ...h, key: newKey() })));
  const [companions, setCompanions] = useState(initial.companions);
  const showShare = v.status === "idea" && !initial.id;
  const companionOptions = useCompanionOptions(v.status === "done" || showShare);
  const [shareIds, setShareIds] = useState<Set<string>>(new Set());
  const [difficulties, setDifficulties] = useState<DifficultyDraft[]>(() =>
    initial.difficulties.length
      ? initial.difficulties.map((d) => ({ ...d, key: newKey() }))
      : [{ key: newKey(), scale: DEFAULT_SCALE_FOR_TYPE[initial.type as TourType] ?? "free", grade: "" }],
  );

  const [preview, setPreview] = useState<TrackPreview | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);

  const defaultScale: DifficultyScale = DEFAULT_SCALE_FOR_TYPE[v.type as TourType] ?? "free";

  function onTypeChange(type: string) {
    set("type", type);
    const next = DEFAULT_SCALE_FOR_TYPE[type as TourType] ?? "free";
    // Nur leere Standardzeile mitziehen; bereits gewaehlte Grade bleiben unangetastet
    setDifficulties((ds) => (ds.length === 1 && !ds[0]!.grade ? [{ ...ds[0]!, scale: next }] : ds));
  }

  function applyDifficulty(scale: DifficultyScale, grade: string) {
    setDifficulties((ds) => {
      if (ds.some((d) => d.scale === scale && d.grade === grade)) return ds;
      const emptyIdx = ds.findIndex((d) => !d.grade);
      if (emptyIdx >= 0) return ds.map((d, i) => (i === emptyIdx ? { ...d, scale, grade } : d));
      return [...ds, { key: newKey(), scale, grade }];
    });
  }

  async function onFile(file: File | undefined) {
    setPreview(null);
    setFileError(null);
    if (!file) return;
    if (file.size > MAX_TRACK_BYTES) {
      setFileError("Die Datei ist größer als 15 MB.");
      return;
    }
    setParsing(true);
    try {
      const body = new FormData();
      body.set("file", file);
      const res = await fetch("/api/tours/parse-track", { method: "POST", body });
      const json = await res.json();
      if (!res.ok) {
        setFileError(json.error ?? "Die Datei konnte nicht gelesen werden.");
        return;
      }
      const p = json as TrackPreview;
      setPreview(p);
      setV((o) => ({
        ...o,
        title: o.title || p.title || file.name.replace(/\.(gpx|fit)(\.gz)?$/i, ""),
        // Bei einer Idee kein Datum/Uhrzeit aus dem Track (auch nicht beim URL-Import mit GPX) uebernehmen.
        date: o.status === "idea" ? o.date : p.date || o.date,
        startTime: o.status === "idea" ? o.startTime : p.startTime || o.startTime,
        // Bei einer Idee Kennzahlen nicht mit Track-Werten ueberschreiben (Quellseite hat Vorrang), nur leere Felder fuellen.
        distanceKm: o.status === "idea" && o.distanceKm ? o.distanceKm : String(p.distanceKm).replace(".", ","),
        ascentM: p.ascentM == null || (o.status === "idea" && o.ascentM) ? o.ascentM : String(p.ascentM),
        descentM: p.descentM == null || (o.status === "idea" && o.descentM) ? o.descentM : String(p.descentM),
        duration: p.durationS == null || (o.status === "idea" && o.duration) ? o.duration : formatDuration(p.durationS),
        maxAltM: p.maxAltM == null || (o.status === "idea" && o.maxAltM) ? o.maxAltM : String(p.maxAltM),
      }));
    } catch {
      setFileError("Die Datei konnte nicht hochgeladen werden.");
    } finally {
      setParsing(false);
    }
  }

  // URL-Import mit GPX: Datei in das Upload-Feld legen und durch denselben Ablauf schicken wie eine gewaehlte Datei.
  const importGpx = importSource?.gpx;
  useEffect(() => {
    if (!importGpx) return;
    const input = document.getElementById("track") as HTMLInputElement | null;
    if (!input) return;
    const file = new File([importGpx], "import.gpx", { type: "application/gpx+xml" });
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    const timer = setTimeout(() => void onFile(file), 0);
    return () => clearTimeout(timer);
    // nur einmal beim Anzeigen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const serializeRoute = (r: PeakDraft["up"]) => (r && r.name.trim() ? { routeId: r.routeId, name: r.name.trim(), scale: r.scale, grade: r.grade } : null);
  const peaksJson = JSON.stringify(
    peaks.map((p) => ({
      osmId: p.osmId,
      name: p.name,
      ele: p.ele,
      up: serializeRoute(p.up),
      down: p.showDown ? serializeRoute(p.down) : null,
    })),
  );
  const hutsJson = JSON.stringify(
    huts.map((h) => ({
      ref: h.ref,
      kind: h.kind,
      date: h.date || null,
      nights: h.kind === "overnight" ? h.nights : 0,
      createVisit: h.createVisit && v.status === "done",
    })),
  );
  const hutSuggestions = [
    ...(preview?.huts ?? []).map((h) => ({ ref: h.ref, name: h.name, ele: h.ele })),
    ...(importSource?.huts ?? []).flatMap((h) => (h.ref ? [{ ref: h.ref, name: h.hutName ?? h.name, ele: h.ele }] : [])),
  ].filter((h, i, all) => all.findIndex((x) => x.ref === h.ref) === i);
  const unmatchedHuts = (importSource?.huts ?? []).filter((h) => !h.ref).map((h) => h.name);
  const difficultiesJson = JSON.stringify(difficulties.filter((d) => d.grade.trim()).map(({ scale, grade }) => ({ scale, grade: grade.trim() })));

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Ungueltiges Datum/Uhrzeit nicht abschicken (Formular hat noValidate)
    const badDate = firstInvalidDeInput(e.currentTarget);
    if (badDate) {
      badDate.focus();
      badDate.reportValidity();
      return;
    }
    const fd = new FormData(e.currentTarget);
    setState(null);
    startTransition(async () => {
      const res = await saveTourAction(initial.id, fd);
      if (res) {
        setState(res);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-5" noValidate>
      {importSource && (
        <>
          <input type="hidden" name="source" value="url" />
          <input type="hidden" name="sourceUrl" value={importSource.sourceUrl} />
        </>
      )}
      {state && (
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {state.message}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Track (GPX / FIT)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div>
            <Label htmlFor="track" className="sr-only">
              GPX- oder FIT-Datei
            </Label>
            <Input id="track" name="track" type="file" accept=".gpx,.fit,.gz,application/gpx+xml" onChange={(e) => onFile(e.target.files?.[0])} aria-invalid={Boolean(fileError || errors.track) || undefined} />
            <p className="mt-1.5 text-xs text-muted-foreground">
              Optional, bis 15 MB. Strecke, Höhenmeter, Dauer, Gipfel- und Hüttenvorschläge werden aus der Datei übernommen; du kannst alles danach ändern.
            </p>
          </div>
          {parsing && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircleIcon className="size-4 animate-spin" aria-hidden /> Datei wird gelesen …
            </p>
          )}
          {(fileError || errors.track) && <p className="text-sm text-destructive">{fileError ?? errors.track}</p>}
          {preview && (
            <div className="space-y-2 rounded-lg bg-accent/50 p-3 text-sm">
              <p className="flex items-center gap-2 font-medium">
                <FileUpIcon className="size-4 text-latsche" aria-hidden /> Track gelesen ({preview.pointCount} Punkte nach Vereinfachung). Die Werte unten wurden übernommen.
              </p>
            </div>
          )}
          {initial.id && initial.hasTrack && !preview && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-muted-foreground">Es ist bereits ein Track gespeichert. Eine neue Datei ersetzt ihn.</span>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" name="removeTrack" className="size-4 accent-[var(--destructive)]" /> Track entfernen
              </label>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Grunddaten</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Titel" htmlFor="title" error={errors.title} className="sm:col-span-2">
            <Input id="title" name="title" value={v.title} onChange={(e) => set("title", e.target.value)} maxLength={200} required aria-invalid={Boolean(errors.title) || undefined} placeholder="z. B. Großglockner über den Stüdlgrat" />
          </Field>
          <Field label="Status" htmlFor="status">
            <NativeSelect id="status" name="status" value={v.status} onChange={(e) => set("status", e.target.value as typeof v.status)}>
              {TOUR_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {TOUR_STATUS_LABELS[s]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Tourtyp" htmlFor="type">
            <NativeSelect id="type" name="type" value={v.type} onChange={(e) => onTypeChange(e.target.value)}>
              {TOUR_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TOUR_TYPE_LABELS[t]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Datum" htmlFor="date" error={errors.date}>
            <DateInputDE id="date" name="date" value={v.date} onChange={(iso) => set("date", iso)} aria-invalid={Boolean(errors.date) || undefined} />
          </Field>
          <Field label="Enddatum (Mehrtagestour)" htmlFor="endDate" error={errors.endDate}>
            <DateInputDE id="endDate" name="endDate" value={v.endDate} onChange={(iso) => set("endDate", iso)} aria-invalid={Boolean(errors.endDate) || undefined} />
          </Field>
          <Field label="Startzeit" htmlFor="startTime" error={errors.startTime} hint="Für das Wetter zur Gipfelzeit.">
            <TimeInputDE id="startTime" name="startTime" value={v.startTime} onChange={(iso) => set("startTime", iso)} />
          </Field>
          <Field label="Sichtbarkeit" htmlFor="visibility">
            <NativeSelect id="visibility" name="visibility" value={v.visibility} onChange={(e) => set("visibility", e.target.value as typeof v.visibility)}>
              {TOUR_VISIBILITIES.map((s) => (
                <option key={s} value={s}>
                  {TOUR_VISIBILITY_LABELS[s]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {v.status === "done" && (
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                name="aborted"
                checked={v.aborted}
                onChange={(e) => set("aborted", e.target.checked)}
                className="size-4 accent-[var(--primary)]"
              />
              Abgebrochen (z. B. vor dem Gipfel umgekehrt)
            </label>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Kennzahlen</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <Field label="Strecke (km)" htmlFor="distanceKm" error={errors.distanceKm}>
            <Input id="distanceKm" name="distanceKm" inputMode="decimal" value={v.distanceKm} onChange={(e) => set("distanceKm", e.target.value)} placeholder="12,5" />
          </Field>
          <Field label="Aufstieg (m)" htmlFor="ascentM" error={errors.ascentM}>
            <Input id="ascentM" name="ascentM" inputMode="numeric" value={v.ascentM} onChange={(e) => set("ascentM", e.target.value)} placeholder="1200" />
          </Field>
          <Field label="Abstieg (m)" htmlFor="descentM" error={errors.descentM}>
            <Input id="descentM" name="descentM" inputMode="numeric" value={v.descentM} onChange={(e) => set("descentM", e.target.value)} placeholder="1200" />
          </Field>
          <Field label="Dauer (h:mm)" htmlFor="duration" error={errors.duration}>
            <Input id="duration" name="duration" inputMode="numeric" value={v.duration} onChange={(e) => set("duration", e.target.value)} placeholder="5:30" />
          </Field>
          <Field label="Max. Höhe (m)" htmlFor="maxAltM" error={errors.maxAltM}>
            <Input id="maxAltM" name="maxAltM" inputMode="numeric" value={v.maxAltM} onChange={(e) => set("maxAltM", e.target.value)} placeholder="3000" />
          </Field>
        </CardContent>
      </Card>

      <Card className="overflow-visible">
        <CardHeader>
          <CardTitle>Gipfel und Routen</CardTitle>
        </CardHeader>
        <CardContent>
          <PeakEditor value={peaks} onChange={setPeaks} onApplyDifficulty={applyDifficulty} suggestions={preview?.peaks ?? []} error={errors.peaks} />
          <input type="hidden" name="peaks" value={peaksJson} />
        </CardContent>
      </Card>

      <Card className="overflow-visible">
        <CardHeader>
          <CardTitle>Hütten</CardTitle>
        </CardHeader>
        <CardContent>
          <HutEditor value={huts} onChange={setHuts} suggestions={hutSuggestions} unmatched={unmatchedHuts} status={v.status} tourDate={v.date} error={errors.huts} />
          <input type="hidden" name="huts" value={hutsJson} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Schwierigkeit</CardTitle>
        </CardHeader>
        <CardContent>
          <DifficultyEditor value={difficulties} onChange={setDifficulties} defaultScale={defaultScale} error={errors.difficulties} />
          <input type="hidden" name="difficulties" value={difficultiesJson} />
        </CardContent>
      </Card>

      {v.status === "done" && (
        <Card>
          <CardHeader>
            <CardTitle>Begleitung</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-xs text-muted-foreground">
              App-Nutzer erhalten automatisch Lesezugriff auf diese Tour und sehen sie unter „Geteilt mit mir“. Namen ohne Konto sind nur eine Notiz.
            </p>
            <CompanionEditor value={companions} onChange={setCompanions} options={companionOptions} idPrefix="tour-companion" />
            <input type="hidden" name="companions" value={JSON.stringify(chipsToInput(companions))} />
            {errors.companions && <p className="text-sm text-destructive">{errors.companions}</p>}
          </CardContent>
        </Card>
      )}

      {showShare && (
        <Card>
          <CardHeader>
            <CardTitle>Mit anderen teilen</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-xs text-muted-foreground">Die gewählten App-Nutzer sehen die Idee nur lesend, unter „Geteilt mit mir“. Später änderbar über „Teilen“.</p>
            {!companionOptions ? (
              <p className="text-sm text-muted-foreground">Nutzer werden geladen …</p>
            ) : companionOptions.candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground">Es gibt noch keine weiteren Nutzer.</p>
            ) : (
              <ul className="max-h-48 space-y-1 overflow-y-auto">
                {companionOptions.candidates.map((c) => (
                  <li key={c.id}>
                    <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-accent/50">
                      <input
                        type="checkbox"
                        checked={shareIds.has(c.id)}
                        onChange={(e) =>
                          setShareIds((cur) => {
                            const next = new Set(cur);
                            if (e.target.checked) next.add(c.id);
                            else next.delete(c.id);
                            return next;
                          })
                        }
                        className="size-4 accent-[var(--primary)]"
                      />
                      {c.name}
                    </label>
                    {shareIds.has(c.id) && <input type="hidden" name="shareUserId" value={c.id} />}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Notizen und Bewertung</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Field label="Notizen" htmlFor="notes" error={errors.notes}>
            <Textarea id="notes" name="notes" rows={5} value={v.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Verhältnisse, Eindrücke, Tipps …" />
          </Field>
          <div className="space-y-1.5">
            <Label id="rating-label">Bewertung</Label>
            <div className="flex items-center gap-1" role="radiogroup" aria-labelledby="rating-label">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} ${n === 1 ? "Stern" : "Sterne"}`}
                  onClick={() => setRating(rating === n ? null : n)}
                  className="rounded p-1 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <StarIcon className={cn("size-6", rating != null && n <= rating ? "fill-alpenglow text-alpenglow" : "text-muted-foreground")} aria-hidden />
                </button>
              ))}
              {rating != null && (
                <Button type="button" variant="ghost" size="xs" onClick={() => setRating(null)}>
                  Zurücksetzen
                </Button>
              )}
            </div>
            <input type="hidden" name="rating" value={rating ?? ""} />
          </div>
        </CardContent>
      </Card>

      <div className="sticky bottom-16 z-10 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur lg:bottom-0">
        <Button asChild variant="ghost">
          <Link href={initial.id ? `/tours/${initial.id}` : "/tours"}>Abbrechen</Link>
        </Button>
        <Button type="submit" disabled={pending || parsing}>
          {pending && <LoaderCircleIcon className="animate-spin" aria-hidden />}
          {pending ? "Speichern …" : initial.id ? "Änderungen speichern" : "Tour speichern"}
        </Button>
      </div>
    </form>
  );
}
