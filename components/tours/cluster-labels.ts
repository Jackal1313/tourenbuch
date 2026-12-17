import * as maplibregl from "maplibre-gl";

/** 1234 -> "1234", 12345 -> "12k" (passt in den Kreis). */
function formatCount(n: number): string {
  return n >= 10000 ? `${Math.round(n / 1000)}k` : String(n);
}

/**
 * Beschriftet die Cluster-Kreise einer GeoJSON-Quelle mit der Anzahl. Der Kartenstil hat keine
 * Schriften (kein `glyphs`), deshalb als HTML-Marker ohne Mausereignisse; Klicks gehen an die Kreis-Ebene.
 */
export function attachClusterLabels(map: maplibregl.Map, source: string, clusterLayer: string): void {
  const markers = new Map<number, maplibregl.Marker>();

  const update = () => {
    if (!map.getLayer(clusterLayer)) return;
    const seen = new Set<number>();
    for (const f of map.queryRenderedFeatures({ layers: [clusterLayer] })) {
      const id = f.properties?.cluster_id as number | undefined;
      const count = f.properties?.point_count as number | undefined;
      if (id == null || count == null || f.geometry.type !== "Point" || seen.has(id)) continue;
      seen.add(id);
      let m = markers.get(id);
      if (!m) {
        const el = document.createElement("div");
        el.textContent = formatCount(count);
        el.style.cssText = "pointer-events:none;color:#fff;font:600 12px/1 system-ui,sans-serif;text-shadow:0 0 2px rgba(0,0,0,.6)";
        m = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(f.geometry.coordinates as [number, number]).addTo(map);
        markers.set(id, m);
      }
    }
    for (const [id, m] of markers) {
      if (!seen.has(id)) {
        m.remove();
        markers.delete(id);
      }
    }
  };

  map.on("render", () => {
    if (map.isSourceLoaded(source)) update();
  });
}
