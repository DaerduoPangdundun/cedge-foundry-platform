import type { PlatformProjectResourceRecord } from "#shared/projects";
import {
  validDrawingCoordinates,
  type MapDrawing,
  type MapDrawingShape
} from "../tools/mapTools";
import type { MapViewState } from "../view/mapViewState";
import { parseMapViewport } from "./mapViewportResource";
import type {
  MapComputedField,
  MapDisplay,
  MapLineStrokeStyle,
  MapNumericStyle,
  MapPointColorStyle,
  MapPointGeometrySource,
  MapPointIconSource,
  MapPointRadiusStyle,
  MapPointRotationStyle,
  MapStyleValueSource,
  MapOpacityStyle,
  MapLayerLegendStyle,
  MapLayerStyle
} from "../shared/mapTypes";
import { resolvedMapTimelineEventColorStyle } from "../time/mapTimelineEventColor";
import { parseMapResourcePointLabelStyle } from "./mapResourceLabels";
import {
  DEFAULT_MAP_ANNOTATION_STYLE,
  validMapAnnotation,
  validMapAnnotationStyle,
  type MapAnnotation,
  type MapAnnotationShape,
  type MapAnnotationStyle
} from "../annotations/mapAnnotations";
import {
  defaultMapSettings,
  type MapSettings
} from "../settings/mapSettings";
import { parseMapChoroplethValue } from "../displays/mapChoroplethValue";
import { parseMapFunctionValueSource } from "../functions/mapFunctionStyle";
import {
  MAP_SAVED_STYLE_PARSE_LIMIT,
  type MapSavedStyle
} from "./mapSavedStyles";
import { parseMapTrackColorStyle } from "../tracks/mapTrackStyle";
import { parseMapResourceSettings } from "./mapResourceSettings";
import {
  parseMapResourceTimeState,
  type SavedMapTimeState
} from "./mapResourceTime";

export type { SavedMapTimeState } from "./mapResourceTime";

export const MAP_RESOURCE_TYPE = "runtime-map";
export const MAP_RESOURCE_SCHEMA_VERSION = 3;
const MAP_RECENT_RESOURCE_STORAGE_PREFIX = "foundry.map.recent-resource";

export type SavedMapLayer = {
  id: string;
  objectTypeId: string;
  name?: string;
  visible: boolean;
  locked: boolean;
  color: string;
  style?: MapLayerStyle;
  includedObjectIds?: string[];
  excludedObjectIds?: string[];
};

export type SavedMapOverlay = {
  projectId: string;
  resourceId: string;
  visible: boolean;
  opacity: number;
};

export type SavedMapState = {
  schemaVersion: typeof MAP_RESOURCE_SCHEMA_VERSION;
  viewport: MapViewState;
  layers: SavedMapLayer[];
  overlays?: SavedMapOverlay[];
  drawings: MapDrawing[];
  annotations: MapAnnotation[];
  settings: MapSettings;
  time?: SavedMapTimeState;
  searchAround?: SavedMapSearchAroundState;
  savedStyles?: MapSavedStyle[];
  activeSavedStyleId?: string;
};

export type SavedMapObjectIdentity = {
  objectTypeId: string;
  objectId: string;
};

export type SavedMapSearchAroundState = {
  edges: Array<{
    id: string;
    source: SavedMapObjectIdentity;
    target: SavedMapObjectIdentity;
    intermediaries: SavedMapObjectIdentity[];
  }>;
  measures: Array<{
    measureId: string;
    objects: SavedMapObjectIdentity[];
  }>;
};

export type MapResourceBinding = {
  projectId?: string;
  resourceId?: string;
  resourceName?: string;
  resourceType?: string;
};

export function mapResourceBinding(
  search: string,
  preferredProjectId?: string
): MapResourceBinding {
  const query = new URLSearchParams(search);
  const projectId = cleanText(query.get("projectId")) ?? cleanText(preferredProjectId);
  const resourceId = cleanText(query.get("resourceId"));
  const resourceName = cleanText(query.get("resourceName"));
  const resourceType = cleanText(query.get("resourceType"));
  return {
    projectId,
    resourceId,
    resourceName,
    // Older Map links carried the project and resource identity but omitted
    // the type. Treat those links as a provisional runtime-map binding so the
    // resource endpoint can validate and restore the actual saved Map or
    // template instead of silently falling back to an empty Map home.
    resourceType: resourceType ?? (
      projectId && resourceId ? MAP_RESOURCE_TYPE : undefined
    )
  };
}

export function recentMapResourceStorageKey(projectId: string): string {
  return `${MAP_RECENT_RESOURCE_STORAGE_PREFIX}:${projectId.trim()}`;
}

export function readRecentMapResourceId(
  storage: Pick<Storage, "getItem">,
  projectId: string
): string | undefined {
  try {
    return cleanText(storage.getItem(recentMapResourceStorageKey(projectId)));
  } catch {
    return undefined;
  }
}

export function writeRecentMapResourceId(
  storage: Pick<Storage, "setItem">,
  projectId: string,
  resourceId: string
): void {
  const normalizedProjectId = projectId.trim();
  const normalizedResourceId = resourceId.trim();
  if (!normalizedProjectId || !normalizedResourceId) return;
  try {
    storage.setItem(
      recentMapResourceStorageKey(normalizedProjectId),
      normalizedResourceId
    );
  } catch {
    // Browsers can deny storage access; the saved project resource remains canonical.
  }
}

