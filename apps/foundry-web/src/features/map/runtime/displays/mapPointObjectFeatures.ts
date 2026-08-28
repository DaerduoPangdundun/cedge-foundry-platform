import type { FilterSpecification } from "maplibre-gl";
import type { MapResolvedPointDisplay } from "../../model/displays/mapDisplays";
import { mapPointGeometrySourceForObjectType } from "../../model/displays/mapDisplays";
import {
  mapMediaIconImageName,
  mapPointMediaIconReference
} from "../../model/media/mapMediaIcons";
import {
  mapPointColor,
  mapPointIconGlyph,
  mapPointLabel,
  mapPointRadius,
  mapPointRotation
} from "../../model/layers/mapLayerStyle";
import type {
  MapFunctionValuesBySource,
  MapLayerState
} from "../../model/shared/mapTypes";
import {
  mapObjectTracks,
  mapTrackCurrentPositionsAtTime
} from "../../model/tracks/mapTracks";
import {
  mapTimeOpacity,
  resolvedMapOpacityStyle
} from "../../model/time/mapTimeOpacity";
import {
  mapPointDisplayIconProperty,
  mapPointDisplayImageProperty,
  mapPointDisplayLabelProperty,
  mapPointDisplayRadiusProperty,
  mapPointDisplayRotationProperty
} from "./mapPointDisplayRuntime";
import type { MapLinkedEventCounts } from "../../model/events/mapEventLabels";

export function mapPointDisplayFeatureFilter(
  displayId: string
): FilterSpecification {
  return ["==", ["get", "pointDisplayId"], displayId];
}

export function mapPointObjectFeatureCollection(options: {
  layer: MapLayerState;
  displays: MapResolvedPointDisplay[];
  selectedPointKeys: ReadonlySet<string>;
  filteredPointKeys: ReadonlySet<string>;
  filteredObjectKeys: ReadonlySet<string>;
  objectOpacityById: ReadonlyMap<string, number>;
  functionValues?: MapFunctionValuesBySource;
  continuousColorDomain?: readonly [number, number];
  linkedEventCounts?: MapLinkedEventCounts;
  selectedTime: number | null;
}) {
  const {
    layer,
    displays,
    selectedPointKeys,
    filteredPointKeys,
    filteredObjectKeys,
    objectOpacityById,
    functionValues,
    continuousColorDomain,
    linkedEventCounts,
    selectedTime
  } = options;
  const recordsById = new Map(
    layer.records.map((record) => [record.objectId, record])
  );
  const publishedTimeSeriesPropertyIds = new Set(
    (layer.objectType.timeSeriesProperties ?? []).map(({ propertyId }) => propertyId)
  );
  const features = displays.flatMap((display) => {
    const geometrySource = mapPointGeometrySourceForObjectType(display, layer.objectType);
    if (!geometrySource) return [];
    if (geometrySource.type === "geopoint") {
      return layer.points
        .filter((point) => point.bindingId === geometrySource.bindingId)
        .map((point) => {
          const record = recordsById.get(point.objectId);
          const identityKey = `${point.objectTypeId}:${point.objectId}:${point.bindingId}`;
          return pointFeature({
            display,
            id: `${display.id}:${point.id}`,
            coordinate: [point.longitude, point.latitude],
            layer,
            objectTypeId: point.objectTypeId,
            objectId: point.objectId,
            displayName: point.displayName,
            bindingId: point.bindingId,
            record,
            selected: selectedPointKeys.has(identityKey),
            filtered: filteredPointKeys.has(identityKey),
            timeOpacity: objectOpacityById.get(point.objectId) ?? layer.style.opacity,
            functionValues,
            continuousColorDomain,
            linkedEventCounts,
            selectedTime,
            publishedTimeSeriesPropertyIds,
            heading: 0
          });
        });
    }
    return mapTrackCurrentPositionsAtTime(
      mapObjectTracks(layer.records, layer.objectType, geometrySource.bindingId),
      selectedTime,
      geometrySource.interpolationMode,
      geometrySource.maxTimeGapSeconds
    ).map((position) => {
      const record = recordsById.get(position.objectId);
      const identityKey =
        `${position.objectTypeId}:${position.objectId}:${position.bindingId}`;
      return pointFeature({
        display,
        id: `${display.id}:${position.id}:${position.timestamp}`,
        coordinate: position.coordinate,
        layer,
        objectTypeId: position.objectTypeId,
        objectId: position.objectId,
        displayName: position.displayName,
        bindingId: position.bindingId,
        record,
        selected: selectedPointKeys.has(identityKey),
        filtered: filteredObjectKeys.has(
          `${position.objectTypeId}:${position.objectId}`
        ),
        timeOpacity: mapTimeOpacity(
          selectedTime,
          timestampSpan(position.timestamp),
          resolvedMapOpacityStyle(layer.style.opacityStyle),
          layer.style.opacity
        ),
        functionValues,
        continuousColorDomain,
        linkedEventCounts,
        selectedTime,
        publishedTimeSeriesPropertyIds,
        heading: position.heading
      });
    });
  });
  return { type: "FeatureCollection" as const, features };
}

