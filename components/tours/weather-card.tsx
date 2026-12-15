import { CloudSunIcon, WindIcon, SnowflakeIcon, DropletsIcon, ThermometerIcon, CloudIcon, MountainSnowIcon } from "lucide-react";
import { fetchWeatherAction } from "@/app/(app)/tours/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { WeatherRow } from "@/lib/db/repos/weather";
import { formatNumber1 } from "@/lib/format";
import { WEATHER_SYMBOL_LABELS } from "@/lib/labels";
import { weatherCodeLabel, type WeatherData } from "@/lib/weather";
import { ManualWeatherForm } from "./manual-weather-form";
import { resolveSymbol, WeatherIcon } from "./weather-icon";

export interface WeatherView {
  symbol: string | null;
  code: number | null;
  tempMin: number | null;
  tempMax: number | null;
  tempSummit: number | null;
  precipitationMm: number | null;
  snowfallCm: number | null;
  windMaxKmh: number | null;
  gustsKmh: number | null;
  cloudCoverPct: number | null;
  freezingLevelM: number | null;
  note: string | null;
}

export const weatherViewFromRow = (w: WeatherRow): WeatherView => ({
  symbol: w.symbol,
  code: w.weatherCode,
  tempMin: w.tempMin,
  tempMax: w.tempMax,
  tempSummit: w.tempSummitTime,
  precipitationMm: w.precipitationMm,
  snowfallCm: w.snowfallCm,
  windMaxKmh: w.windMaxKmh,
  gustsKmh: w.gustsKmh,
  cloudCoverPct: w.cloudCoverPct,
  freezingLevelM: w.freezingLevelM,
  note: w.note,
});

export const weatherViewFromData = (w: WeatherData): WeatherView => ({
  symbol: w.symbol,
  code: w.weatherCode,
  tempMin: w.tempMin,
  tempMax: w.tempMax,
  tempSummit: w.tempSummitTime,
  precipitationMm: w.precipitationMm,
  snowfallCm: w.snowfallCm,
  windMaxKmh: w.windMaxKmh,
  gustsKmh: w.gustsKmh,
  cloudCoverPct: w.cloudCoverPct,
  freezingLevelM: w.freezingLevelM,
  note: null,
});

function Item({ icon: Icon, label, children }: { icon: typeof WindIcon; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="mt-0.5 size-4 shrink-0 text-glacier" aria-hidden />
      <div>
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="font-medium tabular-nums">{children}</dd>
      </div>
    </div>
  );
}

interface Props {
  tourId: string;
  mode: "stored" | "forecast" | "none";
  view: WeatherView | null;
  source?: "auto" | "manual";
  canEdit: boolean;
  /** Fuer gemachte Touren: ist ein automatischer Abruf prinzipiell moeglich (Datum + Ort)? */
  autoPossible: boolean;
  /** Hinweistext bei `none`. */
  emptyHint?: string;
}

export function WeatherCard({ tourId, mode, view, source, canEdit, autoPossible, emptyHint }: Props) {
  const sym = view ? resolveSymbol(view.symbol, view.code) : null;
  const label = view ? (view.code != null ? weatherCodeLabel(view.code) : sym ? WEATHER_SYMBOL_LABELS[sym] : "") : "";
  const manualInitial = {
    symbol: source === "manual" ? view?.symbol ?? null : null,
    tempMin: source === "manual" ? view?.tempMin ?? null : null,
    tempMax: source === "manual" ? view?.tempMax ?? null : null,
    windMaxKmh: source === "manual" ? view?.windMaxKmh ?? null : null,
    note: source === "manual" ? view?.note ?? null : null,
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <CloudSunIcon className="size-5 text-glacier" aria-hidden />
          {mode === "forecast" ? "Wettervorhersage" : "Wetter am Tourtag"}
          {mode === "stored" && source && <Badge variant="secondary">{source === "manual" ? "Manuell" : "Automatisch"}</Badge>}
        </CardTitle>
        {mode === "forecast" && <CardDescription>Live von Open-Meteo, wird nicht gespeichert. Beim Markieren als „gemacht“ wird das tatsächliche Wetter ermittelt.</CardDescription>}
        {mode === "stored" && source === "auto" && <CardDescription>Quelle: Open-Meteo am höchsten Gipfel bzw. Startpunkt.</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-4">
        {view ? (
          <>
            <div className="flex items-center gap-3">
              <WeatherIcon symbol={view.symbol} code={view.code} className="size-10 text-glacier" />
              <p className="text-lg font-medium">{label || "–"}</p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
              {(view.tempMin != null || view.tempMax != null) && (
                <Item icon={ThermometerIcon} label="Temperatur">
                  {view.tempMin != null ? formatNumber1(view.tempMin) : "–"} … {view.tempMax != null ? formatNumber1(view.tempMax) : "–"} °C
                </Item>
              )}
              {view.tempSummit != null && (
                <Item icon={MountainSnowIcon} label="Zur Gipfelzeit">
                  {formatNumber1(view.tempSummit)} °C
                </Item>
              )}
              {view.freezingLevelM != null && <Item icon={SnowflakeIcon} label="Nullgradgrenze">{view.freezingLevelM} m</Item>}
              {view.precipitationMm != null && <Item icon={DropletsIcon} label="Niederschlag">{formatNumber1(view.precipitationMm)} mm</Item>}
              {view.snowfallCm != null && view.snowfallCm > 0 && <Item icon={SnowflakeIcon} label="Neuschnee">{formatNumber1(view.snowfallCm)} cm</Item>}
              {view.windMaxKmh != null && (
                <Item icon={WindIcon} label="Wind (max.)">
                  {Math.round(view.windMaxKmh)} km/h{view.gustsKmh != null ? `, Böen ${Math.round(view.gustsKmh)}` : ""}
                </Item>
              )}
              {view.cloudCoverPct != null && <Item icon={CloudIcon} label="Bewölkung">{view.cloudCoverPct} %</Item>}
            </dl>
            {view.note && <p className="text-sm whitespace-pre-line text-muted-foreground">{view.note}</p>}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{emptyHint ?? "Kein Wetter erfasst."}</p>
        )}

        {mode !== "forecast" && canEdit && (
          <div className="space-y-3 border-t pt-4">
            <div className="flex flex-wrap gap-2">
              {autoPossible && (
                <form action={fetchWeatherAction}>
                  <input type="hidden" name="id" value={tourId} />
                  {source === "manual" && <input type="hidden" name="reset" value="1" />}
                  <Button type="submit" variant="outline" size="sm">
                    {source === "manual" ? "Manuelle Werte verwerfen, automatisch abrufen" : view ? "Automatisch neu abrufen" : "Automatisch abrufen"}
                  </Button>
                </form>
              )}
            </div>
            <details className="group">
              <summary className="cursor-pointer text-sm font-medium text-primary select-none">
                {source === "manual" ? "Manuelle Werte bearbeiten" : "Wetter manuell eintragen"}
              </summary>
              <div className="mt-3">
                <ManualWeatherForm key={`${source}-${JSON.stringify(manualInitial)}`} tourId={tourId} initial={manualInitial} />
              </div>
            </details>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
