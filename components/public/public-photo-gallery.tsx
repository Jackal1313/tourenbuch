"use client";

import { useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface PublicGalleryPhoto {
  id: string;
  caption: string | null;
  hasThumb: boolean;
}

/** Fotogalerie der oeffentlichen Ansicht (nur lesen). Bilder kommen ueber `/api/s/<token>/photos/<id>`. */
export function PublicPhotoGallery({ token, photos }: { token: string; photos: PublicGalleryPhoto[] }) {
  const [open, setOpen] = useState<number | null>(null);
  if (photos.length === 0) return null;
  const src = (p: PublicGalleryPhoto, thumb = false) => `/api/s/${token}/photos/${p.id}${thumb && p.hasThumb ? "?thumb=1" : ""}`;
  const current = open != null ? photos[open] : undefined;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Fotos ({photos.length})</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setOpen(i)}
                className="group relative block aspect-square w-full overflow-hidden rounded-lg border bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- geschuetzte Route, keine Bildoptimierung */}
                <img src={src(p, true)} alt={p.caption ?? `Foto ${i + 1}`} loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover transition-transform group-hover:scale-105" />
              </button>
            </li>
          ))}
        </ul>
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
                <img src={src(current)} alt={current.caption ?? `Foto ${open + 1}`} referrerPolicy="no-referrer" className="max-h-[65vh] w-auto max-w-full rounded-lg object-contain" />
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
              <p className="min-h-6 text-sm">{current.caption ?? <span className="text-muted-foreground">Keine Bildunterschrift</span>}</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