export type MapPointObjectFeature = ReturnType<
  typeof mapPointObjectFeatureCollection
>["features"][number];

export function mapPointFeaturesBySelectionKey(
  data: ReturnType<typeof mapPointObjectFeatureCollection>
): Map<string, MapPointObjectFeature[]> {
  const featuresByKey = new Map<string, MapPointObjectFeature[]>();
  for (const feature of data.features) {
    const key = pointFeatureSelectionKey(feature);
    if (!key) continue;
    const features = featuresByKey.get(key);
    if (features) features.push(feature);
    else featuresByKey.set(key, [feature]);
  }
  return featuresByKey;
}

export function mapPointSelectionFeatureUpdates(
  featuresByKey: Map<string, MapPointObjectFeature[]>,
  previousSelection: ReadonlySet<string>,
  nextSelection: ReadonlySet<string>
): MapPointObjectFeature[] {
  const changedKeys = new Set<string>();
  for (const key of previousSelection) {
    if (!nextSelection.has(key)) changedKeys.add(key);
  }
  for (const key of nextSelection) {
    if (!previousSelection.has(key)) changedKeys.add(key);
  }
  const updates: MapPointObjectFeature[] = [];
  for (const key of changedKeys) {
    const selected = nextSelection.has(key);
    const currentFeatures = featuresByKey.get(key);
    if (!currentFeatures) continue;
    const nextFeatures = currentFeatures.map((feature) => ({
      ...feature,
      properties: { ...feature.properties, selected }
    }));
    featuresByKey.set(key, nextFeatures);
    updates.push(...nextFeatures);
  }
  return updates;
}

function pointFeature(options: {
  display: MapResolvedPointDisplay;
  id: string;
  coordinate: [number, number];
  layer: MapLayerState;
  objectTypeId: string;
  objectId: string;
  displayName: string;
  bindingId: string;
  record: MapLayerState["records"][number] | undefined;
  selected: boolean;
  filtered: boolean;
  timeOpacity: number;
  functionValues?: MapFunctionValuesBySource;
  continuousColorDomain?: readonly [number, number];
  linkedEventCounts?: MapLinkedEventCounts;
  selectedTime: number | null;
  publishedTimeSeriesPropertyIds: ReadonlySet<string>;
  heading: number;
}) {
  const {
    display,
    id,
    coordinate,
    layer,
    objectTypeId,
    objectId,
    displayName,
    bindingId,
    record,
    selected,
    filtered,
    timeOpacity,
    functionValues,
    continuousColorDomain,
    linkedEventCounts,
    selectedTime,
    publishedTimeSeriesPropertyIds,
    heading
  } = options;
  const label = mapPointLabel(
    record,
    layer.style,
    display.id,
    linkedEventCounts,
    selectedTime,
    publishedTimeSeriesPropertyIds,
    functionValues
  );
  const radius = mapPointRadius(
    record,
    display,
    functionValues,
    selectedTime,
    publishedTimeSeriesPropertyIds
  );
  const media = mapPointMediaIconReference(record, display, layer.objectType);
  const icon = media ? "" : mapPointIconGlyph(record, layer.objectType, display);
  const image = media ? mapMediaIconImageName(media) : "";
  const rotation = mapPointRotation(record, display, functionValues, heading);
  return {
    type: "Feature" as const,
    id,
    geometry: { type: "Point" as const, coordinates: coordinate },
    properties: {
      layerId: layer.id,
      pointDisplayId: display.id,
      objectTypeId,
      objectId,
      displayName,
      bindingId,
      latitude: coordinate[1],
      selected,
      filtered,
      timeOpacity,
      markerGlyph: icon,
      markerImage: image,
      markerRotation: rotation,
      markerColor: mapPointColor(
        record,
        layer.style,
        layer.color,
        functionValues,
        selectedTime,
        publishedTimeSeriesPropertyIds,
        continuousColorDomain
      ),
      label,
      [mapPointDisplayLabelProperty(display.id)]: label,
      [mapPointDisplayRadiusProperty(display.id)]: radius,
      [mapPointDisplayIconProperty(display.id)]: icon,
      [mapPointDisplayImageProperty(display.id)]: image,
      [mapPointDisplayRotationProperty(display.id)]: rotation
    }
  };
}

function pointFeatureSelectionKey(feature: MapPointObjectFeature): string | null {
  const { objectTypeId, objectId, bindingId } = feature.properties;
  return typeof objectTypeId === "string"
    && typeof objectId === "string"
    && typeof bindingId === "string"
    ? `${objectTypeId}:${objectId}:${bindingId}`
    : null;
}

function timestampSpan(timestamp: string) {
  const value = Date.parse(timestamp);
  return Number.isFinite(value) ? { start: value, end: value } : null;
}
