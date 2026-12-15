import { CloudFogIcon, CloudIcon, CloudLightningIcon, CloudRainIcon, CloudSnowIcon, CloudSunIcon, SunIcon, type LucideIcon } from "lucide-react";
import { symbolForWeatherCode } from "@/lib/weather";
import { WEATHER_SYMBOL_LABELS } from "@/lib/labels";
import type { WeatherSymbol } from "@/lib/types";

const ICONS: Record<WeatherSymbol, LucideIcon> = {
  sunny: SunIcon,
  partly_cloudy: CloudSunIcon,
  cloudy: CloudIcon,
  rain: CloudRainIcon,
  snow: CloudSnowIcon,
  fog: CloudFogIcon,
  storm: CloudLightningIcon,
};

export function resolveSymbol(symbol: string | null | undefined, code: number | null | undefined): WeatherSymbol | null {
  if (symbol && symbol in ICONS) return symbol as WeatherSymbol;
  if (code != null) return symbolForWeatherCode(code);
  return null;
}

export function WeatherIcon({ symbol, code, className }: { symbol?: string | null; code?: number | null; className?: string }) {
  const s = resolveSymbol(symbol, code);
  if (!s) return null;
  const Icon = ICONS[s];
  return <Icon className={className ?? "size-4"} aria-label={WEATHER_SYMBOL_LABELS[s]} role="img" />;
}
