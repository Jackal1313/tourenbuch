"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { MapTour } from "@/lib/db/repos/tours";
import { formatDateDE } from "@/lib/dates";
import { TOUR_ABORTED_LABEL, TOUR_STATUS_LABELS, TOUR_TYPE_LABELS } from "@/lib/labels";
import { TOUR_STATUSES, type TourStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { attachClusterLabels } from "./cluster-labels";
import { STYLE, type BaseLayer } from "./map-base";

/** Statusfarben laut Farbthema: gemacht Latschengruen, Idee Alpengluehen. */
const STATUS_COLOR: Record<TourStatus, string> = { done: "#1F4D3A", idea: "#E0684B" };
const SRC = "tours";
/** Startpunkte als eigene, geclusterte Quelle (Linien lassen sich nicht sinnvoll clustern). */
const SRC_PTS = "tours-pts";

function toGeoJson(tours: MapTour[]): { lines: GeoJSON.FeatureCollection; points: GeoJSON.FeatureCollection } {
  const lines: GeoJSON.Feature[] = [];
  const points: GeoJSON.Feature[] = [];
  for (const t of tours) {
    const props = { id: t.id, status: t.status };
    if (t.track.length >= 2) lines.push({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: t.track } });
    if (t.start) points.push({ type: "Feature", properties: props, geometry: { type: "Point", coordinates: t.start } });
  }
  return { lines: { type: "FeatureCollection", features: lines }, points: { type: "FeatureCollection", features: points } };
}

/** Popup-Inhalt als DOM (kein innerHTML: Titel stammen von Nutzern). */
function popupContent(t: MapTour, hrefBase: string): HTMLElement {
  const root = document.createElement("div");
  root.style.cssText = "font:14px/1.4 system-ui,sans-serif;color:#1E2422;min-width:160px";
  const a = document.createElement("a");
  a.href = `${hrefBase}/${t.id}`;
  a.textContent = t.title;
  a.style.cssText = "font-weight:600;color:#1F4D3A;text-decoration:underline";
  const meta = document.createElement("div");
  meta.style.cssText = "margin-top:2px;font-size:12px;color:#5B6670";
  meta.textContent = [t.status === "done" && t.aborted ? TOUR_ABORTED_LABEL : TOUR_STATUS_LABELS[t.status], t.date ? formatDateDE(t.date) : null, TOUR_TYPE_LABELS[t.type] ?? t.type, t.isOwner ? null : `von ${t.ownerName}`]
    .filter(Boolean)
    .join(" · ");
  root.append(a, meta);
  return root;
}