export function selectRestorableMapResource<
  T extends Pick<PlatformProjectResourceRecord, "resourceId" | "metadata">
>(
  resources: readonly T[],
  recentResourceId?: string
): T | undefined {
  const restorable = resources.filter((resource) => savedMapState(resource.metadata) !== null);
  return restorable.find((resource) => resource.resourceId === recentResourceId)
    ?? restorable[0];
}

export function savedMapState(metadata: Record<string, unknown> | undefined): SavedMapState | null {
  const candidate = metadata?.mapState;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
  const migration = mapStateMigration(candidate as Record<string, unknown>);
  if (!migration) return null;
  const value = migration.value;
  const viewport = parseMapViewport(value.viewport);
  if (!viewport || !Array.isArray(value.layers)) return null;
  const settings = parseMapResourceSettings(value.settings);
  if (!settings) return null;
  const layers = value.layers.flatMap((layer, index) => {
    if (!layer || typeof layer !== "object" || Array.isArray(layer)) return [];
    const record = layer as Record<string, unknown>;
    const objectTypeId = cleanText(record.objectTypeId);
    const id = cleanText(record.id)
      ?? (migration.fromVersion === 1 && objectTypeId
        ? `legacy-map-layer-${index}-${objectTypeId}`
        : undefined);
    const color = cleanText(record.color);
    if (!id || !objectTypeId || !color || typeof record.visible !== "boolean") return [];
    const name = cleanText(record.name);
    const style = parsePointLayerStyle(record.style);
    const hasIncludedObjectIds = Array.isArray(record.includedObjectIds);
    const includedObjectIds = parseStringList(record.includedObjectIds);
    const excludedObjectIds = parseStringList(record.excludedObjectIds);
    return [{
      objectTypeId,
      color,
      visible: record.visible,
      locked: record.locked === true,
      id,
      ...(name ? { name } : {}),
      ...(style ? { style } : {}),
      ...(hasIncludedObjectIds ? { includedObjectIds } : {}),
      ...(excludedObjectIds.length ? { excludedObjectIds } : {})
    }];
  });
  const savedStyles = parseMapSavedStyles(value.savedStyles);
  const activeSavedStyleId = cleanText(value.activeSavedStyleId);
  return {
    schemaVersion: MAP_RESOURCE_SCHEMA_VERSION,
    viewport,
    layers,
    overlays: parseSavedMapOverlays(value.overlays),
    drawings: parseDrawings(value.drawings),
    annotations: parseAnnotations(value.annotations),
    settings,
    ...(savedStyles.length ? { savedStyles } : {}),
    ...(activeSavedStyleId && savedStyles.some((style) => style.id === activeSavedStyleId)
      ? { activeSavedStyleId }
      : {}),
    ...parseSearchAroundState(value.searchAround),
    ...parseMapResourceTimeState(value.time)
  };
}

export function savedMapStateNeedsMigration(
  metadata: Record<string, unknown> | undefined
): boolean {
  const candidate = metadata?.mapState;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return false;
  return (
    (candidate as Record<string, unknown>).schemaVersion === 1
    && savedMapState(metadata) !== null
  );
}

function mapStateMigration(
  value: Record<string, unknown>
): {
  fromVersion: 1 | typeof MAP_RESOURCE_SCHEMA_VERSION;
  value: Record<string, unknown>;
} | null {
  if (value.schemaVersion === MAP_RESOURCE_SCHEMA_VERSION) {
    return { fromVersion: MAP_RESOURCE_SCHEMA_VERSION, value };
  }
  if (value.schemaVersion !== 1) return null;
  return {
    fromVersion: 1,
    value: {
      ...value,
      schemaVersion: MAP_RESOURCE_SCHEMA_VERSION,
      settings: value.settings ?? { ...defaultMapSettings }
    }
  };
}

function parseMapSavedStyles(value: unknown): MapSavedStyle[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.slice(0, MAP_SAVED_STYLE_PARSE_LIMIT).flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const record = candidate as Record<string, unknown>;
    const id = cleanText(record.id);
    const name = cleanText(record.name);
    if (!id || !name || seen.has(id) || !Array.isArray(record.layers)) return [];
    seen.add(id);
    const layers = record.layers.slice(0, 200).flatMap((layer) => {
      if (!layer || typeof layer !== "object" || Array.isArray(layer)) return [];
      const snapshot = layer as Record<string, unknown>;
      const layerId = cleanText(snapshot.layerId);
      const color = cleanText(snapshot.color);
      const style = parsePointLayerStyle(snapshot.style);
      return layerId && color && style ? [{ layerId, color, style }] : [];
    });
    return [{ id, name, layers }];
  });
}

