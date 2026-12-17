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

/** Ereignis der Liste: Karte auf einen nicht besuchten Gipfel zoomen (`detail` = OSM-ID). */
export const PEAK_FOCUS_EVENT = "peak-focus";

const VISITED = { src: "peaks-v", cluster: "peaks-v-cluster", point: "peaks-v-point" } as const;
const UNVISITED = { src: "peaks-u", cluster: "peaks-u-cluster", point: "peaks-u-point" } as const;
const COLOR = "#E0684B"; // Alpenglühen
const GREY = "#8A9490";
const CLUSTER_OPTS = { cluster: true, clusterRadius: 40, clusterMaxZoom: 11 } as const;
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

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

const toGeoJson = (peaks: readonly MapPeak[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: peaks.map((p) => ({
    type: "Feature",
    properties: { key: p.key, ascents: p.ascents },
    geometry: { type: "Point", coordinates: [p.lon, p.lat] },
  })),
});

function fit(map: maplibregl.Map, peaks: readonly MapPeak[]) {
  if (!peaks.length) return;
  const first: [number, number] = [peaks[0]!.lon, peaks[0]!.lat];
  const b = peaks.reduce((acc, p) => acc.extend([p.lon, p.lat]), new maplibregl.LngLatBounds(first, first));
  map.fitBounds(b, { padding: 40, maxZoom: 11, animate: false });
}

interface Props {
  /** Besuchte Gipfel. */
  peaks: MapPeak[];
  /** API-URL der nicht besuchten Gipfel (erst beim Einschalten geladen, im Browser geclustert). */
  unvisitedUrl?: string;
  /** Nicht besuchte Gipfel einschalten (z. B. Reiter "Nicht besucht"); danach frei umschaltbar. */
  showUnvisitedInitially?: boolean;
  className?: string;
}

