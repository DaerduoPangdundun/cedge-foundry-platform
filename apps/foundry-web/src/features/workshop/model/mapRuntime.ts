import { martinMapStyle } from "../../../shared/maps/martinMapStyle";
export { WORKSHOP_MARTIN_STYLE_REVISION } from "../../../shared/maps/martinMapStyle";
import type { SpatialBounds, SpatialPosition, SpatialViewport } from "#shared/spatial";
import { spatialPosition } from "#shared/spatial";
import type {
  WorkshopMapPointClusterStyle,
  WorkshopMapPointIconName,
  WorkshopMapPointMarkerShape,
  WorkshopPlacedWidget
} from "#shared/workshop";
import type { StyleSpecification } from "maplibre-gl";
import { platformApiPath } from "../../../shared/api";
import type { WorkshopRuntimeObject } from "../workshopTypes";
import type {
  WorkshopRuntimeLinkDefinition,
  WorkshopRuntimeMapPresentation,
  WorkshopRuntimeSpatialBinding
} from "./externalRuntimeObjectSet";

const LONGITUDE_ALIASES = ["longitude", "lon", "lng", "x"];
const LATITUDE_ALIASES = ["latitude", "lat", "y"];
const MAP_LAYER_COLORS = ["#137cbd", "#0f9960", "#8f398f", "#d9822b", "#5c7080", "#db2c6f", "#00b3a4", "#a66321"];

export const DEFAULT_MAP_VIEWPORT: SpatialViewport = {
  center: [0, 0],
  zoom: 1
};


export const WORKSHOP_MAP_ZOOM_DURATION_MS = 120;
export const WORKSHOP_MAP_WHEEL_ZOOM_DURATION_MS = 70;
export const WORKSHOP_MAP_TRACKPAD_ZOOM_RATE = 1 / 50;
export const WORKSHOP_MAP_WHEEL_ZOOM_RATE = 1 / 120;
export const WORKSHOP_MAP_TILE_CACHE_ZOOM_LEVELS = 8;

export function workshopMapWheelZoomDelta(deltaY: number, deltaMode: number, shiftKey = false): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  const normalizedDelta = deltaMode === 1
    ? deltaY * 40
    : deltaMode === 2
      ? deltaY * 800
      : deltaY;
  const zoomRate = Math.abs(normalizedDelta) < 4
    ? WORKSHOP_MAP_TRACKPAD_ZOOM_RATE
    : WORKSHOP_MAP_WHEEL_ZOOM_RATE;
  const precisionFactor = shiftKey ? 0.25 : 1;
  return Math.max(-1.5, Math.min(1.5, -normalizedDelta * zoomRate * precisionFactor));
}

export function workshopMapPixelRatio(devicePixelRatio: number): number {
  if (!Number.isFinite(devicePixelRatio)) return 1;
  return Math.max(1, Math.min(devicePixelRatio, 1.5));
}

export function workshopMapStoredViewport(
  serialized: string | null | undefined,
  expectedRevision?: string
): SpatialViewport | undefined {
  if (!serialized) return undefined;
  try {
    const candidate = JSON.parse(serialized) as { center?: unknown; zoom?: unknown; revision?: unknown };
    if (expectedRevision && candidate.revision !== expectedRevision) return undefined;
    const center = Array.isArray(candidate.center)
      ? spatialPosition(candidate.center[0], candidate.center[1])
      : null;
    const zoom = typeof candidate.zoom === "number" ? candidate.zoom : Number(candidate.zoom);
    if (!center || !Number.isFinite(zoom)) return undefined;
    return { center, zoom: boundedZoom(zoom) };
  } catch {
    return undefined;
  }
}

export function workshopMapViewportBoundsOutput(bounds: SpatialBounds): string {
  const west = boundedLongitude(bounds.west);
  const east = boundedLongitude(bounds.east);
  const south = boundedLatitude(Math.min(bounds.south, bounds.north));
  const north = boundedLatitude(Math.max(bounds.south, bounds.north));
  return JSON.stringify({
    type: "Polygon",
    coordinates: [[
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south]
    ]]
  });
}

