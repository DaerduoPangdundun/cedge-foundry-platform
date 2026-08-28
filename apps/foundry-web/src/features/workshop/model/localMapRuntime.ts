import type {
  WorkshopMapGeometryDisplay,
  WorkshopMapLayerColorStyle,
  WorkshopMapLayerOpacityStyle,
  WorkshopMapObjectLayer,
  WorkshopMapPointLabelStyle,
  WorkshopMapPointIconName,
  WorkshopMapStyleValueSource
} from "#shared/workshop";
import type { MapFunctionValuesBySource } from "../../map/model/shared/mapTypes";
import type { MapLinkedEventCounts } from "../../map/model/events/mapEventLabels";
import { mapLinkedEventCountRowKey } from "../../map/model/events/mapEventLabels";
import { mapFunctionValueSourceKey } from "../../map/model/functions/mapFunctionStyle";
import { mapTimeSeriesValueAt } from "../../map/model/time/mapTimeSeries";
import type { MapTimeExtent } from "../../map/model/time/mapTime";
import {
  mapTimeOpacity,
  mapTimeOpacityForSpans,
  resolvedMapOpacityStyle
} from "../../map/model/time/mapTimeOpacity";
import type {
  ObjectSetVariable,
  PlacedWidget,
  WorkshopOutputObjectSets,
  WorkshopRuntimeObjectSetMetadata,
  WorkshopRuntimeObject
} from "../workshopTypes";
import type {
  WorkshopExternalRuntimeObjectSet,
  WorkshopExternalRuntimeScene,
  WorkshopRuntimeSpatialBinding
} from "./externalRuntimeObjectSet";
import type { ObjectType } from "../../../shared/types";
import { spatialPosition, type SpatialPosition } from "#shared/spatial";
import { workshopRuntimeObjectsForVariable } from "./externalRuntimeObjectSet";
import {
  workshopMapLayerColor,
  workshopMapGeoJsonGeometry,
  workshopMapPoint,
  workshopMapPoints,
  type WorkshopMapGeoJsonPosition,
  type WorkshopMapGeoshape,
  type WorkshopMapPoint,
  type WorkshopMapRenderedLabel
} from "./mapRuntime";
import { workshopScalarBindingValue } from "./mapTemplateRuntime";
import { mapObjectLineSegments } from "../../map/model/data/mapData";
import { mapObjectH3Hexagons } from "../../map/model/data/mapH3Hexagons";
import { workshopPlatformRecordFromRuntimeObject } from "./workshopObjectRuntime";

const FALSE_BINDING_VALUES = new Set(["0", "false", "hidden", "no", "off"]);
const TRUE_BINDING_VALUES = new Set(["1", "true", "visible", "yes", "on"]);

export interface WorkshopLocalMapLayerRuntime {
  id: string;
  name: string;
  objectTypeId: string;
  inputObjectSetVariableId: string;
  selectedObjectsVariableId?: string;
  visibleObjectsVariableId?: string;
  visible: boolean;
  locked: boolean;
  legendVisible: boolean;
  opacity?: number;
  opacityStyle?: WorkshopMapLayerOpacityStyle;
  colorStyle?: WorkshopMapLayerColorStyle;
  tooltip?: WorkshopMapPointLabelStyle;
  tooltipPropertyIds?: string[];
  color: string;
  records: WorkshopRuntimeObject[];
  selectedObjectIds: ReadonlySet<string>;
  displays: WorkshopMapGeometryDisplay[];
  tileMembership: "complete_explicit" | "unavailable";
}
export function workshopLocalMapLayerRuntimes({
  externalRuntimeObjectSet,
  externalRuntimeScene,
  objectVariables,
  outputObjectSets,
  runtimeObjectSetMetadata,
  placedWidgets,
  widget
}: {
  externalRuntimeObjectSet?: WorkshopExternalRuntimeObjectSet;
  externalRuntimeScene?: WorkshopExternalRuntimeScene;
  objectVariables: readonly ObjectSetVariable[];
  outputObjectSets: WorkshopOutputObjectSets;
  runtimeObjectSetMetadata?: WorkshopRuntimeObjectSetMetadata;
  placedWidgets: readonly PlacedWidget[];
  widget: PlacedWidget;
}): WorkshopLocalMapLayerRuntime[] {
  return (widget.mapObjectLayers ?? []).flatMap((configuration) => {
    const variable = objectVariables.find(
      (candidate) => candidate.id === configuration.inputObjectSetVariableId
    );
    if (!variable) return [];
    const sceneObjectSet = externalRuntimeScene?.objectSets.find((candidate) => (
      candidate.objectTypeId === variable.objectTypeId
      && (!candidate.savedObjectSetId
        || candidate.savedObjectSetId === variable.savedObjectSetId)
    ));
    const records = sceneObjectSet?.records
      ?? workshopRuntimeObjectsForVariable(
        variable,
        outputObjectSets,
        externalRuntimeObjectSet
      );
    const metadata = runtimeObjectSetMetadata?.[variable.id];
    const tileMembership = variable.savedObjectSetId
      && metadata?.state === "ready"
      && metadata.totalMode === "exact"
      && metadata.returned === metadata.total
      && records.length === metadata.returned
      ? "complete_explicit"
      : "unavailable";
    const selectedObjectIds = new Set(
      (configuration.selectedObjectsVariableId
        ? outputObjectSets[configuration.selectedObjectsVariableId] ?? []
        : [])
        .filter((record) => record.objectTypeId === variable.objectTypeId)
        .map((record) => record.id)
    );
    return [{
      id: configuration.id,
      name: configuration.name?.trim() || variable.name,
      objectTypeId: variable.objectTypeId,
      inputObjectSetVariableId: configuration.inputObjectSetVariableId,
      ...(configuration.selectedObjectsVariableId
        ? { selectedObjectsVariableId: configuration.selectedObjectsVariableId }
        : {}),
      ...(configuration.visibleObjectsVariableId
        ? { visibleObjectsVariableId: configuration.visibleObjectsVariableId }
        : {}),
      visible: workshopLocalMapLayerVisible(configuration, outputObjectSets, placedWidgets),
      locked: configuration.locked === true,
      legendVisible: configuration.legendVisible !== false,
      opacity: configuration.opacity ?? 1,
      opacityStyle: configuration.opacityStyle ?? { mode: "fixed" },
      colorStyle: configuration.colorStyle ?? { mode: "fixed" },
      ...(configuration.tooltip ? { tooltip: configuration.tooltip } : {}),
      tooltipPropertyIds: configuration.tooltipPropertyIds ?? [],
      color: configuration.displays?.[0]?.color ?? workshopMapLayerColor(configuration.id),
      records,
      selectedObjectIds,
      displays: configuration.displays?.length
        ? configuration.displays
        : [{ id: `${configuration.id}-point`, kind: "point" }],
      tileMembership
    }];
  });
}