function parseSearchAroundState(
  value: unknown
): { searchAround?: SavedMapSearchAroundState } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  const edges = Array.isArray(record.edges) ? record.edges.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const edge = candidate as Record<string, unknown>;
    const id = cleanText(edge.id);
    const source = parseObjectIdentity(edge.source);
    const target = parseObjectIdentity(edge.target);
    if (!id || !source || !target) return [];
    const intermediaries = Array.isArray(edge.intermediaries)
      ? edge.intermediaries.flatMap((identity) => {
          const parsed = parseObjectIdentity(identity);
          return parsed ? [parsed] : [];
        })
      : [];
    return [{ id, source, target, intermediaries }];
  }) : [];
  const measures = Array.isArray(record.measures) ? record.measures.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const measure = candidate as Record<string, unknown>;
    const measureId = cleanText(measure.measureId);
    const objects = Array.isArray(measure.objects)
      ? measure.objects.flatMap((identity) => {
          const parsed = parseObjectIdentity(identity);
          return parsed ? [parsed] : [];
        })
      : [];
    return measureId && objects.length ? [{ measureId, objects }] : [];
  }) : [];
  return edges.length || measures.length ? { searchAround: { edges, measures } } : {};
}

function parseObjectIdentity(value: unknown): SavedMapObjectIdentity | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const objectTypeId = cleanText(record.objectTypeId);
  const objectId = cleanText(record.objectId);
  return objectTypeId && objectId ? { objectTypeId, objectId } : null;
}

function parseSavedMapOverlays(value: unknown): SavedMapOverlay[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const record = candidate as Record<string, unknown>;
    const projectId = cleanText(record.projectId);
    const resourceId = cleanText(record.resourceId);
    if (!projectId || !resourceId || typeof record.visible !== "boolean") return [];
    const opacity = typeof record.opacity === "number" && Number.isFinite(record.opacity)
      ? Math.min(1, Math.max(0, record.opacity))
      : 1;
    return [{ projectId, resourceId, visible: record.visible, opacity }];
  });
}

export function isMapResource(resource: PlatformProjectResourceRecord): boolean {
  return resource.resourceType === MAP_RESOURCE_TYPE && resource.status !== "deleted";
}

export function savedMapResourceUrl(
  currentHref: string,
  resource: PlatformProjectResourceRecord
): string {
  const url = new URL(currentHref);
  const transientKeys = [
    "applicationId",
    "workshopAppId",
    "workshopView",
    "gothamModule",
    "gothamFocusObjectTypeId",
    "gothamFocusObjectId",
    "gothamFocusObjectSetId"
  ];
  transientKeys.forEach((key) => url.searchParams.delete(key));
  url.searchParams.set("section", "map");
  url.searchParams.set("projectId", resource.projectId);
  url.searchParams.set("resourceId", resource.resourceId);
  url.searchParams.set("resourceType", MAP_RESOURCE_TYPE);
  url.searchParams.set("resourceName", resource.name);
  return `${url.pathname}?${url.searchParams.toString()}${url.hash}`;
}

function parseDrawings(value: unknown): MapDrawing[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((drawing) => {
    if (!drawing || typeof drawing !== "object" || Array.isArray(drawing)) return [];
    const record = drawing as Record<string, unknown>;
    const id = cleanText(record.id);
    const shape = parseDrawingShape(record.shape);
    if (!id || !shape || !Array.isArray(record.coordinates)) return [];
    const coordinates = record.coordinates.flatMap((coordinate) => {
      if (
        !Array.isArray(coordinate)
        || coordinate.length !== 2
        || typeof coordinate[0] !== "number"
        || typeof coordinate[1] !== "number"
        || !Number.isFinite(coordinate[0])
        || !Number.isFinite(coordinate[1])
        || coordinate[0] < -180
        || coordinate[0] > 180
        || coordinate[1] < -90
        || coordinate[1] > 90
      ) {
        return [];
      }
      return [[coordinate[0], coordinate[1]] as [number, number]];
    });
    const searchAroundEdge = parseDrawingSearchAroundEdge(record.searchAroundEdge);
    return validDrawingCoordinates(coordinates, shape) ? [{
      id,
      shape,
      coordinates,
      ...(searchAroundEdge ? { searchAroundEdge } : {})
    }] : [];
  });
}

function parseDrawingSearchAroundEdge(value: unknown): MapDrawing["searchAroundEdge"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const source = parseObjectIdentity(record.source);
  const target = parseObjectIdentity(record.target);
  if (!source || !target || !Array.isArray(record.intermediaries)) return undefined;
  const intermediaries = record.intermediaries.flatMap((candidate) => {
    const identity = parseObjectIdentity(candidate);
    return identity ? [identity] : [];
  });
  if (intermediaries.length !== record.intermediaries.length) return undefined;
  return { source, target, intermediaries };
}

function parseDrawingShape(value: unknown): MapDrawingShape | undefined {
  return value === "point"
    || value === "line"
    || value === "rectangle"
    || value === "circle"
    || value === "polygon"
    ? value
    : undefined;
}

function parseAnnotations(value: unknown): MapAnnotation[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const record = candidate as Record<string, unknown>;
    const id = cleanText(record.id);
    const shape = parseAnnotationShape(record.shape);
    const title = typeof record.title === "string" ? record.title : "";
    const notes = typeof record.notes === "string" ? record.notes : "";
    const style = parseAnnotationStyle(record.style);
    if (record.style !== undefined && !style) return [];
    if (!id || !shape || !Array.isArray(record.coordinates)) return [];
    const coordinates = record.coordinates.flatMap((coordinate) => (
      Array.isArray(coordinate)
      && coordinate.length === 2
      && typeof coordinate[0] === "number"
      && typeof coordinate[1] === "number"
        ? [[coordinate[0], coordinate[1]] as [number, number]]
        : []
    ));
    if (coordinates.length !== record.coordinates.length) return [];
    const annotation = { id, shape, coordinates, title, notes, ...(style ? { style } : {}) };
    return validMapAnnotation(annotation) ? [annotation] : [];
  });
}

