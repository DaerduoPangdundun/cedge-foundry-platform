import maplibregl from "maplibre-gl";
import { mapObjectGeoshapes } from "../../model/data/mapGeoshapes";
import type { MapResolvedGeoshapeDisplay } from "../../model/displays/mapDisplays";
import type { MapFunctionValuesBySource, MapLayerState } from "../../model/shared/mapTypes";
import { mapLineWidth } from "../../model/layers/mapLayerStyle";
import { mapFeatureOpacityExpression } from "./mapPointDisplayRuntime";

export type MapGeoshapeRuntimeIds = {
  source: string;
  fill: string;
  line: string;
};

export function mapGeoshapeRuntimeIds(
  layerId: string,
  displayId: string
): MapGeoshapeRuntimeIds {
  const prefix = `map-geoshape-${runtimePart(layerId)}-${runtimePart(displayId)}`;
  return {
    source: `${prefix}-source`,
    fill: `${prefix}-fill`,
    line: `${prefix}-line`
  };
}

export function mapGeoshapeRuntimePrefix(layerId: string): string {
  return `map-geoshape-${runtimePart(layerId)}-`;
}

export function reconcileMapGeoshapeDisplay(
  map: maplibregl.Map,
  layer: MapLayerState,
  display: MapResolvedGeoshapeDisplay,
  opacity: number,
  filteredObjectKeys: ReadonlySet<string>,
  selectedKeys: ReadonlySet<string>,
  objectOpacityById: ReadonlyMap<string, number>,
  functionValues?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): MapGeoshapeRuntimeIds {
  const ids = mapGeoshapeRuntimeIds(layer.id, display.id);
  const recordsById = new Map(layer.records.map((record) => [record.objectId, record]));
  const publishedMeasures = new Set(
    layer.objectType.timeSeriesProperties?.map(({ propertyId }) => propertyId) ?? []
  );
  const features = mapObjectGeoshapes(
    layer.records,
    layer.objectType,
    display.shapeBindingId
  ).map((shape) => ({
    type: "Feature" as const,
    id: shape.id,
    geometry: shape.geometry,
    properties: {
      layerId: layer.id,
      objectTypeId: shape.objectTypeId,
      objectId: shape.objectId,
      displayName: shape.displayName,
      bindingId: shape.bindingId,
      lineWidth: mapLineWidth(
        recordsById.get(shape.objectId), display.width, display.widthStyle,
        functionValues, selectedTime, publishedMeasures
      ),
      selected: selectedKeys.has(
        `${shape.objectTypeId}:${shape.objectId}:${shape.bindingId}`
      ),
      filtered: filteredObjectKeys.has(`${shape.objectTypeId}:${shape.objectId}`),
      timeOpacity: objectOpacityById.get(shape.objectId) ?? opacity
    }
  }));
  const data = { type: "FeatureCollection" as const, features };
  const source = map.getSource(ids.source) as maplibregl.GeoJSONSource | undefined;
  if (source) source.setData(data);
  else map.addSource(ids.source, { type: "geojson", data });

  if (!map.getLayer(ids.fill)) {
    map.addLayer({
      id: ids.fill,
      type: "fill",
      source: ids.source,
      filter: ["in", ["geometry-type"], ["literal", ["Polygon", "MultiPolygon"]]],
      paint: {
        "fill-color": layer.color,
        "fill-opacity": mapFeatureOpacityExpression(),
        "fill-outline-color": layer.color
      }
    });
  }
  map.setPaintProperty(ids.fill, "fill-color", layer.color);
  map.setPaintProperty(ids.fill, "fill-outline-color", layer.color);
  map.setPaintProperty(ids.fill, "fill-opacity", mapFeatureOpacityExpression());
  map.setLayerZoomRange(ids.fill, display.zoom.min, display.zoom.max);
  map.setLayoutProperty(
    ids.fill,
    "visibility",
    layer.visible && display.visible && display.fill ? "visible" : "none"
  );

  if (!map.getLayer(ids.line)) {
    map.addLayer({
      id: ids.line,
      type: "line",
      source: ids.source,
      paint: {
        "line-color": layer.color,
        "line-width": lineWidthExpression(display.width),
        "line-opacity": mapFeatureOpacityExpression()
      }
    });
  }
  map.setPaintProperty(ids.line, "line-color", layer.color);
  map.setPaintProperty(ids.line, "line-width", lineWidthExpression(display.width));
  map.setPaintProperty(ids.line, "line-opacity", mapFeatureOpacityExpression());
  map.setPaintProperty(ids.line, "line-dasharray", strokeDasharray(display.strokeStyle));
  map.setLayerZoomRange(ids.line, display.zoom.min, display.zoom.max);
  map.setLayoutProperty(
    ids.line,
    "visibility",
    layer.visible && display.visible ? "visible" : "none"
  );
  return ids;
}

function lineWidthExpression(width: number): maplibregl.ExpressionSpecification {
  return [
    "case",
    ["boolean", ["get", "selected"], false],
    ["+", ["number", ["get", "lineWidth"], width], 2],
    ["number", ["get", "lineWidth"], width]
  ];
}

function strokeDasharray(
  style: MapResolvedGeoshapeDisplay["strokeStyle"]
): number[] {
  if (style === "dashed") return [3, 2];
  if (style === "dotted") return [0.5, 1.5];
  return [1, 0];
}

function runtimePart(value: string): string {
  return value.toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "display";
}