export function workshopLocalMapPoints(
  layers: readonly WorkshopLocalMapLayerRuntime[],
  widget: PlacedWidget,
  spatialBindings?: Readonly<Record<string, WorkshopRuntimeSpatialBinding>>,
  canonicalObjectTypes: readonly ObjectType[] = [],
  currentZoom?: number,
  functionStyleValuesByLayerId?: Readonly<Record<string, MapFunctionValuesBySource>>,
  selectedTime: number | null = null,
  linkedObjectCountsByLayerId?: Readonly<Record<string, MapLinkedEventCounts>>
): WorkshopMapPoint[] {
  return layers.flatMap<WorkshopMapPoint>((layer) => {
    if (!layer.visible) return [];
    return layer.displays.flatMap<WorkshopMapPoint>((display) => (
      layer.records.flatMap<WorkshopMapPoint>((record) => {
      if (display.visible === false) return [];
      if (!workshopMapDisplayVisibleAtZoom(display, currentZoom)) return [];
      if (display.loadingMethod === "tile") return [];
      if (display.kind === "track-breadcrumb") {
        const objectType = canonicalObjectTypes.find((candidate) => candidate.id === record.objectTypeId);
        return workshopLocalMapTrackSamples(record, objectType, display).map((sample) => ({
          objectId: record.id,
          objectTypeId: record.objectTypeId,
          title: record.title,
          position: sample.position,
          layerId: layer.id,
          displayId: display.id,
          color: workshopMapDisplayColor(
            record,
            display,
            layer,
            functionStyleValuesByLayerId?.[layer.id],
            selectedTime
          ),
          size: display.size ?? 10,
          opacity: workshopMapLayerOpacity(
            layer,
            selectedTime,
            { start: sample.timestampMs, end: sample.timestampMs }
          ),
          ...(workshopMapTooltipContent(
            record,
            layer,
            objectType,
            functionStyleValuesByLayerId?.[layer.id],
            selectedTime,
            linkedObjectCountsByLayerId?.[layer.id]
          )
            ? { tooltip: workshopMapTooltipContent(
                record,
                layer,
                objectType,
                functionStyleValuesByLayerId?.[layer.id],
                selectedTime,
                linkedObjectCountsByLayerId?.[layer.id]
              ) }
            : {}),
          locked: layer.locked,
          selected: layer.selectedObjectIds.has(record.id),
          trackBreadcrumb: true,
          ...(display.geometrySource?.type === "track"
            ? { trackBindingId: display.geometrySource.bindingId }
            : {}),
          timestamp: sample.timestamp
        }));
      }
      if (display.kind !== "point" && display.kind !== "heatmap") return [];
      const objectType = canonicalObjectTypes.find(
        (candidate) => candidate.id === record.objectTypeId
      );
      const trackSample = display.geometrySource?.type === "track"
        ? workshopMapTrackSamplesAtTime(
            workshopLocalMapTrackSamples(record, objectType, display),
            selectedTime,
            display.interpolationMode ?? "linear",
            display.maxTimeGapSeconds ?? 3_600
          ).at(-1)
        : undefined;
      const canonicalPointBinding = display.geometrySource?.type === "geopoint"
        ? objectType?.spatial?.pointBindings.find(
            (binding) => binding.bindingId === display.geometrySource?.bindingId
          )
        : undefined;
      if (display.geometrySource?.type === "track" && !trackSample) return [];
      if (display.geometrySource?.type === "geopoint" && (!canonicalPointBinding || (
        (canonicalPointBinding.spatialReference?.srid !== undefined
          && canonicalPointBinding.spatialReference.srid !== 4326)
        || (canonicalPointBinding.spatialReference?.axisOrder !== undefined
          && canonicalPointBinding.spatialReference.axisOrder !== "longitude_latitude")
      ))) return [];
      const legacyBinding = display.geometrySource ? undefined : spatialBindings?.[record.objectTypeId];
      const point = trackSample ? {
        objectId: record.id,
        objectTypeId: record.objectTypeId,
        title: record.title,
        position: trackSample.position,
        ...(record.spatialCluster ? { clusterCount: record.spatialCluster.count } : {})
      } : workshopMapPoint(record, widget, {
        [record.objectTypeId]: {
          ...(canonicalPointBinding?.longitudePropertyId
            ? { longitudePropertyId: canonicalPointBinding.longitudePropertyId }
            : display.longitudePropertyId
            ? { longitudePropertyId: display.longitudePropertyId }
            : legacyBinding?.longitudePropertyId
              ? { longitudePropertyId: legacyBinding.longitudePropertyId }
              : {}),
          ...(canonicalPointBinding?.latitudePropertyId
            ? { latitudePropertyId: canonicalPointBinding.latitudePropertyId }
            : display.latitudePropertyId
            ? { latitudePropertyId: display.latitudePropertyId }
            : legacyBinding?.latitudePropertyId
              ? { latitudePropertyId: legacyBinding.latitudePropertyId }
              : {}),
          ...(display.labelPropertyId
            ? { labelPropertyId: display.labelPropertyId }
            : legacyBinding?.labelPropertyId
              ? { labelPropertyId: legacyBinding.labelPropertyId }
              : {})
        }
      });
      const renderedLabel = display.kind === "point"
        ? workshopMapPointLabelContent(
            record,
            display,
            objectType,
            functionStyleValuesByLayerId?.[layer.id],
            selectedTime,
            currentZoom,
            linkedObjectCountsByLayerId?.[layer.id]
          )
        : null;
      return point ? [{
        ...point,
        layerId: layer.id,
        displayId: display.id,
        displayKind: display.kind,
        color: workshopMapDisplayColor(
          record,
          display,
          layer,
          functionStyleValuesByLayerId?.[layer.id],
          selectedTime
        ),
        size: workshopMapDisplaySize(
          record,
          display,
          layer.records,
          functionStyleValuesByLayerId?.[layer.id],
          selectedTime
        ),
        opacity: workshopMapLayerOpacity(
          layer,
          selectedTime,
          trackSample
            ? { start: trackSample.timestampMs, end: trackSample.timestampMs }
            : workshopMapRecordTimeSpan(record, objectType)
        ),
        ...(renderedLabel ? { label: renderedLabel } : {}),
        ...(display.kind === "point"
          ? {
              markerShape: display.markerShape ?? "pin",
              markerIcon: workshopMapDisplayIcon(record, display),
              rotationDegrees: workshopMapDisplayRotation(
                record,
                display,
                functionStyleValuesByLayerId?.[layer.id]
              ),
              ...(display.cluster?.enabled ? {
                clusterStyle: display.cluster,
                clusterMetric: workshopMapClusterMetric(record, display)
              } : {})
            }
          : {
              heatmapWeight: workshopMapHeatmapWeight(record, display)
            }),
        ...(workshopMapTooltipContent(
          record,
          layer,
          objectType,
          functionStyleValuesByLayerId?.[layer.id],
          selectedTime,
          linkedObjectCountsByLayerId?.[layer.id]
        )
          ? { tooltip: workshopMapTooltipContent(
              record,
              layer,
              objectType,
              functionStyleValuesByLayerId?.[layer.id],
              selectedTime,
              linkedObjectCountsByLayerId?.[layer.id]
            ) }
          : {}),
        locked: layer.locked
      }] : [];
      })
    ));
  });
}