function parseAnnotationStyle(value: unknown): MapAnnotationStyle | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (
    typeof record.color !== "string"
    || typeof record.fillOpacity !== "number"
    || typeof record.lineWidth !== "number"
    || (record.lineDash !== "solid" && record.lineDash !== "dashed")
    || typeof record.textSize !== "number"
    || typeof record.showLocationDot !== "boolean"
  ) {
    return undefined;
  }
  const style: MapAnnotationStyle = {
    ...DEFAULT_MAP_ANNOTATION_STYLE,
    color: record.color,
    fillOpacity: record.fillOpacity,
    lineWidth: record.lineWidth,
    lineDash: record.lineDash,
    textSize: record.textSize,
    showLocationDot: record.showLocationDot,
    ...(typeof record.visible === "boolean"
      ? { visible: record.visible }
      : {}),
    ...(typeof record.fillPolygons === "boolean"
      ? { fillPolygons: record.fillPolygons }
      : {}),
    ...(typeof record.textOutlineColor === "string"
      ? { textOutlineColor: record.textOutlineColor }
      : {}),
    ...(record.textValue === "title" || record.textValue === "title-and-notes"
      ? { textValue: record.textValue }
      : {}),
    ...(typeof record.showTooltips === "boolean"
      ? { showTooltips: record.showTooltips }
      : {}),
    ...(record.lineMeasurement === "none"
      || record.lineMeasurement === "segments"
      || record.lineMeasurement === "total"
      ? { lineMeasurement: record.lineMeasurement }
      : {}),
    ...(record.polygonPerimeterMeasurement === "none"
      || record.polygonPerimeterMeasurement === "segments"
      || record.polygonPerimeterMeasurement === "total"
      ? { polygonPerimeterMeasurement: record.polygonPerimeterMeasurement }
      : {}),
    ...(typeof record.polygonAreaMeasurement === "boolean"
      ? { polygonAreaMeasurement: record.polygonAreaMeasurement }
      : {})
  };
  return validMapAnnotationStyle(style) ? style : undefined;
}

function parseAnnotationShape(value: unknown): MapAnnotationShape | undefined {
  return value === "text"
    || value === "line"
    || value === "polygon"
    || value === "rectangle"
    || value === "circle"
    ? value
    : undefined;
}

function parsePointLayerStyle(value: unknown): MapLayerStyle | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (
    typeof record.opacity !== "number"
    || !Number.isFinite(record.opacity)
    || !parseDisplays(record.displays).length
  ) {
    return undefined;
  }
  const computedFields = parseComputedFields(record.computedFields);
  return {
    opacity: Math.min(1, Math.max(0.1, record.opacity)),
    ...(record.opacityStyle === undefined
      ? {}
      : { opacityStyle: parseOpacityStyle(record.opacityStyle) }),
    displays: parseDisplays(record.displays),
    color: parsePointColorStyle(record.color),
    ...(computedFields.length ? { computedFields } : {}),
    ...(record.legend === undefined
      ? {}
      : { legend: parseLayerLegendStyle(record.legend) })
  };
}

function parseLayerLegendStyle(value: unknown): MapLayerLegendStyle {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { visible: true, hiddenEntryIds: [] };
  }
  const record = value as Record<string, unknown>;
  return {
    visible: record.visible !== false,
    hiddenEntryIds: parseStringList(record.hiddenEntryIds).slice(0, 200)
  };
}

function parseComputedFields(value: unknown): MapComputedField[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.slice(0, 50).flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const record = candidate as Record<string, unknown>;
    const id = cleanText(record.id);
    const valueSource = parseStyleValueSource(record.valueSource);
    if (!id || valueSource?.type !== "function" || seen.has(id)) return [];
    seen.add(id);
    return [{ id, valueSource }];
  });
}

function parseOpacityStyle(value: unknown): MapOpacityStyle {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { mode: "fixed" };
  }
  const record = value as Record<string, unknown>;
  if (record.mode === "fixed") return { mode: "fixed" };
  if (
    record.mode === "time"
    && validOpacity(record.activeOpacity)
    && validOpacity(record.inactiveOpacity)
    && validDuration(record.activeBufferSeconds)
    && validDuration(record.fadeDurationSeconds)
  ) {
    return {
      mode: "time",
      activeOpacity: record.activeOpacity,
      inactiveOpacity: record.inactiveOpacity,
      activeBufferSeconds: record.activeBufferSeconds,
      fadeDurationSeconds: record.fadeDurationSeconds,
      hideUntilOccurred: record.hideUntilOccurred === true
    };
  }
  return { mode: "fixed" };
}

function validOpacity(value: unknown): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && value >= 0
    && value <= 1;
}

