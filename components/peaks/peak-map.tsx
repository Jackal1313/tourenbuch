"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { STYLE, type BaseLayer } from "@/components/tours/map-base";
import { cn } from "@/lib/utils";

export interface MapPeak {
  key: string;
  name: string;
  ele: number | null;
  ascents: number;
  lat: number;
  lon: number;
  /** Nicht besuchter Gipfel (grauer Punkt, Popup mit Idee-Link). */
  unvisited?: { osmId: number; ideaTourId: string | null; sub: string | null };
}

const SRC = "peaks";
const COLOR = "#E0684B"; // Alpenglühen

/** Popup als DOM (kein innerHTML: Namen koennen von Nutzern stammen). */
function popupContent(p: MapPeak): HTMLElement {
  const root = document.createElement("div");
  root.style.cssText = "font:14px/1.4 system-ui,sans-serif;color:#1E2422;min-width:140px";
  const title = document.createElement("div");
  title.style.fontWeight = "600";
  title.textContent = p.name;
  const meta = document.createElement("div");
  meta.style.cssText = "font-size:12px;color:#5B6670";
  meta.textContent = [p.ele ? `${p.ele} m` : null, `${p.ascents}× bestiegen`].filter(Boolean).join(" · ");
  root.append(title, meta);
  if (p.unvisited) {
    meta.textContent = [p.ele ? `${p.ele} m` : null, "nicht besucht", p.unvisited.sub].filter(Boolean).join(" · ");
    const a = document.createElement("a");
    a.href = p.unvisited.ideaTourId ? `/tours/${p.unvisited.ideaTourId}` : `/tours/new?status=idea&peak=${p.unvisited.osmId}`;
    a.textContent = p.unvisited.ideaTourId ? "Idee ansehen" : "Als Idee anlegen";
    a.style.cssText = "display:inline-block;margin-top:6px;font-size:13px;color:#1F4D3A;text-decoration:underline";
    root.append(a);
  }
  return root;
}

/** Karte der bestiegenen Gipfel (nur Gipfel mit bekannten Koordinaten aus dem OSM-Katalog). */
export function PeakMap({ peaks, className }: { peaks: MapPeak[]; className?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const peaksRef = useRef(peaks);
  const [base, setBase] = useState<BaseLayer>("topo");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    peaksRef.current = peaks;
  }, [peaks]);

  useEffect(() => {
    if (!container.current) return;
    const map = new maplibregl.Map({ container: container.current, style: STYLE, attributionControl: { compact: true }, cooperativeGestures: true, center: [11.4, 47.0], zoom: 6 });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    map.on("load", () => {
      map.addSource(SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "peaks-point",
        type: "circle",
        source: SRC,
        paint: {
          "circle-color": ["case", ["get", "unvisited"], "#8A9490", COLOR],
          "circle-radius": ["case", ["get", "unvisited"], 5, ["interpolate", ["linear"], ["get", "ascents"], 1, 6, 5, 10, 10, 14]],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });
      map.on("mouseenter", "peaks-point", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "peaks-point", () => (map.getCanvas().style.cursor = ""));
      map.on("click", "peaks-point", (e) => {
        const key = e.features?.[0]?.properties?.key as string | undefined;
        const p = peaksRef.current.find((x) => x.key === key);
        if (!p) return;
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ closeButton: true, maxWidth: "260px" }).setLngLat([p.lon, p.lat]).setDOMContent(popupContent(p)).addTo(map);
      });
      setReady(true);
    });
    return () => {
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource(SRC) as maplibregl.GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: peaks.map((p) => ({
        type: "Feature",
        properties: { key: p.key, ascents: p.ascents, unvisited: Boolean(p.unvisited) },
        geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      })),
    });
    if (!peaks.length) return;
    const shown = peaks.filter((p) => !p.unvisited);
    const fit = shown.length ? shown : peaks;
    const first: [number, number] = [fit[0]!.lon, fit[0]!.lat];
    const b = fit.reduce((acc, p) => acc.extend([p.lon, p.lat]), new maplibregl.LngLatBounds(first, first));
    map.fitBounds(b, { padding: 40, maxZoom: 11, animate: false });
  }, [peaks, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      map.setLayoutProperty("topo", "visibility", base === "topo" ? "visible" : "none");
      map.setLayoutProperty("osm", "visibility", base === "osm" ? "visible" : "none");
    };
    if (map.isStyleLoaded()) apply();
    else map.once("load", apply);
  }, [base]);

  return (
    <div className={cn("relative overflow-hidden rounded-xl border", className)}>
      <div ref={container} className="h-[45vh] min-h-64 w-full" data-testid="peak-map" />
      <div className="absolute top-2 left-2 z-10 inline-flex overflow-hidden rounded-lg border bg-card/95 text-xs shadow" role="group" aria-label="Kartenebene">
        {(
          [
            ["topo", "Topo"],
            ["osm", "Straßen"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={base === id}
            onClick={() => setBase(id)}
            className={cn("min-h-8 px-2.5 py-1.5 font-medium", base === id ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