export function workshopLocalMapGeoshapes(
  layers: readonly WorkshopLocalMapLayerRuntime[],
  canonicalObjectTypes: readonly ObjectType[] = [],
  currentZoom?: number,
  functionStyleValuesByLayerId?: Readonly<Record<string, MapFunctionValuesBySource>>,
  selectedTime: number | null = null,
  linkedObjectCountsByLayerId?: Readonly<Record<string, MapLinkedEventCounts>>
): WorkshopMapGeoshape[] {
  return layers.flatMap<WorkshopMapGeoshape>((layer) => {
    if (!layer.visible) return [];
    return layer.displays.flatMap<WorkshopMapGeoshape>((display) => {
      if (display.visible === false) return [];
      if (!workshopMapDisplayVisibleAtZoom(display, currentZoom)) return [];
      if (display.loadingMethod === "tile") return [];
      if (display.kind === "line-segment") {
        const objectType = canonicalObjectTypes.find(
          (candidate) => candidate.id === layer.objectTypeId
        );
        if (!objectType || !display.sourceBindingId || !display.targetBindingId) return [];
        const recordsById = new Map(layer.records.map((record) => [record.id, record]));
        return mapObjectLineSegments(
          layer.records.map(workshopPlatformRecordFromRuntimeObject),
          objectType,
          display.sourceBindingId,
          display.targetBindingId
        ).flatMap<WorkshopMapGeoshape>((segment) => {
          const record = recordsById.get(segment.objectId);
          if (!record) return [];
          return [{
            objectId: record.id,
            objectTypeId: record.objectTypeId,
            title: record.title,
            geometry: { type: "LineString", coordinates: segment.coordinates },
            layerId: layer.id,
            displayId: display.id,
            color: workshopMapDisplayColor(
              record,
              display,
              layer,
              functionStyleValuesByLayerId?.[layer.id],
              selectedTime
            ),
            size: display.width ?? 2,
            strokeStyle: display.strokeStyle ?? "solid",
            arrows: display.arrows === true,
            opacity: workshopMapLayerOpacity(
              layer,
              selectedTime,
              workshopMapRecordTimeSpan(record, objectType)
            ),
            ...(workshopMapTooltipContent(
              record,
              layer,
              objectType,
              functionStyleValuesByLayerId?.[layer.id],
              selectedTime,
              linkedObjectCountsByLayerId?.[layer.id]
            )
              ? { tooltip: workshopMapTooltipContent(
                  record,
                  layer,
                  objectType,
                  functionStyleValuesByLayerId?.[layer.id],
                  selectedTime,
                  linkedObjectCountsByLayerId?.[layer.id]
                ) }
              : {}),
            locked: layer.locked,
            selected: layer.selectedObjectIds.has(record.id)
          }];
        });
      }
      if (display.kind === "h3-hexagon") {
        const objectType = canonicalObjectTypes.find(
          (candidate) => candidate.id === layer.objectTypeId
        );
        if (!objectType || !display.h3BindingId) return [];
        const recordsById = new Map(layer.records.map((record) => [record.id, record]));
        return mapObjectH3Hexagons(
          layer.records.map(workshopPlatformRecordFromRuntimeObject),
          objectType,
          display.h3BindingId
        ).flatMap<WorkshopMapGeoshape>((hexagon) => {
          const record = recordsById.get(hexagon.objectId);
          if (!record) return [];
          return [{
            objectId: record.id,
            objectTypeId: record.objectTypeId,
            title: record.title,
            geometry: hexagon.geometry,
            layerId: layer.id,
            displayId: display.id,
            color: workshopMapDisplayColor(
              record,
              display,
              layer,
              functionStyleValuesByLayerId?.[layer.id],
              selectedTime
            ),
            size: display.width ?? 2,
            strokeStyle: display.strokeStyle ?? "solid",
            fill: display.fill !== false,
            opacity: workshopMapLayerOpacity(
              layer,
              selectedTime,
              workshopMapRecordTimeSpan(record, objectType)
            ),
            ...(workshopMapTooltipContent(
              record,
              layer,
              objectType,
              functionStyleValuesByLayerId?.[layer.id],
              selectedTime,
              linkedObjectCountsByLayerId?.[layer.id]
            )
              ? { tooltip: workshopMapTooltipContent(
                  record,
                  layer,
                  objectType,
                  functionStyleValuesByLayerId?.[layer.id],
                  selectedTime,
                  linkedObjectCountsByLayerId?.[layer.id]
                ) }
              : {}),
            locked: layer.locked,
            selected: layer.selectedObjectIds.has(record.id)
          }];
        });
      }
      if (display.kind === "track-line") {
        const objectType = canonicalObjectTypes.find((candidate) => candidate.id === layer.objectTypeId);
        return layer.records.flatMap<WorkshopMapGeoshape>((record) => {
          const samples = workshopMapTrackSamplesAtTime(
            workshopLocalMapTrackSamples(record, objectType, display),
            selectedTime,
            display.interpolationMode ?? "linear",
            display.maxTimeGapSeconds ?? 3_600
          );
          const segments = workshopMapTrackSampleSegments(
            samples,
            display.maxTimeGapSeconds ?? 3_600
          );
          return segments.map((segment, trackSegmentIndex) => ({
            objectId: record.id,
            objectTypeId: record.objectTypeId,
            title: record.title,
            geometry: {
              type: "LineString" as const,
              coordinates: segment.map((sample): WorkshopMapGeoJsonPosition => (
                sample.position[2] === undefined
                  ? [sample.position[0], sample.position[1]]
                  : [sample.position[0], sample.position[1], sample.position[2]]
              ))
            },
            layerId: layer.id,
            displayId: display.id,
            color: workshopMapDisplayColor(
              record,
              display,
              layer,
              functionStyleValuesByLayerId?.[layer.id],
              selectedTime
            ),
            size: display.size ?? 3,
            opacity: mapTimeOpacityForSpans(
              selectedTime,
              segment.map((sample) => ({ start: sample.timestampMs, end: sample.timestampMs })),
              resolvedMapOpacityStyle(layer.opacityStyle),
              layer.opacity ?? 1
            ),
            ...(workshopMapTooltipContent(
              record,
              layer,
              objectType,
              functionStyleValuesByLayerId?.[layer.id],
              selectedTime,
              linkedObjectCountsByLayerId?.[layer.id]
            )
              ? { tooltip: workshopMapTooltipContent(
                  record,
                  layer,
                  objectType,
                  functionStyleValuesByLayerId?.[layer.id],
                  selectedTime,
                  linkedObjectCountsByLayerId?.[layer.id]
                ) }
              : {}),
            locked: layer.locked,
            selected: layer.selectedObjectIds.has(record.id),
            ...(display.geometrySource?.type === "track"
              ? { trackBindingId: display.geometrySource.bindingId }
              : {}),
            trackTimestamps: segment.map((sample) => sample.timestamp),
            trackSegmentIndex
          }));
        });
      }
      if (display.kind !== "geoshape") return [];
      const objectType = canonicalObjectTypes.find(
        (candidate) => candidate.id === layer.objectTypeId
      );
      const canonicalShapeBinding = display.geometrySource?.type === "geoshape"
        ? objectType?.spatial?.shapeBindings?.find(
            (binding) => binding.bindingId === display.geometrySource?.bindingId
          )
        : undefined;
      if (display.geometrySource && (
        !canonicalShapeBinding
        || (canonicalShapeBinding.spatialReference?.srid !== undefined
          && canonicalShapeBinding.spatialReference.srid !== 4326)
        || (canonicalShapeBinding.spatialReference?.axisOrder !== undefined
          && canonicalShapeBinding.spatialReference.axisOrder !== "longitude_latitude")
      )) return [];
      const propertyId = display.geometrySource
        ? canonicalShapeBinding?.propertyId
        : display.geoshapePropertyId;
      if (!propertyId) return [];
      return layer.records.flatMap<WorkshopMapGeoshape>((record) => {
        const geometry = workshopMapGeoJsonGeometry(record.properties[propertyId]);
        if (!geometry) return [];
        const label = display.labelPropertyId
          ? record.properties[display.labelPropertyId]?.trim()
          : undefined;
        return [{
          objectId: record.id,
          objectTypeId: record.objectTypeId,
          title: label || record.title,
          geometry,
          layerId: layer.id,
          displayId: display.id,
          color: workshopMapDisplayColor(
            record,
            display,
            layer,
            functionStyleValuesByLayerId?.[layer.id],
            selectedTime
          ),
          ...(display.size !== undefined ? { size: display.size } : {}),
          opacity: workshopMapLayerOpacity(
            layer,
            selectedTime,
            workshopMapRecordTimeSpan(record, objectType)
          ),
          ...(workshopMapTooltipContent(
            record,
            layer,
            objectType,
            functionStyleValuesByLayerId?.[layer.id],
            selectedTime,
            linkedObjectCountsByLayerId?.[layer.id]
          )
            ? { tooltip: workshopMapTooltipContent(
                record,
                layer,
                objectType,
                functionStyleValuesByLayerId?.[layer.id],
                selectedTime,
                linkedObjectCountsByLayerId?.[layer.id]
              ) }
            : {}),
          locked: layer.locked,
          selected: layer.selectedObjectIds.has(record.id)
        }];
      });
    });
  });
}

