"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon, ImagePlusIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { deletePhotoAction, updatePhotoCaptionAction } from "@/app/(app)/tours/photo-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { resizePhoto } from "@/lib/image-resize";
import { MAX_CAPTION_LENGTH, MAX_PHOTOS_PER_TOUR } from "@/lib/photos";

export interface GalleryPhoto {
  id: string;
  caption: string | null;
  width: number | null;
  height: number | null;
  hasThumb: boolean;
}

const src = (p: GalleryPhoto, thumb = false) => `/api/photos/${p.id}${thumb && p.hasThumb ? "?thumb=1" : ""}`;

/** Fotogalerie der Tour mit Lightbox; Besitzer koennen hochladen, beschriften und loeschen. */
export function PhotoGallery({ tourId, photos, canEdit }: { tourId: string; photos: GalleryPhoto[]; canEdit: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const current = open != null ? photos[open] : undefined;
  const remaining = MAX_PHOTOS_PER_TOUR - photos.length;

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const list = [...files].slice(0, Math.max(0, remaining));
    const problems: string[] = [];
    for (let i = 0; i < list.length; i++) {
      const file = list[i]!;
      setBusy(`Foto ${i + 1} von ${list.length} wird hochgeladen …`);
      try {
        if (!file.type.startsWith("image/")) throw new Error(`${file.name}: keine Bilddatei`);
        const r = await resizePhoto(file);
        const body = new FormData();
        body.set("image", r.image, "photo");
        body.set("thumb", r.thumb, "thumb");
        body.set("width", String(r.width));
        body.set("height", String(r.height));
        const res = await fetch(`/api/tours/${tourId}/photos`, { method: "POST", body });
        if (!res.ok) {
          const j = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(`${file.name}: ${j?.error ?? "Upload fehlgeschlagen"}`);
        }
      } catch (e) {
        problems.push(e instanceof Error ? e.message : `${file.name}: Fehler`);
      }
    }
    if (files.length > list.length) problems.push(`Nur ${MAX_PHOTOS_PER_TOUR} Fotos pro Tour: ${files.length - list.length} nicht hochgeladen.`);
    setBusy(null);
    if (input.current) input.current.value = "";
    if (problems.length) setError(problems.join(" "));
    router.refresh();
  }

  if (photos.length === 0 && !canEdit) return null;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Fotos{photos.length ? ` (${photos.length})` : ""}</CardTitle>
        {canEdit && (
          <>
            <input
              ref={input}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              aria-label="Fotos auswählen"
              onChange={(e) => void upload(e.target.files)}
              disabled={busy != null || remaining <= 0}
            />
            <Button type="button" variant="outline" size="sm" disabled={busy != null || remaining <= 0} onClick={() => input.current?.click()}>
              <ImagePlusIcon aria-hidden /> Fotos hinzufügen
            </Button>
          </>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {busy && (
          <p role="status" className="text-sm text-muted-foreground">
            {busy}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {photos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Noch keine Fotos. Sie werden vor dem Hochladen auf höchstens 1600 px verkleinert.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(i);
                    setEditing(false);
                  }}
                  className="group relative block aspect-square w-full overflow-hidden rounded-lg border bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- geschuetzte Route, keine Bildoptimierung noetig */}
                  <img src={src(p, true)} alt={p.caption ?? `Foto ${i + 1}`} loading="lazy" className="size-full object-cover transition-transform group-hover:scale-105" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={open != null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="max-h-[95vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>
              Foto {open != null ? open + 1 : ""} von {photos.length}
            </DialogTitle>
            <DialogDescription className="sr-only">Vergrößerte Ansicht mit Bildunterschrift</DialogDescription>
          </DialogHeader>
          {current && open != null && (
            <div className="space-y-3">
              <div className="relative flex justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element -- geschuetzte Route */}
                <img src={src(current)} alt={current.caption ?? `Foto ${open + 1}`} className="max-h-[65vh] w-auto max-w-full rounded-lg object-contain" />
                {photos.length > 1 && (
                  <>
                    <Button type="button" variant="secondary" size="icon" aria-label="Vorheriges Foto" className="absolute top-1/2 left-1 -translate-y-1/2" onClick={() => setOpen((open - 1 + photos.length) % photos.length)}>
                      <ChevronLeftIcon aria-hidden />
                    </Button>
                    <Button type="button" variant="secondary" size="icon" aria-label="Nächstes Foto" className="absolute top-1/2 right-1 -translate-y-1/2" onClick={() => setOpen((open + 1) % photos.length)}>
                      <ChevronRightIcon aria-hidden />
                    </Button>
                  </>
                )}
              </div>
              {editing && canEdit ? (
                <form
                  action={async (fd) => {
                    await updatePhotoCaptionAction(fd);
                    setEditing(false);
                    router.refresh();
                  }}
                  className="flex gap-2"
                >
                  <input type="hidden" name="photoId" value={current.id} />
                  <Input name="caption" defaultValue={current.caption ?? ""} maxLength={MAX_CAPTION_LENGTH} placeholder="Bildunterschrift" aria-label="Bildunterschrift" autoFocus />
                  <Button type="submit">Speichern</Button>
                </form>
              ) : (
                <p className="min-h-6 text-sm">{current.caption ?? <span className="text-muted-foreground">Keine Bildunterschrift</span>}</p>
              )}
              {canEdit && !editing && (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
                    <PencilIcon aria-hidden /> Beschriften
                  </Button>
                  <form
                    action={async (fd) => {
                      if (!window.confirm("Dieses Foto endgültig löschen?")) return;
                      await deletePhotoAction(fd);
                      setOpen(null);
                      router.refresh();
                    }}
                  >
                    <input type="hidden" name="photoId" value={current.id} />
                    <Button type="submit" variant="destructive" size="sm">
                      <Trash2Icon aria-hidden /> Löschen
                    </Button>
                  </form>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
