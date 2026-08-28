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

const OSM_ATTRIBUTION = "© OpenStreetMap contributors";

export const WORKSHOP_MAP_ZOOM_DURATION_MS = 120;
export const WORKSHOP_MAP_WHEEL_ZOOM_DURATION_MS = 70;
export const WORKSHOP_MAP_TRACKPAD_ZOOM_RATE = 1 / 50;
export const WORKSHOP_MAP_WHEEL_ZOOM_RATE = 1 / 120;
export const WORKSHOP_MAP_TILE_CACHE_ZOOM_LEVELS = 8;
export const WORKSHOP_MARTIN_STYLE_REVISION = "20260724-3";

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

function martinMapStyle(
  tileBaseUrl: string,
  configuredAttribution?: string,
  theme: "light" | "dark" = "light"
): StyleSpecification {
  const attribution = configuredAttribution || OSM_ATTRIBUTION;
  const vectorSource = (table: string) => ({
    type: "vector" as const,
    tiles: [`${tileBaseUrl}/${table}/{z}/{x}/{y}?v=${WORKSHOP_MARTIN_STYLE_REVISION}`],
    minzoom: 0,
    maxzoom: 19,
    attribution
  });
  const style: StyleSpecification = {
    version: 8,
    glyphs: `${tileBaseUrl}/font/{fontstack}/{range}`,
    sources: {
      osm_land: vectorSource("gotham_osm_land"),
      osm_polygons: vectorSource("gotham_osm_polygon"),
      osm_lines: vectorSource("gotham_osm_lines"),
      osm_roads: vectorSource("gotham_osm_roads"),
      osm_points: vectorSource("gotham_osm_places")
    },
    layers: [
      {
        id: "regional-background",
        type: "background",
        paint: { "background-color": "#aad3df" }
      },
      {
        id: "regional-land",
        type: "fill",
        source: "osm_land",
        "source-layer": "gotham_osm_land",
        paint: { "fill-color": "#f2efe9", "fill-opacity": 1 }
      },
      {
        id: "regional-landuse",
        type: "fill",
        source: "osm_polygons",
        "source-layer": "gotham_osm_polygon",
        filter: [
          "all",
          ["any", ["has", "landuse"], ["has", "leisure"], ["has", "amenity"]],
          ["any", ["!", ["has", "boundary"]], ["!=", ["get", "boundary"], "protected_area"]],
          ["any", ["!", ["has", "maritime"]], ["!=", ["get", "maritime"], "yes"]]
        ],
        paint: {
          "fill-color": [
            "match", ["get", "landuse"],
            ["forest", "wood"], "#add19e",
            ["grass", "meadow", "recreation_ground"], "#cdebb0",
            ["industrial", "commercial", "retail"], "#ded7d2",
            ["residential"], "#ebe7e2",
            "#e8f5e9"
          ],
          "fill-opacity": 0.88
        }
      },
      {
        id: "regional-protected-area",
        type: "line",
        source: "osm_polygons",
        "source-layer": "gotham_osm_polygon",
        minzoom: 6,
        filter: [
          "==", ["get", "boundary"], "protected_area"
        ],
        layout: {
          "line-cap": "butt",
          "line-join": "round"
        },
        paint: {
          "line-color": "#4d9bb3",
          "line-opacity": 0.55,
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.65, 12, 1.25, 16, 1.8],
          "line-dasharray": [3, 3]
        }
      },
      {
        id: "regional-water",
        type: "fill",
        source: "osm_polygons",
        "source-layer": "gotham_osm_polygon",
        filter: ["any", ["==", ["get", "natural"], "water"], ["==", ["get", "waterway"], "riverbank"]],
        paint: { "fill-color": "#aad3df", "fill-opacity": 1 }
      },
      {
        id: "regional-buildings",
        type: "fill",
        source: "osm_polygons",
        "source-layer": "gotham_osm_polygon",
        minzoom: 12,
        filter: ["has", "building"],
        paint: {
          "fill-color": "#d9d0c9",
          "fill-outline-color": "#bfb3a8",
          "fill-opacity": 0.86
        }
      },
      {
        id: "regional-waterways",
        type: "line",
        source: "osm_lines",
        "source-layer": "gotham_osm_lines",
        filter: ["has", "waterway"],
        paint: {
          "line-color": "#aad3df",
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1, 12, 2, 16, 4]
        }
      },
      {
        id: "regional-coastline",
        type: "line",
        source: "osm_lines",
        "source-layer": "gotham_osm_lines",
        filter: ["==", ["get", "natural"], "coastline"],
        paint: {
          "line-color": "#a37da1",
          "line-opacity": 0.76,
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.65, 15, 1.35]
        }
      },
      {
        id: "regional-administrative-border",
        type: "line",
        source: "osm_lines",
        "source-layer": "gotham_osm_lines",
        filter: [
          "all",
          ["==", ["get", "boundary"], "administrative"],
          ["any",
            ["==", ["get", "admin_level"], "2"],
            ["==", ["get", "admin_level"], "3"],
            ["==", ["get", "admin_level"], "4"]
          ]
        ],
        layout: {
          "line-cap": "butt",
          "line-join": "round"
        },
        paint: {
          "line-color": "#a37da1",
          "line-opacity": 0.84,
          "line-width": ["interpolate", ["linear"], ["zoom"], 5, 1.2, 10, 2.2, 15, 3],
          "line-dasharray": [8, 5]
        }
      },
      {
        id: "regional-local-border",
        type: "line",
        source: "osm_lines",
        "source-layer": "gotham_osm_lines",
        minzoom: 8,
        filter: [
          "all",
          ["==", ["get", "boundary"], "administrative"],
          ["any", ["==", ["get", "admin_level"], "5"], ["==", ["get", "admin_level"], "6"]]
        ],
        layout: {
          "line-cap": "butt",
          "line-join": "round"
        },
        paint: {
          "line-color": "#b79ab5",
          "line-opacity": 0.58,
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.4, 15, 0.95],
          "line-dasharray": [5, 4]
        }
      },
      {
        id: "regional-railways",
        type: "line",
        source: "osm_lines",
        "source-layer": "gotham_osm_lines",
        minzoom: 9,
        filter: ["has", "railway"],
        paint: {
          "line-color": "#858585",
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.5, 15, 1.5],
          "line-dasharray": [2, 2]
        }
      },
      {
        id: "regional-airport-surfaces",
        type: "line",
        source: "osm_lines",
        "source-layer": "gotham_osm_lines",
        minzoom: 10,
        filter: ["has", "aeroway"],
        paint: {
          "line-color": "#aaa6a2",
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.2, 15, 5]
        }
      },
      {
        id: "regional-roads-casing",
        type: "line",
        source: "osm_roads",
        "source-layer": "gotham_osm_roads",
        minzoom: 6,
        paint: {
          "line-color": "#c8bdb5",
          "line-opacity": 0.72,
          "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.7, 12, 3.8, 17, 9.5]
        }
      },
      {
        id: "regional-roads",
        type: "line",
        source: "osm_roads",
        "source-layer": "gotham_osm_roads",
        minzoom: 6,
        paint: {
          "line-color": [
            "match", ["get", "highway"],
            "motorway", "#e892a2",
            "trunk", "#f9b29c",
            "primary", "#fcd6a4",
            ["secondary", "tertiary"], "#fff2bf",
            "#ffffff"
          ],
          "line-width": [
            "interpolate", ["linear"], ["zoom"],
            6, ["match", ["get", "highway"], "motorway", 1, "trunk", 0.8, "primary", 0.6, 0.3],
            10, ["match", ["get", "highway"], "motorway", 3, "trunk", 2.5, "primary", 2, 1],
            15, ["match", ["get", "highway"], "motorway", 8, "trunk", 7, "primary", 6, 3]
          ]
        }
      },
      {
        id: "regional-worship-pois",
        type: "circle",
        source: "osm_points",
        "source-layer": "gotham_osm_places",
        minzoom: 15,
        filter: ["==", ["get", "amenity"], "place_of_worship"],
        paint: {
          "circle-color": "#734a08",
          "circle-radius": 5,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5
        }
      },
      {
        id: "regional-restaurant-pois",
        type: "circle",
        source: "osm_points",
        "source-layer": "gotham_osm_places",
        minzoom: 15,
        filter: ["==", ["get", "amenity"], "restaurant"],
        paint: {
          "circle-color": "#ac39ac",
          "circle-radius": 4,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1
        }
      },
      {
        id: "regional-school-pois",
        type: "circle",
        source: "osm_points",
        "source-layer": "gotham_osm_places",
        minzoom: 15,
        filter: ["==", ["get", "amenity"], "school"],
        paint: {
          "circle-color": "#39ac39",
          "circle-radius": 4.5,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1
        }
      },
      {
        id: "regional-area-labels",
        type: "symbol",
        source: "osm_polygons",
        "source-layer": "gotham_osm_polygon",
        minzoom: 12,
        filter: [
          "all",
          ["has", "name"],
          ["any", ["has", "landuse"], ["has", "leisure"], ["has", "natural"]]
        ],
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans SC Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 12, 10, 14, 11, 17, 12.5],
          "text-max-width": 8
        },
        paint: {
          "text-color": "#4b4b4b",
          "text-halo-color": "rgba(255, 255, 255, 0.94)",
          "text-halo-width": 1,
          "text-halo-blur": 0.15
        }
      },
      {
        id: "regional-road-labels",
        type: "symbol",
        source: "osm_roads",
        "source-layer": "gotham_osm_roads",
        minzoom: 11,
        filter: ["any", ["has", "name"], ["has", "ref"]],
        layout: {
          "symbol-placement": "line",
          "text-field": ["coalesce", ["get", "name"], ["get", "ref"]],
          "text-font": ["Noto Sans SC Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 11, 9, 13, 10, 15, 11, 17, 12],
          "symbol-spacing": 520,
          "text-rotation-alignment": "map"
        },
        paint: {
          "text-color": "#555555",
          "text-halo-color": "rgba(255, 255, 255, 0.96)",
          "text-halo-width": 1.15,
          "text-halo-blur": 0.15
        }
      },
      {
        id: "regional-place-labels",
        type: "symbol",
        source: "osm_points",
        "source-layer": "gotham_osm_places",
        minzoom: 8,
        filter: ["has", "place"],
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans SC Regular"],
          "text-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            11,
            ["match", ["get", "place"], "country", 15, "state", 14, "city", 15, "town", 14, "suburb", 10.5, "village", 10, "quarter", 9, 9],
            12,
            ["match", ["get", "place"], "country", 15, "state", 15, "city", 15, "town", 14, "suburb", 11, "village", 10, "quarter", 9, 9],
            13,
            ["match", ["get", "place"], "country", 15, "state", 15, "city", 15, "town", 14, "suburb", 12, "village", 11, "quarter", 10, 10],
            14,
            ["match", ["get", "place"], "country", 15, "state", 15, "city", 15, "town", 15, "suburb", 14, "village", 13, "quarter", 11, 11],
            16,
            ["match", ["get", "place"], "country", 15, "state", 15, "city", 15, "town", 15, "suburb", 15, "village", 15, "quarter", 14, 12]
          ],
          "text-offset": [0, 0],
          "text-anchor": "center",
          "text-max-width": 9
        },
        paint: {
          "text-color": "#222222",
          "text-halo-color": "rgba(255, 255, 255, 0.98)",
          "text-halo-width": 1.25,
          "text-halo-blur": 0.15
        }
      },
      {
        id: "regional-feature-labels",
        type: "symbol",
        source: "osm_points",
        "source-layer": "gotham_osm_places",
        minzoom: 14,
        filter: ["!", ["has", "place"]],
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans SC Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10, 17, 12.5],
          "text-offset": [0, 0.8],
          "text-anchor": "top",
          "text-max-width": 8
        },
        paint: {
          "text-color": "#4d4d4d",
          "text-halo-color": "rgba(255, 255, 255, 0.96)",
          "text-halo-width": 1,
          "text-halo-blur": 0.15
        }
      }
    ]
  };
  return theme === "dark" ? darkMartinMapStyle(style) : style;
}