export function workshopMapViewportFollowPoints(
  records: readonly WorkshopRuntimeObject[],
  widget: PlacedWidget,
  spatialBindings: Readonly<Record<string, WorkshopRuntimeSpatialBinding>> | undefined,
  canonicalObjectTypes: readonly ObjectType[],
  selectedTime: number | null
): WorkshopMapPoint[] {
  const layers: WorkshopLocalMapLayerRuntime[] = [...new Set(
    records.map((record) => record.objectTypeId)
  )].map((objectTypeId) => ({
    id: `viewport-follow:${objectTypeId}`,
    name: objectTypeId,
    objectTypeId,
    inputObjectSetVariableId: "viewport-follow",
    visible: true,
    locked: true,
    legendVisible: false,
    opacity: 1,
    colorStyle: { mode: "fixed" },
    tooltipPropertyIds: [],
    color: workshopMapLayerColor(objectTypeId),
    records: records.filter((record) => record.objectTypeId === objectTypeId),
    selectedObjectIds: new Set(),
    displays: [{ id: "track-breadcrumb", kind: "track-breadcrumb", loadingMethod: "object" }],
    tileMembership: "unavailable"
  }));
  const trackPoints = workshopMapPointsAtOrBeforeTime(
    workshopLocalMapPoints(layers, widget, spatialBindings, canonicalObjectTypes),
    selectedTime
  );
  const latestTrackPointByObject = new Map<string, WorkshopMapPoint>();
  for (const point of trackPoints) {
    const key = `${point.objectTypeId}:${point.objectId}`;
    const previous = latestTrackPointByObject.get(key);
    if (!previous || Date.parse(point.timestamp ?? "") > Date.parse(previous.timestamp ?? "")) {
      latestTrackPointByObject.set(key, point);
    }
  }
  const staticPoints = workshopMapPoints([...records], widget, spatialBindings);
  return records.flatMap<WorkshopMapPoint>((record) => {
    const key = `${record.objectTypeId}:${record.id}`;
    const trackPoint = latestTrackPointByObject.get(key);
    if (trackPoint) return [trackPoint];
    const staticPoint = staticPoints.find((point) => (
      point.objectTypeId === record.objectTypeId && point.objectId === record.id
    ));
    return staticPoint ? [staticPoint] : [];
  });
}

const WORKSHOP_MAP_CATEGORY_PALETTE = [
  "#2d72d2", "#00a396", "#d9822b", "#8f398f",
  "#c23030", "#5c7080", "#6f4bb2", "#29a634"
];