export function workshopMapViewportBoundsFromOutput(
  serialized: string | null | undefined
): SpatialBounds | undefined {
  if (!serialized?.trim()) return undefined;
  try {
    const parsed = JSON.parse(serialized) as {
      type?: unknown;
      bbox?: unknown;
      coordinates?: unknown;
      geometry?: unknown;
      features?: unknown;
    };
    const bbox = spatialBoundsFromBbox(parsed.bbox);
    if (bbox) return bbox;
    const geometry = parsed.type === "Feature"
      ? parsed.geometry
      : parsed.type === "FeatureCollection" && Array.isArray(parsed.features)
        ? (parsed.features[0] as { geometry?: unknown } | undefined)?.geometry
        : parsed;
    if (!geometry || typeof geometry !== "object") return undefined;
    const candidate = geometry as { type?: unknown; coordinates?: unknown };
    if (candidate.type !== "Polygon" || !Array.isArray(candidate.coordinates)) return undefined;
    const ring = candidate.coordinates[0];
    if (!Array.isArray(ring) || ring.length < 4) return undefined;
    const positions = ring.flatMap((position) => {
      if (!Array.isArray(position) || position.length < 2) return [];
      const longitude = Number(position[0]);
      const latitude = Number(position[1]);
      return Number.isFinite(longitude) && Number.isFinite(latitude)
        ? [[longitude, latitude] as const]
        : [];
    });
    if (positions.length < 4) return undefined;
    const rectangle = rectangularBounds(positions);
    if (rectangle) return rectangle;
    return validSpatialBounds({
      west: Math.min(...positions.map(([longitude]) => longitude)),
      south: Math.min(...positions.map(([, latitude]) => latitude)),
      east: Math.max(...positions.map(([longitude]) => longitude)),
      north: Math.max(...positions.map(([, latitude]) => latitude))
    }) ? {
      west: Math.min(...positions.map(([longitude]) => longitude)),
      south: Math.min(...positions.map(([, latitude]) => latitude)),
      east: Math.max(...positions.map(([longitude]) => longitude)),
      north: Math.max(...positions.map(([, latitude]) => latitude))
    } : undefined;
  } catch {
    return undefined;
  }
}

export function workshopMapInitialViewport(
  widget: WorkshopPlacedWidget,
  restoredViewport?: SpatialViewport
): SpatialViewport {
  return restoredViewport ?? workshopMapViewport(widget);
}

export function workshopMapShouldAutoZoom(
  widget: Pick<WorkshopPlacedWidget, "mapViewportAutoZoom" | "mapViewportAutoZoomOnlyWhenOutside">,
  targetPositions: readonly SpatialPosition[],
  viewportBounds?: SpatialBounds
): boolean {
  if (
    (widget.mapViewportAutoZoom !== "allObjects" && widget.mapViewportAutoZoom !== "objectSet")
    || targetPositions.length === 0
  ) return false;
  if (widget.mapViewportAutoZoomOnlyWhenOutside !== true) return true;
  if (!viewportBounds || !validSpatialBounds(viewportBounds)) return false;
  return targetPositions.every(([longitude, latitude]) => (
    latitude < viewportBounds.south
    || latitude > viewportBounds.north
    || !longitudeWithinBounds(longitude, viewportBounds.west, viewportBounds.east)
  ));
}

export function workshopMapAutoZoomTargetSignature(entries: readonly string[]): string {
  return [...entries].sort().join("|");
}

export type WorkshopMapViewportFollowTarget =
  | { kind: "center"; center: [number, number] }
  | { kind: "bounds"; bounds: [[number, number], [number, number]] };

export function workshopMapViewportFollowTarget(
  positions: readonly SpatialPosition[]
): WorkshopMapViewportFollowTarget | null {
  if (!positions.length) return null;
  if (positions.length === 1) {
    return { kind: "center", center: [positions[0]![0], positions[0]![1]] };
  }
  const latitudes = positions.map((position) => position[1]);
  const longitudes = positions
    .map((position) => ((position[0] % 360) + 360) % 360)
    .sort((left, right) => left - right);
  let largestGap = -1;
  let gapEndIndex = 0;
  for (let index = 0; index < longitudes.length; index += 1) {
    const current = longitudes[index]!;
    const next = index === longitudes.length - 1
      ? longitudes[0]! + 360
      : longitudes[index + 1]!;
    const gap = next - current;
    if (gap > largestGap) {
      largestGap = gap;
      gapEndIndex = (index + 1) % longitudes.length;
    }
  }
  const west360 = longitudes[gapEndIndex]!;
  const east360 = longitudes[(gapEndIndex + longitudes.length - 1) % longitudes.length]!
    + (gapEndIndex === 0 ? 0 : 360);
  const west = west360 > 180 ? west360 - 360 : west360;
  const east = east360 > 180 && east360 - 360 >= west
    ? east360 - 360
    : east360;
  return {
    kind: "bounds",
    bounds: [
      [west, Math.min(...latitudes)],
      [east, Math.max(...latitudes)]
    ]
  };
}

