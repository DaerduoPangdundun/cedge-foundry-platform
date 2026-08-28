import maplibregl from "maplibre-gl";
import { useEffect, type RefObject } from "react";
import type { MapDrawing } from "../../map/model/tools/mapTools";
import type { WorkshopLocalMapLayerRuntime } from "../model/localMapRuntime";
import { workshopMapLayerColor, type WorkshopMapLine, type WorkshopMapPoint } from "../model/mapRuntime";

export function useWorkshopMapHeatmapLayers(options: {
  layers: readonly WorkshopLocalMapLayerRuntime[];
  mapRef: RefObject<maplibregl.Map | null>;
  points: readonly WorkshopMapPoint[];
}): void {
  useEffect(() => {
    const map = options.mapRef.current;
    if (!map) return undefined;
    const groups = new Map<string, WorkshopMapPoint[]>();
    for (const point of options.points) {
      const key = `${point.layerId ?? "runtime"}:${point.displayId ?? "heatmap"}`;
      groups.set(key, [...(groups.get(key) ?? []), point]);
    }
    const runtimeIds: Array<{ sourceId: string; layerId: string }> = [];
    const synchronize = () => {
      if (!map.isStyleLoaded()) return;
      for (const [key, group] of groups) {
        const suffix = workshopMapRuntimeSafeId(key);
        const sourceId = `workshop-heatmap-${suffix}`;
        const layerId = `${sourceId}-layer`;
        const configuration = options.layers
          .find((layer) => layer.id === group[0]?.layerId)
          ?.displays.find((display) => display.id === group[0]?.displayId);
        const weights = group.map((point) => point.heatmapWeight ?? 1);
        const maxWeight = Math.max(1, ...weights);
        const data = {
          type: "FeatureCollection" as const,
          features: group.map((point) => ({
            type: "Feature" as const,
            geometry: { type: "Point" as const, coordinates: [point.position[0], point.position[1]] },
            properties: { weight: Math.max(0, Math.min(1, (point.heatmapWeight ?? 1) / maxWeight)) }
          }))
        };
        const source = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
        if (source) source.setData(data);
        else map.addSource(sourceId, { type: "geojson", data });
        if (!map.getLayer(layerId)) {
          map.addLayer({
            id: layerId,
            type: "heatmap",
            source: sourceId,
            minzoom: configuration?.zoom?.min ?? 0,
            maxzoom: configuration?.zoom?.max ?? 24,
            paint: {
              "heatmap-weight": ["get", "weight"],
              "heatmap-intensity": configuration?.heatmap?.intensity ?? 1,
              "heatmap-radius": configuration?.heatmap?.radius ?? 24,
              "heatmap-opacity": group[0]?.opacity ?? 1,
              "heatmap-color": [
                "interpolate", ["linear"], ["heatmap-density"],
                0, "rgba(33,102,172,0)",
                0.2, "#67a9cf",
                0.4, "#d1e5f0",
                0.6, "#fddbc7",
                0.8, "#ef8a62",
                1, group[0]?.color ?? "#b2182b"
              ]
            }
          });
        }
        runtimeIds.push({ sourceId, layerId });
      }
    };
    if (map.isStyleLoaded()) synchronize();
    else map.once("load", synchronize);
    return () => {
      map.off("load", synchronize);
      if (!map.isStyleLoaded()) return;
      for (const { sourceId, layerId } of runtimeIds) {
        if (map.getLayer(layerId)) map.removeLayer(layerId);
        if (map.getSource(sourceId)) map.removeSource(sourceId);
      }
    };
  }, [options.layers, options.mapRef, options.points]);
}

export function useWorkshopMapRuntimeLinks(options: {
  lines: readonly WorkshopMapLine[];
  mapRef: RefObject<maplibregl.Map | null>;
}): void {
  useEffect(() => {
    const map = options.mapRef.current;
    if (!map) return undefined;
    const sourceId = "workshop-runtime-links";
    const layerId = "workshop-runtime-links-line";
    const data = {
      type: "FeatureCollection" as const,
      features: options.lines.map((line) => ({
        type: "Feature" as const,
        properties: { id: line.id, linkTypeId: line.linkTypeId, color: workshopMapLayerColor(line.linkTypeId) },
        geometry: {
          type: "LineString" as const,
          coordinates: line.positions.map((position) => [position[0], position[1]])
        }
      }))
    };
    const synchronize = () => {
      const source = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
      if (source) source.setData(data);
      else {
        map.addSource(sourceId, { type: "geojson", data });
        map.addLayer({
          id: layerId,
          type: "line",
          source: sourceId,
          paint: { "line-color": ["get", "color"], "line-opacity": 0.72, "line-width": 2 }
        });
      }
    };
    if (map.isStyleLoaded()) synchronize();
    else map.once("load", synchronize);
    return () => { map.off("load", synchronize); };
  }, [options.lines, options.mapRef]);
}

export function useWorkshopMapSearchAroundEdges(options: {
  drawings: readonly MapDrawing[];
  mapRef: RefObject<maplibregl.Map | null>;
}): void {
  useEffect(() => {
    const map = options.mapRef.current;
    if (!map) return undefined;
    const sourceId = "workshop-search-around-edges";
    const layerId = `${sourceId}-line`;
    const data = {
      type: "FeatureCollection" as const,
      features: options.drawings.flatMap((drawing) => (
        drawing.shape === "line" && drawing.coordinates.length >= 2
          ? [{
              type: "Feature" as const,
              properties: { id: drawing.id },
              geometry: {
                type: "LineString" as const,
                coordinates: drawing.coordinates.map((coordinate) => [coordinate[0], coordinate[1]])
              }
            }]
          : []
      ))
    };
    const synchronize = () => {
      const source = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
      if (source) source.setData(data);
      else {
        map.addSource(sourceId, { type: "geojson", data });
        map.addLayer({
          id: layerId,
          type: "line",
          source: sourceId,
          paint: {
            "line-color": "#8f398f",
            "line-dasharray": [2, 1.5],
            "line-opacity": 0.86,
            "line-width": 2.5
          }
        });
      }
    };
    if (map.isStyleLoaded()) synchronize();
    else map.once("load", synchronize);
    return () => { map.off("load", synchronize); };
  }, [options.drawings, options.mapRef]);
}

function workshopMapRuntimeSafeId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "display";
}