export function workshopMapDisplayColor(
  record: WorkshopRuntimeObject,
  display: WorkshopMapGeometryDisplay,
  layer: Pick<WorkshopLocalMapLayerRuntime, "color" | "colorStyle" | "records">,
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): string {
  const fallback = display.color ?? layer.color;
  const style = layer.colorStyle;
  if (!style || style.mode === "fixed") return fallback;
  const source = workshopMapStyleValueSource(style);
  const raw = workshopMapStyleValue(record, source, functionValuesBySource, selectedTime);
  if (!raw) return fallback;
  if (style.mode === "categorical") {
    if (style.mapping === "none") return /^#[0-9a-f]{6}$/i.test(raw) ? raw : fallback;
    if (style.mapping === "manual") return style.manualColors?.[raw] ?? fallback;
    const palette = style.palette?.length ? style.palette : WORKSHOP_MAP_CATEGORY_PALETTE;
    return palette[workshopMapStableHash(raw) % palette.length] ?? fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  const automaticDomain = workshopMapNumericDomain(
    layer.records,
    source,
    functionValuesBySource,
    selectedTime
  );
  const min = style.domainMode === "manual" ? style.min : automaticDomain?.[0];
  const max = style.domainMode === "manual" ? style.max : automaticDomain?.[1];
  if (min === undefined || max === undefined || min >= max) return fallback;
  return workshopMapInterpolateColor(
    style.startColor,
    style.endColor,
    Math.max(0, Math.min(1, (value - min) / (max - min)))
  );
}

export function workshopMapNumericDomain(
  records: readonly WorkshopRuntimeObject[],
  source: WorkshopMapStyleValueSource | string,
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): readonly [number, number] | undefined {
  const values = records.flatMap((record) => {
    const raw = workshopMapStyleValue(
      record,
      typeof source === "string" ? { type: "property", propertyId: source } : source,
      functionValuesBySource,
      selectedTime
    );
    if (!raw) return [];
    const value = Number(raw);
    return Number.isFinite(value) ? [value] : [];
  });
  if (!values.length) return undefined;
  const min = Math.min(...values);
  const max = Math.max(...values);
  return min === max ? [min, min + 1] : [min, max];
}

export function workshopMapDisplaySize(
  record: WorkshopRuntimeObject,
  display: WorkshopMapGeometryDisplay,
  records: readonly WorkshopRuntimeObject[],
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): number {
  const fallback = display.size ?? 18;
  const style = display.sizeStyle;
  if (!style || style.mode === "fixed") return fallback;
  const source = workshopMapStyleValueSource(style);
  const raw = workshopMapStyleValue(record, source, functionValuesBySource, selectedTime);
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return fallback;
  if (style.mapping === "none") return Math.max(6, Math.min(96, value * 2));
  const automaticDomain = workshopMapNumericDomain(
    records,
    source,
    functionValuesBySource,
    selectedTime
  );
  const inputMin = style.domainMode === "manual" ? style.inputMin : automaticDomain?.[0];
  const inputMax = style.domainMode === "manual" ? style.inputMax : automaticDomain?.[1];
  if (inputMin === undefined || inputMax === undefined || inputMin >= inputMax) return fallback;
  const outputMin = style.outputMin ?? 6;
  const outputMax = style.outputMax ?? 36;
  const ratio = Math.max(0, Math.min(1, (value - inputMin) / (inputMax - inputMin)));
  return outputMin + ((outputMax - outputMin) * ratio);
}

export function workshopMapStyleValueSource(
  style: { propertyId?: string; valueSource?: WorkshopMapStyleValueSource }
): WorkshopMapStyleValueSource {
  return style.valueSource ?? { type: "property", propertyId: style.propertyId ?? "" };
}

export function workshopMapDisplayIcon(
  record: WorkshopRuntimeObject,
  display: WorkshopMapGeometryDisplay
): WorkshopMapPointIconName {
  const source = display.iconSource;
  if (!source || source.type === "object-default") return "map-marker";
  if (source.type === "fixed") return source.icon;
  return workshopMapPointIconName(record.properties[source.propertyId]) ?? "map-marker";
}

export function workshopMapDisplayRotation(
  record: WorkshopRuntimeObject,
  display: WorkshopMapGeometryDisplay,
  functionValuesBySource?: MapFunctionValuesBySource
): number {
  const rotation = display.rotation;
  if (!rotation || rotation.mode === "automatic") return 0;
  if (rotation.mode === "fixed") return normalizedDegrees(rotation.degrees);
  const raw = workshopMapStyleValue(record, rotation.valueSource, functionValuesBySource);
  const value = Number(raw);
  if (!Number.isFinite(value)) return 0;
  if (rotation.mapping === "none") return normalizedDegrees(value);
  const ratio = Math.max(0, Math.min(1, (
    value - rotation.inputMin
  ) / (rotation.inputMax - rotation.inputMin)));
  return normalizedDegrees(rotation.outputMin + ((rotation.outputMax - rotation.outputMin) * ratio));
}

export function workshopMapClusterPoints(
  points: readonly WorkshopMapPoint[],
  zoom: number
): WorkshopMapPoint[] {
  const passthrough: WorkshopMapPoint[] = [];
  const grouped = new Map<string, WorkshopMapPoint[]>();
  for (const point of points) {
    const style = point.clusterStyle;
    if (!style?.enabled || zoom > (style.maxZoom ?? 14)) {
      passthrough.push(point);
      continue;
    }
    const key = `${point.layerId ?? ""}\u0000${point.displayId ?? ""}`;
    const candidates = grouped.get(key) ?? [];
    candidates.push(point);
    grouped.set(key, candidates);
  }
  const clustered = [...grouped.values()].flatMap((candidates) => (
    workshopMapClusterGroup(candidates, zoom)
  ));
  return [...passthrough, ...clustered];
}

export function workshopMapStyleValue(
  record: WorkshopRuntimeObject,
  source: WorkshopMapStyleValueSource,
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null
): string {
  if (source.type === "property") return record.properties[source.propertyId]?.trim() ?? "";
  if (source.type === "time-series") {
    const sample = mapTimeSeriesValueAt(
      record.timeSeries?.properties[source.propertyId] ?? [],
      selectedTime ?? Number.MAX_SAFE_INTEGER
    );
    return sample ? String(sample.value) : "";
  }
  let identity: unknown = {
    objectTypeId: record.objectTypeId,
    objectId: record.id,
    displayName: record.title,
    properties: record.properties,
    ...(record.timeSeries ? { timeSeries: record.timeSeries } : {}),
    ...(record.links ? { links: record.links } : {}),
    ...(record.createdAt ? { updatedAt: record.createdAt } : {})
  };
  for (const segment of source.identityPath.split(".")) {
    if (
      !segment
      || !identity
      || typeof identity !== "object"
      || Array.isArray(identity)
      || !Object.hasOwn(identity, segment)
    ) return "";
    identity = (identity as Record<string, unknown>)[segment];
  }
  const value = functionValuesBySource?.[mapFunctionValueSourceKey(source)]?.[String(identity)];
  return typeof value === "number" ? String(value) : value?.trim() ?? "";
}

export function workshopMapPointLabelContent(
  record: WorkshopRuntimeObject,
  display: WorkshopMapGeometryDisplay,
  objectType?: ObjectType,
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null,
  currentZoom?: number,
  linkedObjectCounts?: MapLinkedEventCounts
): WorkshopMapRenderedLabel | null {
  const label = display.label;
  if (!label || label.visibility === "hidden") return null;
  const zoom = label.zoom ?? { min: 0, max: 24 };
  if (currentZoom !== undefined && (currentZoom < zoom.min || currentZoom >= zoom.max)) return null;
  const publishedTimeSeries = new Set(
    (objectType?.timeSeriesProperties ?? []).map((property) => property.propertyId)
  );
  const values = label.rows.flatMap((row) => {
    const value = row.type === "display-name"
      ? record.title.trim() || record.id
      : row.type === "property"
        ? record.properties[row.propertyId]?.trim() ?? ""
        : row.type === "series" || row.type === "time-series-property"
          ? publishedTimeSeries.has(row.propertyId)
            ? workshopMapStyleValue(
                record,
                { type: "time-series", propertyId: row.propertyId },
                functionValuesBySource,
                selectedTime
              )
            : ""
          : row.type === "function"
            ? workshopMapStyleValue(
                record,
                row.valueSource,
                functionValuesBySource,
                selectedTime
              )
            : String(linkedObjectCounts?.[mapLinkedEventCountRowKey(row)]?.[record.id] ?? "");
    const displayed = value || (label.showMissingData ? "—" : "");
    if (!displayed) return [];
    const title = row.showTitle
      ? row.displayName?.trim() || workshopMapLabelRowIdentity(row)
      : "";
    return [title ? `${title}: ${displayed}` : displayed];
  });
  if (!values.length) return null;
  const header = label.enableHeader ? values[0] ?? "" : "";
  const body = (label.enableHeader ? values.slice(1) : values).join("\n");
  return {
    visibility: label.visibility,
    presentation: label.presentation,
    text: values.join("\n"),
    header,
    body
  };
}

function workshopMapLabelRowIdentity(
  row: NonNullable<WorkshopMapGeometryDisplay["label"]>["rows"][number]
): string {
  if (row.type === "display-name") return "displayName";
  if (row.type === "property" || row.type === "series" || row.type === "time-series-property") return row.propertyId;
  if (row.type === "function") return row.valueSource.functionId;
  return row.linkedObjectTypeId;
}

function workshopMapClusterMetric(
  record: WorkshopRuntimeObject,
  display: WorkshopMapGeometryDisplay
): number | undefined {
  const aggregation = display.cluster?.aggregation ?? "count";
  if (aggregation === "count") return 1;
  const value = Number(record.properties[display.cluster?.propertyId ?? ""]);
  return Number.isFinite(value) ? value : undefined;
}

function workshopMapHeatmapWeight(
  record: WorkshopRuntimeObject,
  display: WorkshopMapGeometryDisplay
): number {
  const propertyId = display.heatmap?.weightPropertyId;
  if (!propertyId) return 1;
  const value = Number(record.properties[propertyId]);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function workshopMapPointIconName(value: string | undefined): WorkshopMapPointIconName | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized === "arrow-up"
    || normalized === "circle"
    || normalized === "diamond"
    || normalized === "map-marker"
    || normalized === "ship"
    || normalized === "star"
    ? normalized
    : undefined;
}

function normalizedDegrees(value: number): number {
  return ((value % 360) + 360) % 360;
}

function workshopMapClusterGroup(
  points: readonly WorkshopMapPoint[],
  zoom: number
): WorkshopMapPoint[] {
  if (points.length < 2) return [...points];
  const radius = points[0]?.clusterStyle?.radius ?? 50;
  const scale = 512 * (2 ** Math.max(0, zoom));
  const projected = points.map((point) => workshopMapProjectedPixel(point.position, scale));
  const parent = points.map((_, index) => index);
  const find = (index: number): number => {
    let current = index;
    while (parent[current] !== current) current = parent[current]!;
    while (parent[index] !== index) {
      const next = parent[index]!;
      parent[index] = current;
      index = next;
    }
    return current;
  };
  const union = (left: number, right: number) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parent[rightRoot] = leftRoot;
  };
  const cells = new Map<string, number[]>();
  const cellCount = Math.max(1, Math.ceil(scale / radius));
  for (let index = 0; index < projected.length; index += 1) {
    const pixel = projected[index]!;
    const cellX = Math.floor(pixel.x / radius);
    const cellY = Math.floor(pixel.y / radius);
    for (let xOffset = -1; xOffset <= 1; xOffset += 1) {
      for (let yOffset = -1; yOffset <= 1; yOffset += 1) {
        const neighborX = ((cellX + xOffset) % cellCount + cellCount) % cellCount;
        for (const candidateIndex of cells.get(`${neighborX}:${cellY + yOffset}`) ?? []) {
          const candidate = projected[candidateIndex]!;
          const rawXDistance = Math.abs(pixel.x - candidate.x);
          const xDistance = Math.min(rawXDistance, scale - rawXDistance);
          const yDistance = pixel.y - candidate.y;
          if ((xDistance ** 2) + (yDistance ** 2) <= radius ** 2) {
            union(index, candidateIndex);
          }
        }
      }
    }
    const key = `${((cellX % cellCount) + cellCount) % cellCount}:${cellY}`;
    cells.set(key, [...(cells.get(key) ?? []), index]);
  }
  const membersByRoot = new Map<number, WorkshopMapPoint[]>();
  for (let index = 0; index < points.length; index += 1) {
    const root = find(index);
    membersByRoot.set(root, [...(membersByRoot.get(root) ?? []), points[index]!]);
  }
  const aggregates = [...membersByRoot.values()].map((members) => (
    members.length === 1 ? members[0]! : workshopMapClusterPoint(members)
  ));
  const clusterMetrics = aggregates.flatMap((point) => (
    (point.clusterCount ?? 0) > 1 && Number.isFinite(point.clusterMetric)
      ? [point.clusterMetric!]
      : []
  ));
  const metricMin = clusterMetrics.length ? Math.min(...clusterMetrics) : 0;
  const metricMax = clusterMetrics.length ? Math.max(...clusterMetrics) : 1;
  return aggregates.map((point) => {
    if ((point.clusterCount ?? 0) < 2) return point;
    const style = point.clusterStyle;
    const ratio = metricMax > metricMin
      ? ((point.clusterMetric ?? metricMin) - metricMin) / (metricMax - metricMin)
      : 1;
    return {
      ...point,
      ...(style?.radiusByValue ? {
        size: Math.max(point.size ?? 18, 22 + (18 * Math.max(0, Math.min(1, ratio))))
      } : {}),
      ...(style?.colorByValue ? {
        color: workshopMapInterpolateColor("#dbe7f5", point.color ?? "#137cbd", ratio)
      } : {})
    };
  });
}