function validDuration(value: unknown): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && value >= 0
    && value <= 31_536_000;
}

function parseDisplays(value: unknown): MapDisplay[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap<MapDisplay>((candidate, index) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
    const record = candidate as Record<string, unknown>;
    if (record.type === "heatmap") {
      const geometrySource = parsePointGeometrySource(record.geometrySource);
      const weightPropertyId = cleanText(record.weightPropertyId);
      return [{
        id: cleanText(record.id) ?? `heatmap-${index + 1}`,
        type: "heatmap",
        visible: record.visible !== false,
        intensity: typeof record.intensity === "number" && Number.isFinite(record.intensity)
          ? Math.min(3, Math.max(0.1, record.intensity))
          : 1,
        radius: typeof record.radius === "number" && Number.isFinite(record.radius)
          ? Math.min(60, Math.max(5, record.radius))
          : 24,
        ...(geometrySource ? { geometrySource } : {}),
        ...(weightPropertyId ? { weightPropertyId } : {}),
        zoom: parseZoomRange(record.zoom)
      }];
    }
    if (record.type === "line-segment") {
      const sourceBindingId = cleanText(record.sourceBindingId);
      const targetBindingId = cleanText(record.targetBindingId);
      if (!sourceBindingId || !targetBindingId || sourceBindingId === targetBindingId) return [];
      const strokeStyle: MapLineStrokeStyle = record.strokeStyle === "dashed"
        || record.strokeStyle === "dotted"
        ? record.strokeStyle
        : "solid";
      return [{
        id: cleanText(record.id) ?? `line-segment-${index + 1}`,
        type: "line-segment",
        visible: record.visible !== false,
        sourceBindingId,
        targetBindingId,
        width: typeof record.width === "number" && Number.isFinite(record.width)
          ? Math.min(20, Math.max(1, record.width))
          : 2,
        widthStyle: parseLineWidthStyle(record.widthStyle),
        strokeStyle,
        arrows: record.arrows === true,
        zoom: parseZoomRange(record.zoom)
      }];
    }
    if (record.type === "geoshape") {
      const shapeBindingId = cleanText(record.shapeBindingId);
      if (!shapeBindingId) return [];
      const strokeStyle: MapLineStrokeStyle = record.strokeStyle === "dashed"
        || record.strokeStyle === "dotted"
        ? record.strokeStyle
        : "solid";
      return [{
        id: cleanText(record.id) ?? `geoshape-${index + 1}`,
        type: "geoshape",
        visible: record.visible !== false,
        shapeBindingId,
        width: typeof record.width === "number" && Number.isFinite(record.width)
          ? Math.min(20, Math.max(1, record.width))
          : 2,
        widthStyle: parseLineWidthStyle(record.widthStyle),
        strokeStyle,
        fill: record.fill !== false,
        zoom: parseZoomRange(record.zoom),
        loadingMethod: parseLoadingMethod(record.loadingMethod)
      }];
    }
    if (record.type === "h3-hexagon") {
      const h3BindingId = cleanText(record.h3BindingId);
      if (!h3BindingId) return [];
      const strokeStyle: MapLineStrokeStyle = record.strokeStyle === "dashed"
        || record.strokeStyle === "dotted"
        ? record.strokeStyle
        : "solid";
      return [{
        id: cleanText(record.id) ?? `h3-hexagon-${index + 1}`,
        type: "h3-hexagon",
        visible: record.visible !== false,
        h3BindingId,
        width: typeof record.width === "number" && Number.isFinite(record.width)
          ? Math.min(20, Math.max(1, record.width))
          : 2,
        widthStyle: parseLineWidthStyle(record.widthStyle),
        strokeStyle,
        fill: record.fill !== false,
        zoom: parseZoomRange(record.zoom)
      }];
    }
    if (record.type === "georectified-image") {
      const imageUrlPropertyId = cleanText(record.imageUrlPropertyId);
      const boundsPropertyId = cleanText(record.boundsPropertyId);
      const shapeBindingId = cleanText(record.shapeBindingId);
      if (!imageUrlPropertyId || !boundsPropertyId || !shapeBindingId) return [];
      return [{
        id: cleanText(record.id) ?? `georectified-image-${index + 1}`,
        type: "georectified-image",
        visible: record.visible !== false,
        imageUrlPropertyId,
        boundsPropertyId,
        shapeBindingId,
        zoom: parseZoomRange(record.zoom)
      }];
    }
    if (record.type === "choropleth") {
      const regionPropertyId = cleanText(record.regionPropertyId);
      const regionObjectTypeId = cleanText(record.regionObjectTypeId);
      const regionIdentityPropertyId = cleanText(record.regionIdentityPropertyId);
      const regionShapeBindingId = cleanText(record.regionShapeBindingId);
      const value = parseMapChoroplethValue(record.value);
      if (
        !regionPropertyId
        || !regionObjectTypeId
        || !regionIdentityPropertyId
        || !regionShapeBindingId
        || !value
      ) return [];
      return [{
        id: cleanText(record.id) ?? `choropleth-${index + 1}`,
        type: "choropleth",
        visible: record.visible !== false,
        regionPropertyId,
        regionObjectTypeId,
        regionIdentityPropertyId,
        regionShapeBindingId,
        value,
        startColor: parseHexColor(record.startColor, "#d6e4ff"),
        endColor: parseHexColor(record.endColor, "#0f4c81"),
        noDataColor: parseHexColor(record.noDataColor, "#d8e1e8"),
        strokeColor: parseHexColor(record.strokeColor, "#ffffff"),
        width: typeof record.width === "number" && Number.isFinite(record.width)
          ? Math.min(20, Math.max(1, record.width))
          : 1,
        zoom: parseZoomRange(record.zoom)
      }];
    }
    if (record.type === "timeline-event") {
      const base = {
        id: cleanText(record.id) ?? `timeline-event-${index + 1}`,
        type: "timeline-event",
        visible: record.visible !== false,
        color: resolvedMapTimelineEventColorStyle(record.color)
      } as const;
      if (record.shape === "diamond") {
        const timePropertyId = cleanText(record.timePropertyId);
        return timePropertyId ? [{ ...base, shape: record.shape, timePropertyId }] : [];
      }
      if (record.shape === "bar") {
        const startPropertyId = cleanText(record.startPropertyId);
        const endPropertyId = cleanText(record.endPropertyId);
        return startPropertyId && endPropertyId
          ? [{ ...base, shape: record.shape, startPropertyId, endPropertyId }]
          : [];
      }
      return [];
    }
    if (record.type === "track-marker") {
      const trackBindingId = cleanText(record.trackBindingId);
      if (!trackBindingId) return [];
      const legacyId = cleanText(record.id);
      return [{
        id: legacyId?.replace(/^track-marker/, "icon") ?? `icon-${index + 1}`,
        type: "icon",
        visible: record.visible !== false,
        radius: typeof record.radius === "number" && Number.isFinite(record.radius)
          ? Math.min(24, Math.max(2, record.radius))
          : 8,
        radiusStyle: { mode: "fixed" },
        geometrySource: {
          type: "track",
          bindingId: trackBindingId,
          interpolationMode: record.interpolationMode === "last-known"
            ? "last-known"
            : "linear",
          maxTimeGapSeconds: typeof record.maxTimeGapSeconds === "number"
            && Number.isFinite(record.maxTimeGapSeconds)
            ? Math.min(31_536_000, Math.max(1, Math.round(record.maxTimeGapSeconds)))
            : 3600
        },
        shape: "none",
        iconSource: { type: "object-default" },
        rotation: { mode: "automatic" },
        zoom: parseZoomRange(record.zoom),
        loadingMethod: "object",
        label: {
          visibility: "hidden",
          presentation: "minimal",
          rows: [{ type: "display-name" }],
          enableHeader: false,
          showMissingData: false,
          zoom: { min: 0, max: 24 }
        },
        cluster: {
          enabled: false,
          radius: 50,
          maxZoom: 14,
          aggregation: "count",
          colorByValue: false,
          radiusByValue: true
        }
      }];
    }
    if (record.type === "track-line" || record.type === "track-breadcrumb") {
      const trackBindingId = cleanText(record.trackBindingId);
      if (!trackBindingId) return [];
      return [{
        id: cleanText(record.id) ?? `${record.type}-${index + 1}`,
        type: record.type,
        visible: record.visible !== false,
        trackBindingId,
        interpolationMode: record.interpolationMode === "last-known"
          ? "last-known"
          : "linear",
        maxTimeGapSeconds: typeof record.maxTimeGapSeconds === "number"
          && Number.isFinite(record.maxTimeGapSeconds)
          ? Math.min(31_536_000, Math.max(1, Math.round(record.maxTimeGapSeconds)))
          : 3600,
        width: typeof record.width === "number" && Number.isFinite(record.width)
          ? Math.min(20, Math.max(1, record.width))
          : 2,
        radius: typeof record.radius === "number" && Number.isFinite(record.radius)
          ? Math.min(24, Math.max(2, record.radius))
          : 4,
        strokeStyle: record.strokeStyle === "dashed" || record.strokeStyle === "dotted"
          ? record.strokeStyle
          : "solid",
        color: parseMapTrackColorStyle(record.color),
        zoom: parseZoomRange(record.zoom)
      }];
    }
    if (record.type !== "circle" && record.type !== "icon") return [];
    const id = cleanText(record.id) ?? `display-${index + 1}`;
    const shape = record.shape === "circle"
      || record.shape === "pin"
      || record.shape === "none"
      ? record.shape
      : record.shape === "triangle" || record.shape === "diamond"
        ? "none"
        : undefined;
    const iconSource = parsePointIconSource(record.iconSource)
      ?? (record.shape === "triangle" || record.shape === "diamond"
        ? {
            type: "fixed" as const,
            icon: record.shape === "triangle" ? "arrow-up" as const : "diamond" as const
          }
        : undefined);
    const rotation = parsePointRotationStyle(record.rotation);
    const geometrySource = parsePointGeometrySource(record.geometrySource);
    const loadingMethod = parseLoadingMethod(record.loadingMethod);
    const radius = typeof record.radius === "number" && Number.isFinite(record.radius)
      ? Math.min(24, Math.max(2, record.radius))
      : 7;
    const radiusStyle = parsePointRadiusStyle(record.radiusStyle);
    const labelRecord = record.label && typeof record.label === "object" && !Array.isArray(record.label)
      ? record.label as Record<string, unknown>
      : undefined;
    const clusterRecord = record.cluster
      && typeof record.cluster === "object"
      && !Array.isArray(record.cluster)
      ? record.cluster as Record<string, unknown>
      : undefined;
    return [{
      id,
      type: record.type,
      visible: record.visible !== false,
      radius,
      ...(radiusStyle ? { radiusStyle } : {}),
      ...(geometrySource ? { geometrySource } : {}),
      ...(shape ? { shape } : {}),
      ...(record.type === "icon" && iconSource ? { iconSource } : {}),
      ...(record.type === "icon" && rotation ? { rotation } : {}),
      zoom: parseZoomRange(record.zoom),
      ...(loadingMethod ? { loadingMethod } : {}),
      ...(labelRecord
        ? {
            label: parseMapResourcePointLabelStyle(labelRecord)
          }
        : {}),
      ...(clusterRecord
        ? {
            cluster: {
              enabled: record.type === "circle" && clusterRecord.enabled === true,
              radius: typeof clusterRecord.radius === "number"
                && Number.isFinite(clusterRecord.radius)
                ? Math.min(100, Math.max(10, Math.round(clusterRecord.radius)))
                : 50,
              maxZoom: typeof clusterRecord.maxZoom === "number"
                && Number.isFinite(clusterRecord.maxZoom)
                ? Math.min(22, Math.max(0, Math.round(clusterRecord.maxZoom)))
                : 14,
              aggregation: clusterRecord.aggregation === "sum"
                || clusterRecord.aggregation === "average"
                ? clusterRecord.aggregation
                : "count",
              ...(cleanText(clusterRecord.propertyId)
                ? { propertyId: cleanText(clusterRecord.propertyId) }
                : {}),
              colorByValue: clusterRecord.colorByValue === true,
              radiusByValue: clusterRecord.radiusByValue !== false
            }
          }
        : {})
    }];
  });
}

