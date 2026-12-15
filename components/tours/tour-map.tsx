"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { cn } from "@/lib/utils";
import type { LngLat } from "@/lib/types";

type BaseLayer = "topo" | "osm";

const STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    topo: {
      type: "raster",
      tiles: ["a", "b", "c"].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
      tileSize: 256,
      maxzoom: 17,
      attribution:
        'Kartendaten: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>-Mitwirkende, SRTM | Darstellung: © <a href="https://opentopomap.org" target="_blank" rel="noreferrer">OpenTopoMap</a> (CC-BY-SA)',
    },
    osm: {
      type: "raster",
      tiles: ["a", "b", "c"].map((s) => `https://${s}.tile.openstreetmap.org/{z}/{x}/{y}.png`),
      tileSize: 256,
      maxzoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>-Mitwirkende',
    },
  },
  layers: [
    { id: "osm", type: "raster", source: "osm", layout: { visibility: "none" } },
    { id: "topo", type: "raster", source: "topo" },
  ],
};

// Turbopack buendelt den Worker nicht von selbst: als Asset ausliefern und per URL setzen.
maplibregl.setWorkerUrl(new URL("../../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());

const TRACK_COLOR = "#E0684B"; // Alpengluehen

function markerEl(color: string, size: number, label: string): HTMLDivElement {
  const el = document.createElement("div");
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", label);
  el.title = label;
  el.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2.5px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5)`;
  return el;
}

interface Props {
  track: LngLat[];
  summit: LngLat | null;
  /** Position, die vom Hoehenprofil gerade angezeigt wird. */
  hover: LngLat | null;
  className?: string;
}

export function TourMap({ track, summit, hover, className }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const hoverMarker = useRef<maplibregl.Marker | null>(null);
  const [base, setBase] = useState<BaseLayer>("topo");

  useEffect(() => {
    if (!container.current || track.length < 2) return;
    const map = new maplibregl.Map({ container: container.current, style: STYLE, attributionControl: { compact: true }, cooperativeGestures: true });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");

    const bounds = track.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(track[0], track[0]));
    map.fitBounds(bounds, { padding: 40, animate: false, maxZoom: 15 });

    map.on("load", () => {
      map.addSource("track", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: track } } });
      map.addLayer({ id: "track-casing", type: "line", source: "track", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 7, "line-opacity": 0.85 } });
      map.addLayer({ id: "track-line", type: "line", source: "track", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": TRACK_COLOR, "line-width": 4 } });
    });

    new maplibregl.Marker({ element: markerEl("#1F4D3A", 16, "Start") }).setLngLat(track[0]!).addTo(map);
    if (summit) new maplibregl.Marker({ element: markerEl("#E0684B", 18, "Höchster Punkt") }).setLngLat(summit).addTo(map);
    hoverMarker.current = new maplibregl.Marker({ element: markerEl("#3E7CA6", 14, "Position im Höhenprofil") });

    return () => {
      hoverMarker.current?.remove();
      hoverMarker.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [track, summit]);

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

  useEffect(() => {
    const map = mapRef.current;
    const marker = hoverMarker.current;
    if (!map || !marker) return;
    if (hover) marker.setLngLat(hover).addTo(map);
    else marker.remove();
  }, [hover]);

  if (track.length < 2) return null;
  return (
    <div className={cn("relative overflow-hidden rounded-xl border", className)}>
      <div ref={container} className="h-72 w-full sm:h-96" data-testid="tour-map" />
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
            className={cn("px-2.5 py-1.5 font-medium", base === id ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