function workshopMapClusterPoint(members: readonly WorkshopMapPoint[]): WorkshopMapPoint {
  const first = members[0]!;
  const style = first.clusterStyle!;
  const totalCount = members.reduce((sum, member) => sum + (member.clusterCount ?? 1), 0);
  const values = members.flatMap((member) => Number.isFinite(member.clusterMetric)
    ? [member.clusterMetric!]
    : []);
  const metric = (style.aggregation ?? "count") === "count"
    ? totalCount
    : (style.aggregation ?? "count") === "sum"
      ? values.reduce((sum, value) => sum + value, 0)
      : values.length
        ? values.reduce((sum, value) => sum + value, 0) / values.length
        : 0;
  const longitudeVector = members.reduce((vector, member) => {
    const radians = member.position[0] * Math.PI / 180;
    return {
      x: vector.x + Math.cos(radians),
      y: vector.y + Math.sin(radians)
    };
  }, { x: 0, y: 0 });
  const longitude = Math.atan2(longitudeVector.y, longitudeVector.x) * 180 / Math.PI;
  const latitude = members.reduce((sum, member) => sum + member.position[1], 0) / members.length;
  return {
    ...first,
    objectId: `cluster:${members.map((member) => member.objectId).sort().join(",")}`,
    title: `${totalCount} objects`,
    position: [longitude, latitude] as SpatialPosition,
    clusterCount: totalCount,
    clusterMetric: metric,
    clusterMembers: [...members],
    selected: members.some((member) => member.selected),
    opacity: members.reduce((sum, member) => sum + (member.opacity ?? 1), 0) / members.length,
    tooltip: (style.aggregation ?? "count") === "count"
      ? `${totalCount} objects`
      : `${style.aggregation}: ${Number(metric.toFixed(3))}`
  };
}

