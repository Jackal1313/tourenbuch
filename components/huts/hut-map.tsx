"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { refToSlug } from "@/lib/hut-utils";
import { cn } from "@/lib/utils";
import { attachClusterLabels } from "@/components/tours/cluster-labels";
import { STYLE, type BaseLayer } from "@/components/tours/map-base";

/** Kartenpunkt einer Huette (kompakt, damit auch tausende Punkte schnell uebertragen werden). */
export interface MapHut {
  ref: string;
  name: string;
  lat: number;
  lon: number;
  ele: number | null;
  visited: boolean;
}

const SRC = "huts";
const VISITED = "#1F4D3A"; // Latschengruen
const OPEN = "#3E7CA6"; // Gletscherblau
const CLUSTER = "#5B6670"; // Fels

function toGeoJson(huts: MapHut[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: huts.map((h) => ({
      type: "Feature",
      properties: { ref: h.ref, visited: h.visited ? 1 : 0 },
      geometry: { type: "Point", coordinates: [h.lon, h.lat] },
    })),
  };
}

/** Popup als DOM (kein innerHTML: Namen koennen von Nutzern stammen). */
function popupContent(h: MapHut): HTMLElement {
  const root = document.createElement("div");
  root.style.cssText = "font:14px/1.4 system-ui,sans-serif;color:#1E2422;min-width:150px";
  const a = document.createElement("a");
  a.href = `/huts/${refToSlug(h.ref)}`;
  a.textContent = h.name;
  a.style.cssText = "font-weight:600;color:#1F4D3A;text-decoration:underline";
  const meta = document.createElement("div");
  meta.style.cssText = "margin-top:2px;font-size:12px;color:#5B6670";
  meta.textContent = [h.ele ? `${h.ele} m` : null, h.visited ? "besucht" : null].filter(Boolean).join(" · ");
  root.append(a, meta);
  return root;
}

interface Props {
  huts: MapHut[];
  /** Einzelne Huette (Detailseite): auf den Punkt zoomen statt auf alle. */
  single?: boolean;
  className?: string;
}

/** Karte des Huettenkatalogs: gruppierte Punkte, besucht = Latschengruen, offen = Gletscherblau. */
export function HutMap({ huts, single = false, className }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const hutsRef = useRef(huts);
  const [base, setBase] = useState<BaseLayer>("topo");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    hutsRef.current = huts;
  }, [huts]);

  useEffect(() => {
    if (!container.current) return;
    const map = new maplibregl.Map({ container: container.current, style: STYLE, attributionControl: { compact: true }, cooperativeGestures: true, center: [11.4, 47.0], zoom: 6 });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    map.on("load", () => {
      map.addSource(SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] }, cluster: !single, clusterRadius: 45, clusterMaxZoom: 11 });
      map.addLayer({
        id: "huts-cluster",
        type: "circle",
        source: SRC,
        filter: ["has", "point_count"],
        paint: {
          "circle-color": CLUSTER,
          "circle-opacity": 0.8,
          "circle-radius": ["step", ["get", "point_count"], 12, 10, 16, 50, 21, 200, 27],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });
      map.addLayer({
        id: "huts-point",
        type: "circle",
        source: SRC,
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["case", ["==", ["get", "visited"], 1], VISITED, OPEN],
          "circle-radius": single ? 9 : 6,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });
      if (!single) attachClusterLabels(map, SRC, "huts-cluster");
      for (const layer of ["huts-cluster", "huts-point"]) {
        map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
      }
      map.on("click", "huts-cluster", async (e) => {
        const f = map.queryRenderedFeatures(e.point, { layers: ["huts-cluster"] })[0];
        const id = f?.properties?.cluster_id as number | undefined;
        if (id == null || f?.geometry.type !== "Point") return;
        const zoom = await (map.getSource(SRC) as maplibregl.GeoJSONSource).getClusterExpansionZoom(id);
        map.easeTo({ center: f.geometry.coordinates as [number, number], zoom });
      });
      map.on("click", "huts-point", (e) => {
        const ref = e.features?.[0]?.properties?.ref as string | undefined;
        const h = hutsRef.current.find((x) => x.ref === ref);
        if (!h) return;
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ closeButton: true, maxWidth: "260px" }).setLngLat([h.lon, h.lat]).setDOMContent(popupContent(h)).addTo(map);
      });
      setReady(true);
    });
    return () => {
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, [single]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource(SRC) as maplibregl.GeoJSONSource | undefined)?.setData(toGeoJson(huts));
    if (!huts.length) return;
    if (single) {
      map.jumpTo({ center: [huts[0]!.lon, huts[0]!.lat], zoom: 13 });
      return;
    }
    const first: [number, number] = [huts[0]!.lon, huts[0]!.lat];
    const b = huts.reduce((acc, h) => acc.extend([h.lon, h.lat]), new maplibregl.LngLatBounds(first, first));
    map.fitBounds(b, { padding: 40, maxZoom: 12, animate: false });
  }, [huts, ready, single]);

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
      <div ref={container} className={cn("w-full", single ? "h-64" : "h-[55vh] min-h-72")} data-testid="hut-map" />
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
      {!single && (
        <div className="absolute bottom-6 left-2 z-10 flex items-center gap-3 rounded-lg border bg-card/95 px-2.5 py-1.5 text-xs shadow">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded-full" style={{ background: VISITED }} aria-hidden /> besucht
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-3 rounded-full" style={{ background: OPEN }} aria-hidden /> offen
          </span>
        </div>
      )}
    </div>
  );
}
