import maplibregl from "maplibre-gl";
import {
  mapPointGeometrySourceForObjectType,
  type MapResolvedHeatmapDisplay
} from "../../model/displays/mapDisplays";
import type { MapLayerState } from "../../model/shared/mapTypes";
import {
  mapObjectTracks,
  mapTrackCurrentPositionsAtTime
} from "../../model/tracks/mapTracks";

export type MapHeatmapRuntimeIds = {
  source: string;
  layer: string;
};

export function mapHeatmapRuntimeIds(
  layerId: string,
  displayId: string
): MapHeatmapRuntimeIds {
  const prefix = `map-heatmap-${runtimePart(layerId)}-${runtimePart(displayId)}`;
  return { source: `${prefix}-source`, layer: `${prefix}-layer` };
}

export function mapHeatmapRuntimePrefix(layerId: string): string {
  return `map-heatmap-${runtimePart(layerId)}-`;
}

export function reconcileMapHeatmapDisplay(
  map: maplibregl.Map,
  layer: MapLayerState,
  display: MapResolvedHeatmapDisplay,
  weightDomain: readonly [number, number] | undefined,
  filteredPointKeys: ReadonlySet<string>,
  filteredObjectKeys: ReadonlySet<string>,
  selectedTime: number | null,
  objectOpacityById: ReadonlyMap<string, number>
): MapHeatmapRuntimeIds {
  const ids = mapHeatmapRuntimeIds(layer.id, display.id);
  const recordsById = new Map(layer.records.map((record) => [record.objectId, record]));
  const geometrySource = mapPointGeometrySourceForObjectType(display, layer.objectType);
  const positions = geometrySource?.type === "track"
    ? mapTrackCurrentPositionsAtTime(
        mapObjectTracks(layer.records, layer.objectType, geometrySource.bindingId),
        selectedTime,
        geometrySource.interpolationMode,
        geometrySource.maxTimeGapSeconds
      ).map((position) => ({
        id: `${position.id}:${position.timestamp}`,
        objectTypeId: position.objectTypeId,
        objectId: position.objectId,
        bindingId: position.bindingId,
        coordinate: position.coordinate,
        filtered: filteredObjectKeys.has(
          `${position.objectTypeId}:${position.objectId}`
        )
      }))
    : layer.points
        .filter((point) => (
          !geometrySource
          || (
            geometrySource.type === "geopoint"
            && point.bindingId === geometrySource.bindingId
          )
        ))
        .map((point) => ({
          id: point.id,
          objectTypeId: point.objectTypeId,
          objectId: point.objectId,
          bindingId: point.bindingId,
          coordinate: [point.longitude, point.latitude] as [number, number],
          filtered: filteredPointKeys.has(
            `${point.objectTypeId}:${point.objectId}:${point.bindingId}`
          )
        }));
  const features = positions.map((position) => {
    const record = recordsById.get(position.objectId);
    const rawWeight = display.weightPropertyId
      ? record?.properties[display.weightPropertyId]
      : undefined;
    return {
      type: "Feature" as const,
      id: position.id,
      geometry: {
        type: "Point" as const,
        coordinates: position.coordinate
      },
      properties: {
        weight: mapHeatmapNormalizedWeight(rawWeight, weightDomain),
        filtered: position.filtered,
        timeOpacity: objectOpacityById.get(position.objectId) ?? layer.style.opacity
      }
    };
  });
  const data = { type: "FeatureCollection" as const, features };
  const source = map.getSource(ids.source) as maplibregl.GeoJSONSource | undefined;
  if (source) source.setData(data);
  else map.addSource(ids.source, { type: "geojson", data });

  if (!map.getLayer(ids.layer)) {
    map.addLayer({
      id: ids.layer,
      type: "heatmap",
      source: ids.source,
      paint: {
        "heatmap-weight": heatmapWeightExpression(),
        "heatmap-intensity": display.intensity,
        "heatmap-radius": display.radius,
        "heatmap-opacity": layer.style.opacity,
        "heatmap-color": heatmapColorExpression()
      }
    });
  }
  map.setPaintProperty(ids.layer, "heatmap-weight", heatmapWeightExpression());
  map.setPaintProperty(ids.layer, "heatmap-intensity", display.intensity);
  map.setPaintProperty(ids.layer, "heatmap-radius", display.radius);
  map.setPaintProperty(ids.layer, "heatmap-opacity", layer.style.opacity);
  map.setPaintProperty(ids.layer, "heatmap-color", heatmapColorExpression());
  map.setLayerZoomRange(ids.layer, display.zoom.min, display.zoom.max);
  map.setLayoutProperty(
    ids.layer,
    "visibility",
    layer.visible && display.visible ? "visible" : "none"
  );
  return ids;
}

export function heatmapWeightExpression(): maplibregl.ExpressionSpecification {
  return [
    "case",
    ["boolean", ["get", "filtered"], false],
    0,
    ["*", ["number", ["get", "weight"], 1], ["number", ["get", "timeOpacity"], 1]]
  ];
}

export function heatmapColorExpression(): maplibregl.ExpressionSpecification {
  return [
    "interpolate",
    ["linear"],
    ["heatmap-density"],
    0, "rgba(33, 113, 181, 0)",
    0.25, "#6baed6",
    0.5, "#74c476",
    0.75, "#fdae6b",
    1, "#de2d26"
  ];
}

export function mapHeatmapNormalizedWeight(
  value: unknown,
  domain: readonly [number, number] | undefined
): number {
  if (value === undefined) return 1;
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  if (!domain || domain[1] <= domain[0]) return 0;
  return Math.max(0, Math.min(1, (value - domain[0]) / (domain[1] - domain[0])));
}

function runtimePart(value: string): string {
  return value.toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "display";
}
