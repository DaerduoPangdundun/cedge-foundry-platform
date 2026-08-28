import maplibregl from "maplibre-gl";
import {
  mapObjectTracks,
  mapTrackSegments,
  mapTracksAtTime,
  mapTracksInRange
} from "../../model/tracks/mapTracks";
import type { MapResolvedTrackDisplay } from "../../model/displays/mapDisplays";
import type { MapLayerState, MapOpacityStyle } from "../../model/shared/mapTypes";
import type { MapTimeExtent } from "../../model/time/mapTime";
import { mapTimeOpacity } from "../../model/time/mapTimeOpacity";
import { mapTrackPointColor } from "../../model/tracks/mapTrackStyle";
import { mapFeatureOpacityExpression } from "./mapPointDisplayRuntime";

export type MapTrackRuntimeIds = {
  source: string;
  line: string;
  breadcrumbs: string;
};

export function mapTrackRuntimeIds(layerId: string, displayId: string): MapTrackRuntimeIds {
  const prefix = `map-track-${runtimePart(layerId)}-${runtimePart(displayId)}`;
  return {
    source: `${prefix}-source`,
    line: `${prefix}-line`,
    breadcrumbs: `${prefix}-breadcrumbs`
  };
}

export function mapTrackRuntimePrefix(layerId: string): string {
  return `map-track-${runtimePart(layerId)}-`;
}

export function reconcileMapTrackDisplay(
  map: maplibregl.Map,
  layer: MapLayerState,
  display: MapResolvedTrackDisplay,
  opacity: number,
  opacityStyle: MapOpacityStyle,
  filteredObjectKeys: Set<string>,
  selectedTime: number | null,
  timeRange: MapTimeExtent | null
): MapTrackRuntimeIds {
  const ids = mapTrackRuntimeIds(layer.id, display.id);
  const sourceTracks = mapObjectTracks(
    layer.records,
    layer.objectType,
    display.trackBindingId
  );
  const tracks = display.type === "track-breadcrumb"
    ? mapTracksInRange(sourceTracks, timeRange)
    : mapTracksAtTime(
        sourceTracks,
        selectedTime,
        display.interpolationMode,
        display.maxTimeGapSeconds
      );
  const features = display.type === "track-line"
    ? mapTrackSegments(tracks, display.maxTimeGapSeconds).flatMap((segment) => (
        segment.points.slice(1).map((point, pointIndex) => ({
          type: "Feature" as const,
          id: `${segment.id}:${segment.segmentIndex}:${pointIndex}`,
          geometry: {
            type: "LineString" as const,
            coordinates: [
              segment.points[pointIndex]!.coordinate,
              point.coordinate
            ]
          },
          properties: {
            ...featureProperties(
              layer.id,
              segment,
              filteredObjectKeys,
              mapTimeOpacity(
                selectedTime,
                { start: point.timestampMs, end: point.timestampMs },
                opacityStyle,
                opacity
              )
            ),
            color: mapTrackPointColor(point, display.color, layer.color)
          }
        }))
      ))
    : tracks.flatMap((track) => track.points.map((point) => ({
        type: "Feature" as const,
        id: `${track.id}:${point.timestamp}`,
        geometry: { type: "Point" as const, coordinates: point.coordinate },
        properties: {
          ...featureProperties(
            layer.id,
            track,
            filteredObjectKeys,
            mapTimeOpacity(
              selectedTime,
              { start: point.timestampMs, end: point.timestampMs },
              opacityStyle,
              opacity
            )
          ),
          timestamp: point.timestamp,
          color: mapTrackPointColor(point, display.color, layer.color)
        }
      })));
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
        "line-color": trackColorExpression(layer.color),
        "line-width": display.width,
        "line-opacity": mapFeatureOpacityExpression(),
        "line-dasharray": trackStrokeDasharray(display.strokeStyle)
      }
    });
  }
  if (!map.getLayer(ids.breadcrumbs)) {
    map.addLayer({
      id: ids.breadcrumbs,
      type: "circle",
      source: ids.source,
      paint: {
        "circle-color": trackColorExpression(layer.color),
        "circle-radius": display.radius,
        "circle-opacity": mapFeatureOpacityExpression(),
        "circle-stroke-color": "#ffffff",
        "circle-stroke-opacity": mapFeatureOpacityExpression(),
        "circle-stroke-width": 1
      }
    });
  }
  const filteredOpacity = mapFeatureOpacityExpression();
  map.setPaintProperty(ids.line, "line-color", trackColorExpression(layer.color));
  map.setPaintProperty(ids.line, "line-width", display.width);
  map.setPaintProperty(ids.line, "line-opacity", filteredOpacity);
  map.setPaintProperty(ids.line, "line-dasharray", trackStrokeDasharray(display.strokeStyle));
  map.setPaintProperty(ids.breadcrumbs, "circle-color", trackColorExpression(layer.color));
  map.setPaintProperty(ids.breadcrumbs, "circle-radius", display.radius);
  map.setPaintProperty(ids.breadcrumbs, "circle-opacity", filteredOpacity);
  map.setPaintProperty(ids.breadcrumbs, "circle-stroke-opacity", filteredOpacity);
  map.setLayerZoomRange(ids.line, display.zoom.min, display.zoom.max);
  map.setLayerZoomRange(ids.breadcrumbs, display.zoom.min, display.zoom.max);
  map.setLayoutProperty(
    ids.line,
    "visibility",
    layer.visible && display.visible && display.type === "track-line" ? "visible" : "none"
  );
  map.setLayoutProperty(
    ids.breadcrumbs,
    "visibility",
    layer.visible && display.visible && display.type === "track-breadcrumb"
      ? "visible"
      : "none"
  );
  return ids;
}

export function trackColorExpression(fallbackColor: string) {
  return ["coalesce", ["get", "color"], fallbackColor] as maplibregl.ExpressionSpecification;
}

export function trackStrokeDasharray(
  style: MapResolvedTrackDisplay["strokeStyle"]
): number[] {
  if (style === "dashed") return [3, 2];
  if (style === "dotted") return [0.5, 1.5];
  return [1, 0];
}

function featureProperties(
  layerId: string,
  track: {
    objectTypeId: string;
    objectId: string;
    displayName: string;
    bindingId: string;
  },
  filteredObjectKeys: Set<string>,
  timeOpacity: number
) {
  return {
    layerId,
    objectTypeId: track.objectTypeId,
    objectId: track.objectId,
    displayName: track.displayName,
    bindingId: track.bindingId,
    filtered: filteredObjectKeys.has(`${track.objectTypeId}:${track.objectId}`),
    timeOpacity
  };
}

function runtimePart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "display";
}