function parsePointRadiusStyle(value: unknown): MapPointRadiusStyle | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { mode: "fixed" };
  }
  const record = value as Record<string, unknown>;
  if (record.mode === "fixed") return { mode: "fixed" };
  const valueSource = parseNumericStyleValueSource(record.valueSource);
  if (record.mode !== "value" || !valueSource) return { mode: "fixed" };
  if (record.mapping === "none") {
    return { mode: "value", valueSource, mapping: "none" };
  }
  if (
    record.mapping === "scaled"
    && typeof record.inputMin === "number"
    && typeof record.inputMax === "number"
    && typeof record.outputMin === "number"
    && typeof record.outputMax === "number"
    && Number.isFinite(record.inputMin)
    && Number.isFinite(record.inputMax)
    && Number.isFinite(record.outputMin)
    && Number.isFinite(record.outputMax)
    && record.inputMax > record.inputMin
    && record.outputMin >= 0
    && record.outputMax > record.outputMin
  ) {
    return {
      mode: "value",
      valueSource,
      mapping: "scaled",
      inputMin: record.inputMin,
      inputMax: record.inputMax,
      outputMin: record.outputMin,
      outputMax: record.outputMax
    };
  }
  return { mode: "fixed" };
}

function parseLineWidthStyle(value: unknown): MapNumericStyle | undefined {
  if (value === undefined) return undefined;
  const parsed = parsePointRadiusStyle(value);
  if (!parsed || parsed.mode === "ontology-meters") return { mode: "fixed" };
  if (
    parsed.mode === "value"
    && parsed.mapping === "scaled"
    && (parsed.outputMin < 1 || parsed.outputMax > 20)
  ) return { mode: "fixed" };
  return parsed;
}