const MARTIN_DARK_COLOR_MAP = new Map<string, string>([
  ["#aad3df", "#172633"],
  ["#f2efe9", "#202a32"],
  ["#add19e", "#294437"],
  ["#cdebb0", "#31483a"],
  ["#ded7d2", "#3a3d40"],
  ["#ebe7e2", "#30383e"],
  ["#e8f5e9", "#26353a"],
  ["#4d9bb3", "#58a9bd"],
  ["#d9d0c9", "#38434b"],
  ["#bfb3a8", "#4a555d"],
  ["#a37da1", "#a98baa"],
  ["#b79ab5", "#8f7b91"],
  ["#858585", "#77828a"],
  ["#aaa6a2", "#69757e"],
  ["#c8bdb5", "#293139"],
  ["#e892a2", "#a66572"],
  ["#f9b29c", "#b67868"],
  ["#fcd6a4", "#b28d60"],
  ["#fff2bf", "#9b8f69"],
  ["#ffffff", "#66727b"],
  ["#734a08", "#c58a32"],
  ["#ac39ac", "#bd68bd"],
  ["#39ac39", "#63b963"],
  ["#4b4b4b", "#d0d8df"],
  ["#555555", "#d7dfe6"],
  ["#222222", "#e6ebef"],
  ["#4d4d4d", "#d5dde4"],
  ["rgba(255, 255, 255, 0.94)", "rgba(14, 20, 26, 0.94)"],
  ["rgba(255, 255, 255, 0.96)", "rgba(14, 20, 26, 0.96)"],
  ["rgba(255, 255, 255, 0.98)", "rgba(14, 20, 26, 0.98)"]
]);

function darkMartinMapStyle(style: StyleSpecification): StyleSpecification {
  return replaceMartinStyleColors(style) as StyleSpecification;
}

function replaceMartinStyleColors(value: unknown): unknown {
  if (typeof value === "string") return MARTIN_DARK_COLOR_MAP.get(value) ?? value;
  if (Array.isArray(value)) return value.map(replaceMartinStyleColors);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, replaceMartinStyleColors(child)])
  );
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
