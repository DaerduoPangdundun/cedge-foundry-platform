import type {
  ExpressionSpecification,
  FilterSpecification,
  Map as MapLibreMap
} from "maplibre-gl";
import { mapFeatureOpacityExpression } from "./mapPointDisplayRuntime";

export type MapPointPinRuntimeOptions = {
  id: string;
  source: string;
  sourceLayer?: string;
  metadata?: Record<string, unknown>;
  filter?: FilterSpecification;
  size: number | ExpressionSpecification;
  color: string | ExpressionSpecification;
  opacity: number | ExpressionSpecification;
  visible: boolean;
  minZoom: number;
  maxZoom: number;
};

export function reconcileMapPointPinLayer(
  map: MapLibreMap,
  options: MapPointPinRuntimeOptions
): void {
  if (!map.getLayer(options.id)) {
    map.addLayer({
      id: options.id,
      type: "symbol",
      source: options.source,
      ...(options.sourceLayer ? { "source-layer": options.sourceLayer } : {}),
      ...(options.metadata ? { metadata: options.metadata } : {}),
      ...(options.filter ? { filter: options.filter } : {}),
      layout: {
        "text-field": "▼",
        "text-size": options.size,
        "text-offset": [0, 0.55],
        "text-allow-overlap": true,
        "text-ignore-placement": true
      },
      paint: {
        "text-color": options.color,
        "text-halo-color": "#ffffff",
        "text-halo-width": 1,
        "text-opacity": options.opacity
      }
    });
  }
  if (options.filter) map.setFilter(options.id, options.filter);
  map.setLayoutProperty(options.id, "text-size", options.size);
  map.setPaintProperty(options.id, "text-color", options.color);
  map.setPaintProperty(options.id, "text-opacity", options.opacity);
  map.setLayerZoomRange(options.id, options.minZoom, options.maxZoom);
  map.setLayoutProperty(
    options.id,
    "visibility",
    options.visible ? "visible" : "none"
  );
}

export function reconcileObjectMapPointPinLayer(
  map: MapLibreMap,
  options: Omit<MapPointPinRuntimeOptions, "color" | "opacity">
): void {
  reconcileMapPointPinLayer(map, {
    ...options,
    color: ["get", "markerColor"],
    opacity: mapFeatureOpacityExpression()
  });
}
