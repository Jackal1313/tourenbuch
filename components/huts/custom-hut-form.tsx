"use client";

import { useState } from "react";
import { LocateFixedIcon } from "lucide-react";
import { saveCustomHutAction } from "@/app/(app)/huts/actions";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { CUSTOM_HUT_TYPE_LABELS } from "@/lib/labels";
import { CUSTOM_HUT_TYPES, type CustomHutType } from "@/lib/types";

export interface CustomHutDraft {
  id: string;
  name: string;
  lat: number;
  lon: number;
  ele: number | null;
  type: CustomHutType;
  mountainRange: string | null;
  website: string | null;
  notes: string | null;
}

/** Eigene Huette (Alm, Gasthaus, Biwak, fehlende Huette) anlegen oder aendern. */
export function CustomHutForm({ hut }: { hut?: CustomHutDraft }) {
  const [lat, setLat] = useState(hut ? String(hut.lat).replace(".", ",") : "");
  const [lon, setLon] = useState(hut ? String(hut.lon).replace(".", ",") : "");
  const [geoError, setGeoError] = useState<string | null>(null);

  function locate() {
    setGeoError(null);
    if (!navigator.geolocation) return setGeoError("Standort wird vom Gerät nicht unterstützt.");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLat(p.coords.latitude.toFixed(5).replace(".", ","));
        setLon(p.coords.longitude.toFixed(5).replace(".", ","));
      },
      () => setGeoError("Standort nicht verfügbar. Bitte Koordinaten eintragen."),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  return (
    <ActionForm action={saveCustomHutAction} className="space-y-4" resetOnSuccess={false}>
      {() => (
        <>
          {hut && <input type="hidden" name="id" value={hut.id} />}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ch-name">Name</Label>
              <Input id="ch-name" name="name" required maxLength={200} defaultValue={hut?.name ?? ""} placeholder="z. B. Moaralm" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ch-type">Art</Label>
              <NativeSelect id="ch-type" name="type" defaultValue={hut?.type ?? "alm"}>
                {CUSTOM_HUT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {CUSTOM_HUT_TYPE_LABELS[t]}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ch-ele">Höhe (m)</Label>
              <Input id="ch-ele" name="ele" inputMode="numeric" defaultValue={hut?.ele ?? ""} placeholder="1650" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ch-lat">Breitengrad</Label>
              <Input id="ch-lat" name="lat" inputMode="decimal" required value={lat} onChange={(e) => setLat(e.target.value)} placeholder="47,0545" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ch-lon">Längengrad</Label>
              <Input id="ch-lon" name="lon" inputMode="decimal" required value={lon} onChange={(e) => setLon(e.target.value)} placeholder="12,6808" />
            </div>
            <div className="sm:col-span-2">
              <Button type="button" variant="outline" size="sm" onClick={locate}>
                <LocateFixedIcon aria-hidden /> Meinen Standort übernehmen
              </Button>
              {geoError && <p className="mt-1.5 text-sm text-destructive">{geoError}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ch-range">Gebirge</Label>
              <Input id="ch-range" name="mountainRange" maxLength={200} defaultValue={hut?.mountainRange ?? ""} placeholder="z. B. Glocknergruppe" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ch-web">Website</Label>
              <Input id="ch-web" name="website" inputMode="url" maxLength={500} defaultValue={hut?.website ?? ""} placeholder="www.beispiel.at" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ch-notes">Notizen</Label>
              <Textarea id="ch-notes" name="notes" rows={3} maxLength={4000} defaultValue={hut?.notes ?? ""} />
            </div>
          </div>
          <SubmitButton pendingLabel="Speichern …">
            {hut ? "Änderungen speichern" : "Hütte anlegen"}
          </SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
