import maplibregl from "maplibre-gl";
import { mapObjectLineSegments } from "../../model/data/mapData";
import type { MapResolvedLineSegmentDisplay } from "../../model/displays/mapDisplays";
import type { MapLayerState } from "../../model/shared/mapTypes";
import type { MapFunctionValuesBySource } from "../../model/shared/mapTypes";
import { mapLineWidth } from "../../model/layers/mapLayerStyle";
import { mapFeatureOpacityExpression } from "./mapPointDisplayRuntime";

export type MapLineSegmentRuntimeIds = {
  source: string;
  line: string;
  arrows: string;
};

export function mapLineSegmentRuntimeIds(
  layerId: string,
  displayId: string
): MapLineSegmentRuntimeIds {
  const prefix = `map-display-${runtimePart(layerId)}-${runtimePart(displayId)}`;
  return {
    source: `${prefix}-source`,
    line: `${prefix}-line`,
    arrows: `${prefix}-arrows`
  };
}

export function mapLineSegmentRuntimePrefix(layerId: string): string {
  return `map-display-${runtimePart(layerId)}-`;
}

export function reconcileMapLineSegmentDisplay(
  map: maplibregl.Map,
  layer: MapLayerState,
  display: MapResolvedLineSegmentDisplay,
  opacity: number,
  filteredObjectKeys: Set<string>,
  objectOpacityById: ReadonlyMap<string, number>,
  functionValues?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): MapLineSegmentRuntimeIds {
  const ids = mapLineSegmentRuntimeIds(layer.id, display.id);
  const recordsById = new Map(layer.records.map((record) => [record.objectId, record]));
  const publishedMeasures = new Set(
    layer.objectType.timeSeriesProperties?.map(({ propertyId }) => propertyId) ?? []
  );
  const features = mapObjectLineSegments(
    layer.records,
    layer.objectType,
    display.sourceBindingId,
    display.targetBindingId
  ).map((segment) => ({
    type: "Feature" as const,
    id: segment.id,
    geometry: {
      type: "LineString" as const,
      coordinates: segment.coordinates
    },
    properties: {
      layerId: layer.id,
      objectTypeId: segment.objectTypeId,
      objectId: segment.objectId,
      displayName: segment.displayName,
      bindingId: segment.sourceBindingId,
      lineWidth: mapLineWidth(
        recordsById.get(segment.objectId),
        display.width,
        display.widthStyle,
        functionValues,
        selectedTime,
        publishedMeasures
      ),
      filtered: filteredObjectKeys.has(`${segment.objectTypeId}:${segment.objectId}`),
      timeOpacity: objectOpacityById.get(segment.objectId) ?? opacity
    }
  }));
  const data = { type: "FeatureCollection" as const, features };
  const source = map.getSource(ids.source) as maplibregl.GeoJSONSource | undefined;
  if (source) source.setData(data);
  else map.addSource(ids.source, { type: "geojson", data });

  if (!map.getLayer(ids.line)) {
    map.addLayer({
      id: ids.line,
      type: "line",
      source: ids.source,
      paint: {
        "line-color": layer.color,
        "line-width": ["get", "lineWidth"],
        "line-opacity": mapFeatureOpacityExpression()
      }
    });
  }
  map.setPaintProperty(ids.line, "line-color", layer.color);
  map.setPaintProperty(ids.line, "line-width", ["get", "lineWidth"]);
  map.setPaintProperty(ids.line, "line-opacity", mapFeatureOpacityExpression());
  map.setPaintProperty(ids.line, "line-dasharray", strokeDasharray(display.strokeStyle));
  map.setLayerZoomRange(ids.line, display.zoom.min, display.zoom.max);
  map.setLayoutProperty(
    ids.line,
    "visibility",
    layer.visible && display.visible ? "visible" : "none"
  );

  if (!map.getLayer(ids.arrows)) {
    map.addLayer({
      id: ids.arrows,
      type: "symbol",
      source: ids.source,
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 80,
        "text-field": "›",
        "text-size": ["max", 12, ["*", ["get", "lineWidth"], 6]],
        "text-keep-upright": false,
        "text-allow-overlap": true
      },
      paint: {
        "text-color": layer.color,
        "text-halo-color": "#ffffff",
        "text-halo-width": 1,
        "text-opacity": mapFeatureOpacityExpression()
      }
    });
  }
  map.setLayoutProperty(ids.arrows, "text-size", ["max", 12, ["*", ["get", "lineWidth"], 6]]);
  map.setPaintProperty(ids.arrows, "text-color", layer.color);
  map.setPaintProperty(ids.arrows, "text-opacity", mapFeatureOpacityExpression());
  map.setLayerZoomRange(ids.arrows, display.zoom.min, display.zoom.max);
  map.setLayoutProperty(
    ids.arrows,
    "visibility",
    layer.visible && display.visible && display.arrows ? "visible" : "none"
  );
  return ids;
}

export function removeMapLineSegmentRuntime(
  map: maplibregl.Map,
  ids: MapLineSegmentRuntimeIds
) {
  if (map.getLayer(ids.arrows)) map.removeLayer(ids.arrows);
  if (map.getLayer(ids.line)) map.removeLayer(ids.line);
  if (map.getSource(ids.source)) map.removeSource(ids.source);
}

function strokeDasharray(style: MapResolvedLineSegmentDisplay["strokeStyle"]): number[] {
  if (style === "dashed") return [3, 2];
  if (style === "dotted") return [0.5, 1.5];
  return [1, 0];
}

function runtimePart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "display";
}