function validSpatialBounds(bounds: SpatialBounds): boolean {
  return [bounds.west, bounds.south, bounds.east, bounds.north].every(Number.isFinite)
    && bounds.west >= -180
    && bounds.west <= 180
    && bounds.east >= -180
    && bounds.east <= 180
    && bounds.south >= -90
    && bounds.north <= 90
    && bounds.south <= bounds.north;
}

function spatialBoundsFromBbox(value: unknown): SpatialBounds | undefined {
  if (!Array.isArray(value) || value.length < 4) return undefined;
  const bounds = {
    west: Number(value[0]),
    south: Number(value[1]),
    east: Number(value[2]),
    north: Number(value[3])
  };
  return validSpatialBounds(bounds) ? bounds : undefined;
}

function rectangularBounds(
  positions: readonly (readonly [number, number])[]
): SpatialBounds | undefined {
  const [southWest, southEast, northEast, northWest] = positions;
  if (!southWest || !southEast || !northEast || !northWest) return undefined;
  const isRectangle = southWest[1] === southEast[1]
    && southEast[0] === northEast[0]
    && northEast[1] === northWest[1]
    && northWest[0] === southWest[0];
  if (!isRectangle) return undefined;
  const bounds = {
    west: southWest[0],
    south: southWest[1],
    east: southEast[0],
    north: northEast[1]
  };
  return validSpatialBounds(bounds) ? bounds : undefined;
}

function boundedLongitude(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const wrapped = ((value + 180) % 360 + 360) % 360 - 180;
  return Number((wrapped === -180 && value > 0 ? 180 : wrapped).toFixed(6));
}

function boundedLatitude(value: number): number {
  return Number(Math.max(-90, Math.min(90, value)).toFixed(6));
}

function longitudeWithinBounds(longitude: number, west: number, east: number): boolean {
  if (!Number.isFinite(longitude)) return false;
  return west <= east
    ? longitude >= west && longitude <= east
    : longitude >= west || longitude <= east;
}

export interface WorkshopMapPoint {
  objectId: string;
  objectTypeId: string;
  title: string;
  position: SpatialPosition;
  clusterCount?: number;
  clusterMetric?: number;
  clusterMembers?: WorkshopMapPoint[];
  clusterStyle?: WorkshopMapPointClusterStyle;
  layerId?: string;
  displayId?: string;
  displayKind?: "point" | "heatmap";
  color?: string;
  size?: number;
  strokeStyle?: "solid" | "dashed" | "dotted";
  fill?: boolean;
  arrows?: boolean;
  opacity?: number;
  markerShape?: WorkshopMapPointMarkerShape;
  markerIcon?: WorkshopMapPointIconName;
  rotationDegrees?: number;
  heatmapWeight?: number;
  tooltip?: string;
  label?: WorkshopMapRenderedLabel;
  locked?: boolean;
  selected?: boolean;
  trackBreadcrumb?: boolean;
  trackBindingId?: string;
  timestamp?: string;
}

export interface WorkshopMapRenderedLabel {
  visibility: "always" | "hover";
  presentation: "card" | "minimal";
  text: string;
  header: string;
  body: string;
}

export type WorkshopMapGeoJsonPosition = [number, number] | [number, number, number];

export type WorkshopMapGeoJsonGeometry =
  | { type: "Point"; coordinates: WorkshopMapGeoJsonPosition }
  | { type: "MultiPoint"; coordinates: WorkshopMapGeoJsonPosition[] }
  | { type: "LineString"; coordinates: WorkshopMapGeoJsonPosition[] }
  | { type: "MultiLineString"; coordinates: WorkshopMapGeoJsonPosition[][] }
  | { type: "Polygon"; coordinates: WorkshopMapGeoJsonPosition[][] }
  | { type: "MultiPolygon"; coordinates: WorkshopMapGeoJsonPosition[][][] }
  | { type: "GeometryCollection"; geometries: WorkshopMapGeoJsonGeometry[] };

export interface WorkshopMapGeoshape {
  objectId: string;
  objectTypeId: string;
  title: string;
  geometry: WorkshopMapGeoJsonGeometry;
  layerId?: string;
  displayId?: string;
  color?: string;
  size?: number;
  opacity?: number;
  strokeStyle?: "solid" | "dashed" | "dotted";
  fill?: boolean;
  arrows?: boolean;
  tooltip?: string;
  locked?: boolean;
  selected?: boolean;
  trackBindingId?: string;
  trackTimestamps?: string[];
  trackSegmentIndex?: number;
}