/** Uebersichtskarte aller sichtbaren Touren (Linie, sonst Startpunkt), filterbar nach Status. */
export function OverviewMap({ tours, hrefBase = "/tours" }: { tours: MapTour[]; /** Basis der Tour-Links im Popup (oeffentlich: `/s/<token>/t`). */ hrefBase?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const toursRef = useRef(tours);
  const hrefBaseRef = useRef(hrefBase);
  const [base, setBase] = useState<BaseLayer>("topo");
  const [ready, setReady] = useState(false);
  const [shown, setShown] = useState<Record<TourStatus, boolean>>({ done: true, idea: true });

  const located = useMemo(() => tours.filter((t) => t.track.length >= 2 || t.start), [tours]);
  const visible = useMemo(() => located.filter((t) => shown[t.status]), [located, shown]);
  const counts = useMemo(
    () => Object.fromEntries(TOUR_STATUSES.map((s) => [s, located.filter((t) => t.status === s).length])) as Record<TourStatus, number>,
    [located],
  );
  useEffect(() => {
    toursRef.current = tours;
    hrefBaseRef.current = hrefBase;
  }, [tours, hrefBase]);

  useEffect(() => {
    if (!container.current) return;
    const map = new maplibregl.Map({ container: container.current, style: STYLE, attributionControl: { compact: true }, cooperativeGestures: true, center: [11.4, 47.3], zoom: 6 });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    const color: maplibregl.ExpressionSpecification = ["match", ["get", "status"], "done", STATUS_COLOR.done, STATUS_COLOR.idea];

    map.on("load", () => {
      map.addSource(SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "tours-casing", type: "line", source: SRC, filter: ["==", ["geometry-type"], "LineString"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 6, "line-opacity": 0.8 } });
      map.addLayer({ id: "tours-line", type: "line", source: SRC, filter: ["==", ["geometry-type"], "LineString"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": color, "line-width": 3.5 } });
      map.addSource(SRC_PTS, { type: "geojson", data: { type: "FeatureCollection", features: [] }, cluster: true, clusterRadius: 40, clusterMaxZoom: 11 });
      map.addLayer({
        id: "tours-cluster",
        type: "circle",
        source: SRC_PTS,
        filter: ["has", "point_count"],
        paint: { "circle-color": "#5B6670", "circle-opacity": 0.75, "circle-radius": ["step", ["get", "point_count"], 12, 10, 16, 50, 21, 200, 27], "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 },
      });
      map.addLayer({ id: "tours-start", type: "circle", source: SRC_PTS, filter: ["!", ["has", "point_count"]], paint: { "circle-radius": 6, "circle-color": color, "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 } });
      attachClusterLabels(map, SRC_PTS, "tours-cluster");
      map.on("mouseenter", "tours-cluster", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "tours-cluster", () => (map.getCanvas().style.cursor = ""));
      map.on("click", "tours-cluster", async (e) => {
        const f = map.queryRenderedFeatures(e.point, { layers: ["tours-cluster"] })[0];
        const id = f?.properties?.cluster_id as number | undefined;
        if (id == null || f?.geometry.type !== "Point") return;
        const zoom = await (map.getSource(SRC_PTS) as maplibregl.GeoJSONSource).getClusterExpansionZoom(id);
        map.easeTo({ center: f.geometry.coordinates as [number, number], zoom });
      });
      for (const layer of ["tours-line", "tours-start"]) {
        map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
        map.on("click", layer, (e) => {
          const id = e.features?.[0]?.properties?.id as string | undefined;
          const t = toursRef.current.find((x) => x.id === id);
          if (!t) return;
          popupRef.current?.remove();
          popupRef.current = new maplibregl.Popup({ closeButton: true, maxWidth: "260px" }).setLngLat(e.lngLat).setDOMContent(popupContent(t, hrefBaseRef.current)).addTo(map);
        });
      }
      setReady(true);
    });
    return () => {
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  // Daten (gefiltert) in die Karte schreiben und Ausschnitt anpassen
  const fitted = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const gj = toGeoJson(visible);
    (map.getSource(SRC) as maplibregl.GeoJSONSource | undefined)?.setData(gj.lines);
    (map.getSource(SRC_PTS) as maplibregl.GeoJSONSource | undefined)?.setData(gj.points);
    if (fitted.current) return;
    const pts = visible.flatMap((t) => (t.track.length >= 2 ? t.track : t.start ? [t.start] : []));
    if (!pts.length) return;
    fitted.current = true;
    const b = pts.reduce((acc, c) => acc.extend(c), new maplibregl.LngLatBounds(pts[0], pts[0]));
    map.fitBounds(b, { padding: 40, maxZoom: 12, animate: false });
  }, [visible, ready]);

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
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Touren nach Status filtern">
        {TOUR_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={shown[s]}
            onClick={() => setShown((o) => ({ ...o, [s]: !o[s] }))}
            className={cn(
              "inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              shown[s] ? "bg-card" : "bg-transparent text-muted-foreground opacity-70",
            )}
          >
            <span className="size-3 rounded-full" style={{ background: STATUS_COLOR[s] }} aria-hidden />
            {TOUR_STATUS_LABELS[s]} <span className="tabular-nums text-muted-foreground">({counts[s]})</span>
          </button>
        ))}
      </div>
      <div className="relative overflow-hidden rounded-xl border">
        <div ref={container} className="h-[65vh] min-h-80 w-full" data-testid="overview-map" />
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
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {visible.length} von {tours.length} {tours.length === 1 ? "Tour" : "Touren"} auf der Karte
        {tours.length > located.length ? ` · ${tours.length - located.length} ohne Track oder Startpunkt` : ""}.
      </p>
    </div>
  );
}