function workshopMapProjectedPixel(position: SpatialPosition, scale: number): { x: number; y: number } {
  const longitude = position[0] ?? 0;
  const latitude = Math.max(-85.051129, Math.min(85.051129, position[1] ?? 0));
  const sine = Math.sin(latitude * Math.PI / 180);
  return {
    x: ((longitude + 180) / 360) * scale,
    y: (0.5 - (Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI))) * scale
  };
}

export function workshopMapStyleTimeSeriesExtent(
  layers: readonly WorkshopLocalMapLayerRuntime[]
): MapTimeExtent | null {
  const timestamps = layers.flatMap((layer) => {
    const sources = [
      layer.colorStyle && layer.colorStyle.mode !== "fixed"
        ? workshopMapStyleValueSource(layer.colorStyle)
        : undefined,
      ...layer.displays.map((display) => display.sizeStyle?.mode === "property"
        ? workshopMapStyleValueSource(display.sizeStyle)
        : undefined)
    ].filter((source): source is Extract<WorkshopMapStyleValueSource, {
      type: "time-series";
    }> => source?.type === "time-series");
    const propertyIds = [...new Set(sources.map((source) => source.propertyId))];
    return layer.records.flatMap((record) => propertyIds.flatMap((propertyId) => (
      record.timeSeries?.properties[propertyId] ?? []
    ).map((sample) => Date.parse(sample.timestamp)).filter(Number.isFinite)));
  });
  return timestamps.length
    ? { start: Math.min(...timestamps), end: Math.max(...timestamps) }
    : null;
}

function workshopMapStableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function workshopMapInterpolateColor(start: string, end: string, ratio: number): string {
  const channels = (color: string) => [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16));
  const from = channels(start);
  const to = channels(end);
  return `#${from.map((channel, index) => Math.round(
    channel + (((to[index] ?? channel) - channel) * ratio)
  ).toString(16).padStart(2, "0")).join("")}`;
}

function workshopMapRecordTooltip(
  record: WorkshopRuntimeObject,
  propertyIds: readonly string[]
): string | undefined {
  const rows = propertyIds.flatMap((propertyId) => {
    const value = record.properties[propertyId]?.trim();
    return value ? [`${propertyId}: ${value}`] : [];
  });
  return rows.length ? rows.join("\n") : undefined;
}

/** Render the layer-level rich tooltip, falling back to legacy property rows. */
export function workshopMapTooltipContent(
  record: WorkshopRuntimeObject,
  layer: Pick<WorkshopLocalMapLayerRuntime, "tooltip" | "tooltipPropertyIds">,
  objectType?: ObjectType,
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null,
  linkedObjectCounts?: MapLinkedEventCounts
): string | undefined {
  if (layer.tooltip?.rows?.length) {
    const rendered = workshopMapPointLabelContent(
      record,
      { id: "layer-tooltip", kind: "point", label: layer.tooltip },
      objectType,
      functionValuesBySource,
      selectedTime,
      undefined,
      linkedObjectCounts
    );
    if (rendered) return rendered.text;
  }
  return workshopMapRecordTooltip(record, layer.tooltipPropertyIds ?? []);
}

function workshopMapPointsAtOrBeforeTime(
  points: readonly WorkshopMapPoint[],
  selectedTime: number | null
): WorkshopMapPoint[] {
  if (selectedTime === null || !Number.isFinite(selectedTime)) return [...points];
  return points.filter((point) => {
    const timestamp = Date.parse(point.timestamp ?? "");
    return Number.isFinite(timestamp) && timestamp <= selectedTime;
  });
}