function parsePointGeometrySource(value: unknown): MapPointGeometrySource | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const bindingId = cleanText(record.bindingId);
  if (!bindingId) return undefined;
  if (record.type === "geopoint") return { type: "geopoint", bindingId };
  if (record.type !== "track") return undefined;
  return {
    type: "track",
    bindingId,
    interpolationMode: record.interpolationMode === "last-known" ? "last-known" : "linear",
    maxTimeGapSeconds: typeof record.maxTimeGapSeconds === "number"
      && Number.isFinite(record.maxTimeGapSeconds)
      ? Math.min(31_536_000, Math.max(1, Math.round(record.maxTimeGapSeconds)))
      : 3600
  };
}

function parsePointIconSource(value: unknown): MapPointIconSource | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (record.type === "object-default") return { type: "object-default" };
  if (record.type === "media") {
    const mediaSourceRid = cleanText(record.mediaSourceRid);
    const mediaId = cleanText(record.mediaId);
    if (!mediaSourceRid || !mediaId) return undefined;
    return {
      type: "media",
      mediaSourceRid,
      mediaId,
      ...(cleanText(record.fileName) ? { fileName: cleanText(record.fileName) } : {}),
      ...(cleanText(record.contentType) ? { contentType: cleanText(record.contentType) } : {})
    };
  }
  if (
    record.type === "fixed"
    && (
      record.icon === "arrow-up"
      || record.icon === "circle"
      || record.icon === "diamond"
      || record.icon === "map-marker"
      || record.icon === "ship"
      || record.icon === "star"
    )
  ) {
    return { type: "fixed", icon: record.icon };
  }
  const propertyId = cleanText(record.propertyId);
  return record.type === "property" && propertyId
    ? { type: "property", propertyId }
    : undefined;
}

