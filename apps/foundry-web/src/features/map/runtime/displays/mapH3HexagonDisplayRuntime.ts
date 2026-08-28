import maplibregl from "maplibre-gl";
import { mapObjectH3Hexagons } from "../../model/data/mapH3Hexagons";
import type { MapResolvedH3HexagonDisplay } from "../../model/displays/mapDisplays";
import type { MapFunctionValuesBySource, MapLayerState } from "../../model/shared/mapTypes";
import { mapLineWidth } from "../../model/layers/mapLayerStyle";
import { mapFeatureOpacityExpression } from "./mapPointDisplayRuntime";

export type MapH3HexagonRuntimeIds = { source: string; fill: string; line: string };

export function mapH3HexagonRuntimeIds(layerId: string, displayId: string): MapH3HexagonRuntimeIds {
  const prefix = `map-h3-${runtimePart(layerId)}-${runtimePart(displayId)}`;
  return { source: `${prefix}-source`, fill: `${prefix}-fill`, line: `${prefix}-line` };
}

export function mapH3HexagonRuntimePrefix(layerId: string): string {
  return `map-h3-${runtimePart(layerId)}-`;
}

export function reconcileMapH3HexagonDisplay(
  map: maplibregl.Map,
  layer: MapLayerState,
  display: MapResolvedH3HexagonDisplay,
  opacity: number,
  filteredObjectKeys: ReadonlySet<string>,
  selectedKeys: ReadonlySet<string>,
  objectOpacityById: ReadonlyMap<string, number>,
  functionValues?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): MapH3HexagonRuntimeIds {
  const ids = mapH3HexagonRuntimeIds(layer.id, display.id);
  const recordsById = new Map(layer.records.map((record) => [record.objectId, record]));
  const publishedMeasures = new Set(
    layer.objectType.timeSeriesProperties?.map(({ propertyId }) => propertyId) ?? []
  );
  const features = mapObjectH3Hexagons(layer.records, layer.objectType, display.h3BindingId)
    .map((hexagon) => ({
      type: "Feature" as const,
      id: hexagon.id,
      geometry: hexagon.geometry,
      properties: {
        layerId: layer.id,
        objectTypeId: hexagon.objectTypeId,
        objectId: hexagon.objectId,
        displayName: hexagon.displayName,
        bindingId: hexagon.bindingId,
        h3CellId: hexagon.cellId,
        lineWidth: mapLineWidth(
          recordsById.get(hexagon.objectId), display.width, display.widthStyle,
          functionValues, selectedTime, publishedMeasures
        ),
        selected: selectedKeys.has(`${hexagon.objectTypeId}:${hexagon.objectId}:${hexagon.bindingId}`),
        filtered: filteredObjectKeys.has(`${hexagon.objectTypeId}:${hexagon.objectId}`),
        timeOpacity: objectOpacityById.get(hexagon.objectId) ?? opacity
      }
    }));
  const data = { type: "FeatureCollection" as const, features };
  const source = map.getSource(ids.source) as maplibregl.GeoJSONSource | undefined;
  if (source) source.setData(data);
  else map.addSource(ids.source, { type: "geojson", data });
  if (!map.getLayer(ids.fill)) map.addLayer({
    id: ids.fill,
    type: "fill",
    source: ids.source,
    paint: {
      "fill-color": layer.color,
      "fill-opacity": mapFeatureOpacityExpression(),
      "fill-outline-color": layer.color
    }
  });
  map.setPaintProperty(ids.fill, "fill-color", layer.color);
  map.setPaintProperty(ids.fill, "fill-outline-color", layer.color);
  map.setPaintProperty(ids.fill, "fill-opacity", mapFeatureOpacityExpression());
  map.setLayerZoomRange(ids.fill, display.zoom.min, display.zoom.max);
  map.setLayoutProperty(ids.fill, "visibility", layer.visible && display.visible && display.fill ? "visible" : "none");
  if (!map.getLayer(ids.line)) map.addLayer({
    id: ids.line,
    type: "line",
    source: ids.source,
    paint: {
      "line-color": layer.color,
      "line-width": lineWidthExpression(display.width),
      "line-opacity": mapFeatureOpacityExpression()
    }
  });
  map.setPaintProperty(ids.line, "line-color", layer.color);
  map.setPaintProperty(ids.line, "line-width", lineWidthExpression(display.width));
  map.setPaintProperty(ids.line, "line-opacity", mapFeatureOpacityExpression());
  map.setPaintProperty(ids.line, "line-dasharray", strokeDasharray(display.strokeStyle));
  map.setLayerZoomRange(ids.line, display.zoom.min, display.zoom.max);
  map.setLayoutProperty(ids.line, "visibility", layer.visible && display.visible ? "visible" : "none");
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

function strokeDasharray(style: MapResolvedH3HexagonDisplay["strokeStyle"]): number[] {
  if (style === "dashed") return [3, 2];
  if (style === "dotted") return [0.5, 1.5];
  return [1, 0];
}

function runtimePart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "display";
}
