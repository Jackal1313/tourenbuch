"use client";

import { useActionState } from "react";
import { saveManualWeatherAction, type WeatherFormState } from "@/app/(app)/tours/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { WEATHER_SYMBOL_LABELS } from "@/lib/labels";
import { WEATHER_SYMBOLS } from "@/lib/types";

interface Props {
  tourId: string;
  initial: { symbol: string | null; tempMin: number | null; tempMax: number | null; windMaxKmh: number | null; note: string | null };
}

export function ManualWeatherForm({ tourId, initial }: Props) {
  const [state, action, pending] = useActionState<WeatherFormState, FormData>(saveManualWeatherAction.bind(null, tourId), null);
  const num = (n: number | null) => (n == null ? "" : String(n).replace(".", ","));
  return (
    <form action={action} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div className="col-span-2 space-y-1.5 sm:col-span-1">
        <Label htmlFor="w-symbol">Wetter</Label>
        <NativeSelect id="w-symbol" name="symbol" defaultValue={initial.symbol ?? ""}>
          <option value="">–</option>
          {WEATHER_SYMBOLS.map((s) => (
            <option key={s} value={s}>
              {WEATHER_SYMBOL_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="w-tmin">Temp. min (°C)</Label>
        <Input id="w-tmin" name="tempMin" inputMode="decimal" defaultValue={num(initial.tempMin)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="w-tmax">Temp. max (°C)</Label>
        <Input id="w-tmax" name="tempMax" inputMode="decimal" defaultValue={num(initial.tempMax)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="w-wind">Wind (km/h)</Label>
        <Input id="w-wind" name="windMaxKmh" inputMode="decimal" defaultValue={num(initial.windMaxKmh)} />
      </div>
      <div className="col-span-2 space-y-1.5 sm:col-span-4">
        <Label htmlFor="w-note">Notiz</Label>
        <Textarea id="w-note" name="note" rows={2} defaultValue={initial.note ?? ""} maxLength={1000} />
      </div>
      <div className="col-span-2 flex items-center gap-3 sm:col-span-4">
        <Button type="submit" disabled={pending}>
          {pending ? "Speichern …" : "Wetter speichern"}
        </Button>
        {state && (
          <p role="status" className={state.ok ? "text-sm text-latsche" : "text-sm text-destructive"}>
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