export interface WorkshopMapLine {
  id: string;
  linkTypeId: string;
  fromObjectId: string;
  fromObjectTypeId: string;
  toObjectId: string;
  toObjectTypeId: string;
  positions: [SpatialPosition, SpatialPosition];
}

export interface WorkshopVisibleMapScene {
  points: WorkshopMapPoint[];
  lines: WorkshopMapLine[];
}

export function workshopMapViewport(widget: WorkshopPlacedWidget): SpatialViewport {
  const configured = spatialPosition(widget.mapInitialLongitude, widget.mapInitialLatitude);
  return {
    center: configured ?? DEFAULT_MAP_VIEWPORT.center,
    zoom: boundedZoom(widget.mapInitialZoom ?? DEFAULT_MAP_VIEWPORT.zoom)
  };
}

export function workshopMapSpatialBounds(
  west: number,
  south: number,
  east: number,
  north: number
): SpatialBounds {
  const fullWorld = east - west >= 360;
  return {
    west: fullWorld ? -180 : normalizedLongitude(west),
    south: Math.max(-90, Math.min(90, south)),
    east: fullWorld ? 180 : normalizedLongitude(east),
    north: Math.max(-90, Math.min(90, north))
  };
}

function normalizedLongitude(value: number): number {
  const wrapped = ((value + 180) % 360 + 360) % 360 - 180;
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

export function workshopMapStyle(
  widget: WorkshopPlacedWidget,
  presentation?: WorkshopRuntimeMapPresentation,
  runtimeOrigin?: string
): StyleSpecification {
  if (presentation?.basemap === "custom_vector") {
    const tileBaseUrl = workshopMapAbsoluteBaseUrl(presentation.tileBaseUrl, runtimeOrigin);
    return tileBaseUrl ? martinMapStyle(tileBaseUrl) : emptyMapStyle();
  }
  const basemap = widget.mapBasemap ?? "osm_default";
  if (basemap === "none") return emptyMapStyle();
  if (basemap === "custom_vector") {
    const tileBaseUrl = workshopMapAbsoluteBaseUrl(widget.mapTileUrlTemplate, runtimeOrigin);
    return tileBaseUrl ? martinMapStyle(tileBaseUrl, widget.mapAttribution?.trim()) : emptyMapStyle();
  }
  if (basemap === "osm_default") {
    return runtimeOrigin ? workshopPlatformManagedMapStyle(runtimeOrigin) : emptyMapStyle();
  }

  const tileUrl = widget.mapTileUrlTemplate?.trim();
  if (!tileUrl) return emptyMapStyle();

  const attribution = widget.mapAttribution?.trim();
  return {
    version: 8,
    sources: {
      basemap: {
        type: "raster",
        tiles: [tileUrl],
        tileSize: 256,
        maxzoom: 19,
        ...(attribution ? { attribution } : {})
      }
    },
    layers: [{
      id: "basemap",
      type: "raster",
      source: "basemap",
      paint: { "raster-fade-duration": 0 }
    }]
  };
}

export function workshopPlatformManagedMapStyle(
  runtimeOrigin: string,
  theme: "light" | "dark" = "light"
): StyleSpecification {
  return martinMapStyle(
    workshopMapAbsoluteBaseUrl(platformApiPath("/api/map"), runtimeOrigin),
    undefined,
    theme
  );
}

export function workshopMapAbsoluteBaseUrl(value: string | undefined, runtimeOrigin: string | undefined): string {
  const baseUrl = value?.trim().replace(/\/+$/, "");
  if (!baseUrl || !runtimeOrigin || !baseUrl.startsWith("/")) return baseUrl ?? "";
  const origin = new URL(runtimeOrigin).origin;
  return `${origin}${baseUrl}`;
}

export function workshopMapPoint(
  record: WorkshopRuntimeObject,
  widget: WorkshopPlacedWidget,
  spatialBindings?: Record<string, WorkshopRuntimeSpatialBinding>
): WorkshopMapPoint | null {
  const binding = spatialBindings?.[record.objectTypeId];
  const longitude = propertyValue(
    record.properties,
    spatialBindings ? binding?.longitudePropertyId : widget.mapLongitudePropertyId,
    LONGITUDE_ALIASES
  );
  const latitude = propertyValue(
    record.properties,
    spatialBindings ? binding?.latitudePropertyId : widget.mapLatitudePropertyId,
    LATITUDE_ALIASES
  );
  const position = spatialPosition(longitude, latitude);
  if (!position) return null;

  const configuredLabel = propertyValue(
    record.properties,
    spatialBindings ? binding?.labelPropertyId : widget.mapLabelPropertyId,
    []
  );
  return {
    objectId: record.id,
    objectTypeId: record.objectTypeId,
    title: configuredLabel ?? record.title,
    position,
    ...(record.spatialCluster ? { clusterCount: record.spatialCluster.count } : {})
  };
}

/**
 * Parses an Ontology Geoshape value from the JSON representation used by the
 * Workshop runtime. Feature and FeatureCollection wrappers are accepted so
 * values remain portable across object APIs; invalid values are rejected
 * instead of being rendered as a fabricated point.
 */
export function workshopMapGeoJsonGeometry(value: unknown): WorkshopMapGeoJsonGeometry | null {
  let candidate = value;
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
  const record = candidate as Record<string, unknown>;
  if (record.type === "Feature") return workshopMapGeoJsonGeometry(record.geometry);
  if (record.type === "FeatureCollection") {
    const geometries = Array.isArray(record.features)
      ? record.features.flatMap((feature) => {
          const geometry = workshopMapGeoJsonGeometry(feature);
          return geometry ? [geometry] : [];
        })
      : [];
    return geometries.length ? { type: "GeometryCollection", geometries } : null;
  }
  if (record.type === "GeometryCollection") {
    const geometries = Array.isArray(record.geometries)
      ? record.geometries.flatMap((geometry) => {
          const parsed = workshopMapGeoJsonGeometry(geometry);
          return parsed ? [parsed] : [];
        })
      : [];
    return geometries.length ? { type: "GeometryCollection", geometries } : null;
  }
  if (record.type === "Point") {
    const coordinates = workshopMapGeoJsonPosition(record.coordinates);
    return coordinates ? { type: "Point", coordinates } : null;
  }
  if (record.type === "MultiPoint") {
    const coordinates = workshopMapGeoJsonPositions(record.coordinates);
    return coordinates.length ? { type: "MultiPoint", coordinates } : null;
  }
  if (record.type === "LineString") {
    const coordinates = workshopMapGeoJsonPositions(record.coordinates);
    return coordinates.length >= 2 ? { type: "LineString", coordinates } : null;
  }
  if (record.type === "MultiLineString") {
    const coordinates = workshopMapGeoJsonPositionRings(record.coordinates, 2);
    return coordinates.length ? { type: "MultiLineString", coordinates } : null;
  }
  if (record.type === "Polygon") {
    const coordinates = workshopMapGeoJsonPositionRings(record.coordinates, 4);
    return coordinates.length ? { type: "Polygon", coordinates } : null;
  }
  if (record.type === "MultiPolygon") {
    const coordinates = Array.isArray(record.coordinates)
      ? record.coordinates.flatMap((polygon) => {
          const rings = workshopMapGeoJsonPositionRings(polygon, 4);
          return rings.length ? [rings] : [];
        })
      : [];
    return coordinates.length ? { type: "MultiPolygon", coordinates } : null;
  }
  return null;
}

function workshopMapGeoJsonPosition(value: unknown): WorkshopMapGeoJsonPosition | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const longitude = Number(value[0]);
  const latitude = Number(value[1]);
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) return null;
  if (value.length >= 3) {
    const altitude = Number(value[2]);
    return Number.isFinite(altitude) ? [longitude, latitude, altitude] : null;
  }
  return [longitude, latitude];
}