function workshopLocalMapTrackSamples(
  record: WorkshopRuntimeObject,
  objectType: ObjectType | undefined,
  display: WorkshopMapGeometryDisplay
): Array<{ timestamp: string; timestampMs: number; position: SpatialPosition }> {
  if (display.geometrySource && display.geometrySource.type !== "track") return [];
  const bindings = objectType?.spatial?.trackBindings ?? [];
  const bindingId = display.geometrySource?.type === "track"
    ? display.geometrySource.bindingId
    : undefined;
  const candidates = bindingId
    ? bindings.filter((binding) => binding.bindingId === bindingId)
    : bindings;
  if (candidates.length !== 1) return [];
  const binding = candidates[0]!;
  if (
    (binding.spatialReference?.srid !== undefined && binding.spatialReference.srid !== 4326)
    || (binding.spatialReference?.axisOrder !== undefined
      && binding.spatialReference.axisOrder !== "longitude_latitude")
  ) return [];
  const longitudeByTimestamp = new Map(
    (record.timeSeries?.properties[binding.longitudeTimeSeriesPropertyId] ?? [])
      .map((sample) => [sample.timestamp, sample.value])
  );
  return (record.timeSeries?.properties[binding.latitudeTimeSeriesPropertyId] ?? [])
    .flatMap((sample) => {
      const timestampMs = Date.parse(sample.timestamp);
      const position = spatialPosition(longitudeByTimestamp.get(sample.timestamp), sample.value);
      return position && Number.isFinite(timestampMs)
        ? [{ timestamp: sample.timestamp, timestampMs, position }]
        : [];
    })
    .sort((left, right) => left.timestampMs - right.timestampMs);
}

type WorkshopMapTrackSample = ReturnType<typeof workshopLocalMapTrackSamples>[number];

export function workshopMapTrackSamplesAtTime(
  samples: readonly WorkshopMapTrackSample[],
  selectedTime: number | null,
  interpolationMode: "linear" | "last-known",
  maxTimeGapSeconds: number
): WorkshopMapTrackSample[] {
  if (selectedTime === null || !Number.isFinite(selectedTime)) return [...samples];
  const history = samples.filter((sample) => sample.timestampMs <= selectedTime);
  const previous = history.at(-1);
  const next = samples.find((sample) => sample.timestampMs > selectedTime);
  const maxGapMs = Math.max(1, maxTimeGapSeconds) * 1_000;
  if (
    interpolationMode !== "linear"
    || !previous
    || !next
    || selectedTime <= previous.timestampMs
    || next.timestampMs - previous.timestampMs > maxGapMs
  ) return history;
  const ratio = (selectedTime - previous.timestampMs)
    / (next.timestampMs - previous.timestampMs);
  const altitude = previous.position[2] !== undefined && next.position[2] !== undefined
    ? previous.position[2] + ((next.position[2] - previous.position[2]) * ratio)
    : undefined;
  history.push({
    timestamp: new Date(selectedTime).toISOString(),
    timestampMs: selectedTime,
    position: altitude === undefined
      ? [
          previous.position[0] + ((next.position[0] - previous.position[0]) * ratio),
          previous.position[1] + ((next.position[1] - previous.position[1]) * ratio)
        ]
      : [
          previous.position[0] + ((next.position[0] - previous.position[0]) * ratio),
          previous.position[1] + ((next.position[1] - previous.position[1]) * ratio),
          altitude
        ]
  });
  return history;
}

export function workshopMapTrackSampleSegments(
  samples: readonly WorkshopMapTrackSample[],
  maxTimeGapSeconds: number
): WorkshopMapTrackSample[][] {
  const maxGapMs = Math.max(1, maxTimeGapSeconds) * 1_000;
  const segments: WorkshopMapTrackSample[][] = [];
  for (const sample of samples) {
    const current = segments.at(-1);
    const previous = current?.at(-1);
    if (!current || !previous || sample.timestampMs - previous.timestampMs > maxGapMs) {
      segments.push([sample]);
    } else {
      current.push(sample);
    }
  }
  return segments.filter((segment) => segment.length >= 2);
}

export function workshopMapLayerOpacity(
  layer: Pick<WorkshopLocalMapLayerRuntime, "opacity" | "opacityStyle">,
  selectedTime: number | null,
  span: MapTimeExtent | null
): number {
  return mapTimeOpacity(
    selectedTime,
    span,
    resolvedMapOpacityStyle(layer.opacityStyle),
    layer.opacity ?? 1
  );
}

export function workshopMapRecordTimeSpan(
  record: WorkshopRuntimeObject,
  objectType: ObjectType | undefined
): MapTimeExtent | null {
  const event = objectType?.event;
  if (!event) return null;
  const start = Date.parse(String(record.properties[event.startTimePropertyId] ?? ""));
  const end = event.endTimePropertyId
    ? Date.parse(String(record.properties[event.endTimePropertyId] ?? ""))
    : start;
  return Number.isFinite(start) && Number.isFinite(end) && end >= start
    ? { start, end }
    : null;
}

export function workshopMapDisplayVisibleAtZoom(
  display: Pick<WorkshopMapGeometryDisplay, "zoom">,
  currentZoom?: number
): boolean {
  if (currentZoom === undefined || !Number.isFinite(currentZoom) || !display.zoom) return true;
  return currentZoom >= display.zoom.min && currentZoom <= display.zoom.max;
}

export function workshopLocalMapLayerVisible(
  layer: WorkshopMapObjectLayer,
  outputObjectSets: WorkshopOutputObjectSets,
  placedWidgets: readonly PlacedWidget[]
): boolean {
  if (!layer.visibilityBinding) return layer.visible !== false;
  const value = workshopScalarBindingValue(
    layer.visibilityBinding,
    outputObjectSets,
    placedWidgets
  ).trim().toLowerCase();
  if (TRUE_BINDING_VALUES.has(value)) return true;
  if (FALSE_BINDING_VALUES.has(value)) return false;
  return false;
}

export function workshopLocalMapLayerRecord(
  layer: WorkshopLocalMapLayerRuntime,
  objectTypeId: string,
  objectId: string
): WorkshopRuntimeObject | undefined {
  return layer.records.find((record) => (
    record.objectTypeId === objectTypeId && record.id === objectId
  ));
}

export function workshopLocalMapVisibleRecords(
  layer: WorkshopLocalMapLayerRuntime,
  points: readonly WorkshopMapPoint[],
  geoshapes: readonly WorkshopMapGeoshape[] = []
): WorkshopRuntimeObject[] {
  const visibleKeys = new Set(
    points
      .filter((point) => point.layerId === layer.id)
      .map((point) => `${point.objectTypeId}\n${point.objectId}`)
  );
  for (const geoshape of geoshapes) {
    if (geoshape.layerId !== layer.id) continue;
    visibleKeys.add(`${geoshape.objectTypeId}\n${geoshape.objectId}`);
  }
  return layer.records.filter((record) => (
    visibleKeys.has(`${record.objectTypeId}\n${record.id}`)
  ));
}