function parsePointRotationStyle(value: unknown): MapPointRotationStyle | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (record.mode === "automatic") return { mode: "automatic" };
  if (record.mode === "fixed") {
    const degrees = typeof record.degrees === "number" && Number.isFinite(record.degrees)
      ? record.degrees
      : 0;
    return { mode: "fixed", degrees };
  }
  const valueSource = parseStyleValueSource(record.valueSource);
  if (record.mode !== "value" || !valueSource) return undefined;
  if (record.mapping === "none") {
    return { mode: "value", valueSource, mapping: "none" };
  }
  if (
    record.mapping === "scaled"
    && typeof record.inputMin === "number"
    && typeof record.inputMax === "number"
    && typeof record.outputMin === "number"
    && typeof record.outputMax === "number"
    && Number.isFinite(record.inputMin)
    && Number.isFinite(record.inputMax)
    && Number.isFinite(record.outputMin)
    && Number.isFinite(record.outputMax)
    && record.inputMax > record.inputMin
    && record.outputMax > record.outputMin
  ) {
    return {
      mode: "value",
      valueSource,
      mapping: "scaled",
      inputMin: record.inputMin,
      inputMax: record.inputMax,
      outputMin: record.outputMin,
      outputMax: record.outputMax
    };
  }
  return undefined;
}

function parseLoadingMethod(value: unknown) {
  return value === "auto" || value === "tile" || value === "object" ? value : undefined;
}

function parseHexColor(value: unknown, fallback: string): string {
  const color = cleanText(value);
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

function parseZoomRange(value: unknown): { min: number; max: number } | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (
    typeof record.min !== "number"
    || typeof record.max !== "number"
    || !Number.isFinite(record.min)
    || !Number.isFinite(record.max)
  ) {
    return undefined;
  }
  return { min: record.min, max: record.max };
}

function parsePointColorStyle(value: unknown): MapPointColorStyle {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { mode: "fixed" };
  const record = value as Record<string, unknown>;
  const valueSource = parseStyleValueSource(record.valueSource);
  if (record.mode === "categorical" && valueSource) {
    const palette = Array.isArray(record.palette)
      ? record.palette.flatMap((color) => {
          const text = cleanText(color);
          return text && /^#[0-9a-f]{6}$/i.test(text) ? [text] : [];
        })
      : [];
    const manualColors = record.manualColors
      && typeof record.manualColors === "object"
      && !Array.isArray(record.manualColors)
      ? Object.fromEntries(Object.entries(record.manualColors).flatMap(([key, color]) => {
          const normalizedKey = cleanText(key);
          const normalizedColor = cleanText(color);
          return normalizedKey
            && normalizedColor
            && /^#[0-9a-f]{6}$/i.test(normalizedColor)
            ? [[normalizedKey, normalizedColor]]
            : [];
        }))
      : {};
    return {
      mode: "categorical",
      valueSource,
      mapping: record.mapping === "manual" || record.mapping === "none"
        ? record.mapping
        : "automatic",
      ...(palette.length ? { palette } : {}),
      ...(Object.keys(manualColors).length ? { manualColors } : {})
    };
  }
  if (
    record.mode === "continuous"
    && (valueSource || parseTimeSeriesValueSource(record.valueSource))
    && typeof record.min === "number"
    && typeof record.max === "number"
    && Number.isFinite(record.min)
    && Number.isFinite(record.max)
    && record.max > record.min
  ) {
    const startColor = cleanText(record.startColor);
    const endColor = cleanText(record.endColor);
    if (
      startColor
      && endColor
      && /^#[0-9a-f]{6}$/i.test(startColor)
      && /^#[0-9a-f]{6}$/i.test(endColor)
    ) {
      return {
        mode: "continuous",
        valueSource: valueSource ?? parseTimeSeriesValueSource(record.valueSource)!,
        ...(record.domainMode === "automatic" ? { domainMode: "automatic" as const } : {}),
        min: record.min,
        max: record.max,
        startColor,
        endColor
      };
    }
  }
  return { mode: "fixed" };
}

function parseNumericStyleValueSource(
  value: unknown
): Extract<MapPointRadiusStyle, { mode: "value" }>["valueSource"] | undefined {
  return parseStyleValueSource(value) ?? parseTimeSeriesValueSource(value);
}

function parseTimeSeriesValueSource(
  value: unknown
): Extract<MapPointColorStyle, { mode: "continuous" }>["valueSource"] | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const propertyId = cleanText(record.propertyId);
  return record.type === "time-series" && propertyId
    ? { type: "time-series", propertyId }
    : undefined;
}

function parseStyleValueSource(value: unknown): MapStyleValueSource | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (record.type === "property") {
    const propertyId = cleanText(record.propertyId);
    return propertyId ? { type: "property", propertyId } : undefined;
  }
  return parseMapFunctionValueSource(record) ?? undefined;
}

function parseStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.flatMap((item) => {
    const text = cleanText(item);
    return text ? [text] : [];
  }))];
}

function cleanText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