function workshopMapGeoJsonPositions(value: unknown): WorkshopMapGeoJsonPosition[] {
  return Array.isArray(value) ? value.flatMap((entry) => {
    const position = workshopMapGeoJsonPosition(entry);
    return position ? [position] : [];
  }) : [];
}

function workshopMapGeoJsonPositionRings(
  value: unknown,
  minimumLength: number
): WorkshopMapGeoJsonPosition[][] {
  return Array.isArray(value) ? value.flatMap((ring) => {
    const positions = workshopMapGeoJsonPositions(ring);
    return positions.length >= minimumLength ? [positions] : [];
  }) : [];
}

export function workshopMapPoints(
  records: WorkshopRuntimeObject[],
  widget: WorkshopPlacedWidget,
  spatialBindings?: Record<string, WorkshopRuntimeSpatialBinding>
): WorkshopMapPoint[] {
  return records.flatMap((record) => {
    const point = workshopMapPoint(record, widget, spatialBindings);
    return point ? [point] : [];
  });
}

export function workshopMapLines(
  records: WorkshopRuntimeObject[],
  widget: WorkshopPlacedWidget,
  visibleLinkTypeIds?: string[],
  linkDefinitions?: WorkshopRuntimeLinkDefinition[],
  spatialBindings?: Record<string, WorkshopRuntimeSpatialBinding>
): WorkshopMapLine[] {
  const visible = visibleLinkTypeIds ? new Set(visibleLinkTypeIds) : undefined;
  const definitions = new Map((linkDefinitions ?? []).map((definition) => [definition.id, definition]));
  const scenePoints = workshopMapPoints(records, widget, spatialBindings);
  const points = new Map(scenePoints.map((point) => [`${point.objectTypeId}:${point.objectId}`, point]));
  const pointsByObjectId = new Map<string, WorkshopMapPoint[]>();
  for (const point of scenePoints) {
    pointsByObjectId.set(point.objectId, [...(pointsByObjectId.get(point.objectId) ?? []), point]);
  }
  const lines = new Map<string, WorkshopMapLine>();
  for (const record of records) {
    const from = points.get(`${record.objectTypeId}:${record.id}`);
    if (!from) continue;
    for (const [linkTypeId, targetIds] of Object.entries(record.links ?? {})) {
      if (visible && !visible.has(linkTypeId)) continue;
      const definition = definitions.get(linkTypeId);
      if (definition && definition.fromObjectTypeId !== record.objectTypeId) continue;
      for (const targetId of targetIds) {
        const to = definition
          ? points.get(`${definition.toObjectTypeId}:${targetId}`)
          : uniquePoint(pointsByObjectId.get(targetId));
        if (!to || (to.objectTypeId === record.objectTypeId && targetId === record.id)) continue;
        const fromKey = `${record.objectTypeId}:${record.id}`;
        const toKey = `${to.objectTypeId}:${targetId}`;
        const endpointKey = [fromKey, toKey].sort().join("\n");
        const id = `${linkTypeId}\n${endpointKey}`;
        if (lines.has(id)) continue;
        lines.set(id, {
          id,
          linkTypeId,
          fromObjectId: record.id,
          fromObjectTypeId: record.objectTypeId,
          toObjectId: targetId,
          toObjectTypeId: to.objectTypeId,
          positions: [from.position, to.position]
        });
      }
    }
  }
  return [...lines.values()];
}