/** Karte der besuchten (orange) und optional der nicht besuchten (grau) Gipfel, je mit eigenen Clustern. */
export function PeakMap({ peaks, unvisitedUrl, showUnvisitedInitially = false, className }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const [base, setBase] = useState<BaseLayer>("topo");
  const [ready, setReady] = useState(false);
  const [showUnvisited, setShowUnvisited] = useState(showUnvisitedInitially);
  const [extra, setExtra] = useState<MapPeak[]>([]);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = failedUrl != null && failedUrl === unvisitedUrl;
  const loading = showUnvisited && unvisitedUrl != null && loadedUrl !== unvisitedUrl && !failed;

  const focusRef = useRef<((id: number) => boolean) | null>(null);
  const pendingFocus = useRef<number | null>(null);
  const fitted = useRef(false);
  const visitedRef = useRef(peaks);
  const extraRef = useRef(extra);
  useEffect(() => {
    visitedRef.current = peaks;
    extraRef.current = extra;
  }, [peaks, extra]);

  // Reiter "Nicht besucht" schaltet die Ebene ein (State beim Rendern angleichen, kein Effekt noetig)
  const [prevInitially, setPrevInitially] = useState(showUnvisitedInitially);
  if (prevInitially !== showUnvisitedInitially) {
    setPrevInitially(showUnvisitedInitially);
    if (showUnvisitedInitially) setShowUnvisited(true);
  }

  // Nicht besuchte Gipfel nachladen, nur solange die Ebene an ist (kompaktes JSON statt Seitendaten)
  useEffect(() => {
    if (!unvisitedUrl || !showUnvisited || loadedUrl === unvisitedUrl || failedUrl === unvisitedUrl) return;
    const ctrl = new AbortController();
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
        setLoadedUrl(unvisitedUrl);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailedUrl(unvisitedUrl);
      });
    return () => ctrl.abort();
  }, [unvisitedUrl, showUnvisited, loadedUrl, failedUrl]);

  useEffect(() => {
    if (!container.current) return;
    const map = new maplibregl.Map({ container: container.current, style: STYLE, attributionControl: { compact: true }, cooperativeGestures: true, center: [11.4, 47.0], zoom: 6 });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");

    const showPopup = (p: MapPeak | undefined) => {
      if (!p) return;
      popupRef.current?.remove();
      popupRef.current = new maplibregl.Popup({ closeButton: true, maxWidth: "260px" }).setLngLat([p.lon, p.lat]).setDOMContent(popupContent(p)).addTo(map);
    };

    map.on("load", () => {
      for (const [set, clusterColor, pointPaint, list] of [
        [UNVISITED, "#5B6670", { "circle-color": GREY, "circle-radius": 5 }, extraRef],
        [VISITED, "#B8472C", { "circle-color": COLOR, "circle-radius": ["interpolate", ["linear"], ["get", "ascents"], 1, 6, 5, 10, 10, 14] }, visitedRef],
      ] as const) {
        map.addSource(set.src, { type: "geojson", data: EMPTY, ...CLUSTER_OPTS });
        map.addLayer({
          id: set.cluster,
          type: "circle",
          source: set.src,
          filter: ["has", "point_count"],
          layout: { visibility: set === UNVISITED ? "none" : "visible" },
          paint: {
            "circle-color": clusterColor,
            "circle-opacity": 0.78,
            "circle-radius": ["step", ["get", "point_count"], 11, 10, 15, 50, 20, 300, 26, 2000, 32],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2,
          },
        });
        map.addLayer({
          id: set.point,
          type: "circle",
          source: set.src,
          filter: ["!", ["has", "point_count"]],
          layout: { visibility: set === UNVISITED ? "none" : "visible" },
          paint: { ...pointPaint, "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } as maplibregl.CircleLayerSpecification["paint"],
        });
        attachClusterLabels(map, set.src, set.cluster);
        for (const layer of [set.cluster, set.point]) {
          map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
        }
        map.on("click", set.cluster, async (e) => {
          const f = map.queryRenderedFeatures(e.point, { layers: [set.cluster] })[0];
          const id = f?.properties?.cluster_id as number | undefined;
          if (id == null || f?.geometry.type !== "Point") return;
          const zoom = await (map.getSource(set.src) as maplibregl.GeoJSONSource).getClusterExpansionZoom(id);
          map.easeTo({ center: f.geometry.coordinates as [number, number], zoom });
        });
        map.on("click", set.point, (e) => {
          const key = e.features?.[0]?.properties?.key as string | undefined;
          showPopup(list.current.find((x) => x.key === key));
        });
      }
      setReady(true);
    });

    // "Auf Karte zeigen" in der Liste
    focusRef.current = (id) => {
      const p = extraRef.current.find((x) => x.unvisited?.osmId === id);
      if (!p) return false;
      const c = map.getCenter();
      if (Math.abs(c.lng - p.lon) < 1e-4 && Math.abs(c.lat - p.lat) < 1e-4 && map.getZoom() >= 11.9) {
        showPopup(p); // schon dort: kein Flug, also auch kein `moveend`
      } else {
        map.flyTo({ center: [p.lon, p.lat], zoom: 12 });
        map.once("moveend", () => showPopup(p));
      }
      return true;
    };
    const onFocus = (e: Event) => {
      const id = (e as CustomEvent<number>).detail;
      // Ebene einschalten; sind die Gipfel noch nicht geladen, folgt der Zoom nach dem Laden
      setShowUnvisited(true);
      if (!focusRef.current?.(id)) pendingFocus.current = id;
    };
    window.addEventListener(PEAK_FOCUS_EVENT, onFocus);

    return () => {
      window.removeEventListener(PEAK_FOCUS_EVENT, onFocus);
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  // Besuchte Gipfel schreiben; Ausschnitt auf sie anpassen
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource(VISITED.src) as maplibregl.GeoJSONSource | undefined)?.setData(toGeoJson(peaks));
    // Ausschnitt nur einmal einpassen: nach Filteraenderungen bleibt die Ansicht stehen
    if (!fitted.current && peaks.length) {
      fitted.current = true;
      fit(map, peaks);
    }
  }, [peaks, ready]);

  // Nicht besuchte Gipfel schreiben; ohne besuchte Gipfel darauf einpassen
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource(UNVISITED.src) as maplibregl.GeoJSONSource | undefined)?.setData(toGeoJson(extra));
    if (!fitted.current && !visitedRef.current.length && extra.length && pendingFocus.current == null) {
      fitted.current = true;
      fit(map, extra);
    }
    if (pendingFocus.current != null && extra.length) {
      const id = pendingFocus.current;
      pendingFocus.current = null;
      // extraRef wird im selben Render per Effekt gesetzt; Aufruf daher nach dem Setzen
      setTimeout(() => focusRef.current?.(id), 0);
    }
  }, [extra, ready]);

  // Ebene ein-/ausblenden
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    for (const id of [UNVISITED.cluster, UNVISITED.point]) map.setLayoutProperty(id, "visibility", showUnvisited ? "visible" : "none");
    if (!showUnvisited) popupRef.current?.remove();
  }, [showUnvisited, ready]);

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

  const count = useMemo(() => (loadedUrl && showUnvisited ? extra.length : null), [loadedUrl, showUnvisited, extra.length]);

  return (
    <div id="peak-map" className={cn("relative overflow-hidden rounded-xl border", className)}>
      <div ref={container} className="h-[45vh] min-h-64 w-full" data-testid="peak-map" />
      <div className="absolute top-2 left-2 z-10 flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-lg border bg-card/95 text-xs shadow" role="group" aria-label="Kartenebene">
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
        {unvisitedUrl && (
          <button
            type="button"
            aria-pressed={showUnvisited}
            onClick={() => setShowUnvisited((v) => !v)}
            className={cn(
              "inline-flex min-h-8 items-center gap-1.5 rounded-lg border bg-card/95 px-2.5 py-1.5 text-xs font-medium shadow focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              !showUnvisited && "text-muted-foreground",
            )}
          >
            <span className="size-2.5 rounded-full" style={{ background: GREY }} aria-hidden />
            Nicht besuchte{count != null ? ` (${count})` : ""}
          </button>
        )}
      </div>
      {showUnvisited && (loading || failed) && (
        <p role="status" className="absolute right-12 bottom-6 z-10 rounded-lg border bg-card/95 px-2.5 py-1.5 text-xs shadow">
          {failed ? "Gipfel konnten nicht geladen werden." : "Gipfel werden geladen …"}
        </p>
      )}
    </div>
  );
}
