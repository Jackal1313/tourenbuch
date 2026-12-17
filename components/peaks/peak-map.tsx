"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { attachClusterLabels } from "@/components/tours/cluster-labels";
import { STYLE, type BaseLayer } from "@/components/tours/map-base";
import type { UnvisitedMapData } from "@/app/api/peaks/unvisited/route";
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
export function PeakMap({ peaks: own, unvisitedUrl, className }: { peaks: MapPeak[]; /** API-URL der nicht besuchten Gipfel (werden im Browser geladen und geclustert). */ unvisitedUrl?: string; className?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const [extra, setExtra] = useState<MapPeak[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const peaks = useMemo(() => (extra.length ? [...own, ...extra] : own), [own, extra]);
  const peaksRef = useRef(peaks);
  const [base, setBase] = useState<BaseLayer>("topo");
  const [ready, setReady] = useState(false);

  // Nicht besuchte Gipfel nachladen (kompaktes JSON statt Seitendaten)
  useEffect(() => {
    if (!unvisitedUrl) return;
    const ctrl = new AbortController();
    setStatus("loading");
    fetch(unvisitedUrl, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<UnvisitedMapData>) : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        setExtra(
          d.peaks.map(([id, lat, lon, ele, parent, name]) => ({
            key: `osm:${id}`,
            name,
            ele,
            ascents: 0,
            lat,
            lon,
            unvisited: { osmId: id, ideaTourId: d.ideas[id] ?? null, sub: parent ? `Nebengipfel von ${parent}` : null },
          })),
        );
        setStatus("idle");
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setStatus("error");
      });
    return () => ctrl.abort();
  }, [unvisitedUrl]);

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
      map.addSource(SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] }, cluster: true, clusterRadius: 40, clusterMaxZoom: 11 });
      map.addLayer({
        id: "peaks-cluster",
        type: "circle",
        source: SRC,
        filter: ["has", "point_count"],
        paint: {
          "circle-color": "#5B6670",
          "circle-opacity": 0.75,
          "circle-radius": ["step", ["get", "point_count"], 11, 10, 15, 50, 20, 300, 26, 2000, 32],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });
      map.addLayer({
        id: "peaks-point",
        type: "circle",
        source: SRC,
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["case", ["get", "unvisited"], "#8A9490", COLOR],
          "circle-radius": ["case", ["get", "unvisited"], 5, ["interpolate", ["linear"], ["get", "ascents"], 1, 6, 5, 10, 10, 14]],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });
      attachClusterLabels(map, SRC, "peaks-cluster");
      for (const layer of ["peaks-cluster", "peaks-point"]) {
        map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
      }
      map.on("click", "peaks-cluster", async (e) => {
        const f = map.queryRenderedFeatures(e.point, { layers: ["peaks-cluster"] })[0];
        const id = f?.properties?.cluster_id as number | undefined;
        if (id == null || f?.geometry.type !== "Point") return;
        const zoom = await (map.getSource(SRC) as maplibregl.GeoJSONSource).getClusterExpansionZoom(id);
        map.easeTo({ center: f.geometry.coordinates as [number, number], zoom });
      });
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
      {status !== "idle" && (
        <p role="status" className="absolute right-12 bottom-6 z-10 rounded-lg border bg-card/95 px-2.5 py-1.5 text-xs shadow">
          {status === "loading" ? "Gipfel werden geladen …" : "Gipfel konnten nicht geladen werden."}
        </p>
      )}
    </div>
  );
}