export function workshopMapLayerColor(layerId: string): string {
  let hash = 0;
  for (const character of layerId) hash = ((hash << 5) - hash + character.charCodeAt(0)) | 0;
  return MAP_LAYER_COLORS[Math.abs(hash) % MAP_LAYER_COLORS.length] ?? MAP_LAYER_COLORS[0];
}

export function workshopVisibleMapScene(
  points: WorkshopMapPoint[],
  lines: WorkshopMapLine[],
  hiddenObjectTypeIds: ReadonlySet<string>,
  hiddenLinkTypeIds: ReadonlySet<string>
): WorkshopVisibleMapScene {
  return {
    points: points.filter((point) => !hiddenObjectTypeIds.has(point.objectTypeId)),
    lines: lines.filter((line) => !hiddenLinkTypeIds.has(line.linkTypeId)
      && !hiddenObjectTypeIds.has(line.fromObjectTypeId)
      && !hiddenObjectTypeIds.has(line.toObjectTypeId))
  };
}

function uniquePoint(points: WorkshopMapPoint[] | undefined): WorkshopMapPoint | undefined {
  return points?.length === 1 ? points[0] : undefined;
}

function propertyValue(
  properties: Record<string, string>,
  configuredPropertyId: string | undefined,
  aliases: string[]
): string | undefined {
  if (configuredPropertyId) {
    const configured = properties[configuredPropertyId];
    if (configured?.trim()) return configured.trim();
  }

  const normalized = new Map(Object.entries(properties).map(([key, value]) => [key.toLowerCase(), value]));
  for (const alias of aliases) {
    const value = normalized.get(alias);
    if (value?.trim()) return value.trim();
  }
  return undefined;
}

function boundedZoom(value: number): number {
  return Math.max(0, Math.min(24, value));
}

function emptyMapStyle(): StyleSpecification {
  return {
    version: 8,
    sources: {},
    layers: [{
      id: "background",
      type: "background",
      paint: { "background-color": "#e8f0f5" }
    }]
  };
}
