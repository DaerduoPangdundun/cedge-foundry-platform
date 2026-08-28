import {
  MAP_LAYER_RESOURCE_TYPE,
  type PlatformProjectResourceRecord
} from "#shared/projects";
import {
  isPlatformObjectFilterExpression,
  type PlatformObjectFilterExpression,
  type PlatformObjectRecord
} from "#shared/objects";

export const MAP_OVERLAY_RESOURCE_TYPE = MAP_LAYER_RESOURCE_TYPE;
export const MAP_OVERLAY_SCHEMA_VERSION = 1;

export type MapOverlaySource =
  | {
      type: "geojson";
      data: string | Record<string, unknown>;
    }
  | {
      type: "vector";
      tiles: string[];
      minZoom: number;
      maxZoom: number;
    }
  | {
      type: "raster";
      tiles: string[];
      tileSize: 256 | 512;
      minZoom: number;
      maxZoom: number;
    }
  | {
      type: "object";
      objectTypeId: string;
      geometryBindingId: string;
      geometryType: "point" | "shape";
      filterExpression?: PlatformObjectFilterExpression;
    }
  | {
      type: "object-properties";
      objectTypeId: string;
      longitudePropertyId: string;
      latitudePropertyId: string;
      labelPropertyId?: string;
      colorPropertyId?: string;
      sizePropertyId?: string;
      heatmapPropertyId?: string;
      directionPropertyId?: string;
      filterExpression?: PlatformObjectFilterExpression;
    }
  | {
      type: "saved-object-set";
      objectSetId: string;
      objectTypeId: string;
      geometryBindingId: string;
      geometryType: "point" | "shape";
    }
  | {
      type: "project-file";
      projectId: string;
      resourceId: string;
      fileId: string;
      fileName: string;
    }
  | {
      type: "mapbox";
      document: MapboxStyleFragment;
    };

export type MapboxStyleFragment = {
  sources: Record<string, Record<string, unknown>>;
  layers: Array<Record<string, unknown> & {
    id: string;
    type: "circle" | "line" | "fill" | "raster" | "heatmap" | "symbol";
    source?: string;
  }>;
};

export type MapOverlayDisplay =
  | {
      id: string;
      type: "circle";
      color: string;
      radius: number;
      opacity: number;
      sourceLayer?: string;
      minZoom: number;
      maxZoom: number;
    }
  | {
      id: string;
      type: "line";
      color: string;
      width: number;
      opacity: number;
      sourceLayer?: string;
      minZoom: number;
      maxZoom: number;
    }
  | {
      id: string;
      type: "fill";
      color: string;
      opacity: number;
      sourceLayer?: string;
      minZoom: number;
      maxZoom: number;
    }
  | {
      id: string;
      type: "raster";
      opacity: number;
      sampling: "linear" | "nearest";
      minZoom: number;
      maxZoom: number;
    };

export type MapOverlayConfiguration = {
  source: MapOverlaySource;
  displays: MapOverlayDisplay[];
};

export type MapOverlayDefinition = {
  projectId: string;
  resourceId: string;
  name: string;
  tags: string[];
  discovery?: {
    createdBy: string;
    path?: string;
  };
  source: MapOverlaySource;
  displays: MapOverlayDisplay[];
  objectSelection?: {
    bindingId: string;
    objectTypeId: string;
    records: PlatformObjectRecord[];
  };
};

export type MapOverlayState = MapOverlayDefinition & {
  visible: boolean;
  opacity: number;
};

export function mapOverlayFromResource(
  resource: PlatformProjectResourceRecord
): MapOverlayDefinition | null {
  if (
    resource.resourceType !== MAP_OVERLAY_RESOURCE_TYPE
    || resource.status !== "active"
  ) return null;
  const candidate = resource.metadata?.mapLayer;
  if (!isRecord(candidate) || candidate.schemaVersion !== MAP_OVERLAY_SCHEMA_VERSION) {
    return null;
  }
  const configuration = parseMapOverlayConfiguration(candidate);
  if (!configuration) return null;
  const path = resourcePath(resource.metadata?.path);
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    name: resource.name,
    tags: resource.tags,
    discovery: {
      createdBy: resource.createdBy,
      ...(path ? { path } : {})
    },
    ...configuration
  };
}

function resourcePath(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function parseMapOverlayConfiguration(
  candidate: unknown
): MapOverlayConfiguration | null {
  if (!isRecord(candidate) || candidate.schemaVersion !== MAP_OVERLAY_SCHEMA_VERSION) {
    return null;
  }
  const source = parseSource(candidate.source);
  if (!source || !Array.isArray(candidate.displays)) return null;
  if (source.type === "mapbox" || source.type === "object-properties") {
    return candidate.displays.length === 0 ? { source, displays: [] } : null;
  }
  const displays = candidate.displays.flatMap((display) => {
    const parsed = parseDisplay(display, source.type);
    return parsed ? [parsed] : [];
  });
  return displays.length && displays.length === candidate.displays.length
    ? { source, displays }
    : null;
}

export function mapOverlayState(
  definition: MapOverlayDefinition,
  persisted?: { visible?: boolean; opacity?: number }
): MapOverlayState {
  return {
    ...definition,
    visible: persisted?.visible !== false,
    opacity: boundedNumber(persisted?.opacity, 0, 1, 1)
  };
}

function parseSource(value: unknown): MapOverlaySource | null {
  if (!isRecord(value) || typeof value.type !== "string") return null;
  if (value.type === "geojson") {
    if (typeof value.data === "string") {
      const url = safeOverlayUrl(value.data);
      return url ? { type: "geojson", data: url } : null;
    }
    return validGeoJson(value.data)
      ? { type: "geojson", data: value.data }
      : null;
  }
  if (value.type === "object") {
    const objectTypeId = cleanText(value.objectTypeId);
    const geometryBindingId = cleanText(value.geometryBindingId);
    if (
      !objectTypeId
      || !geometryBindingId
      || (value.geometryType !== "point" && value.geometryType !== "shape")
      || (
        value.filterExpression !== undefined
        && !isPlatformObjectFilterExpression(value.filterExpression)
      )
    ) return null;
    return {
      type: "object",
      objectTypeId,
      geometryBindingId,
      geometryType: value.geometryType,
      ...(value.filterExpression
        ? { filterExpression: value.filterExpression }
        : {})
    };
  }
  if (value.type === "object-properties") {
    const objectTypeId = cleanText(value.objectTypeId);
    const longitudePropertyId = cleanText(value.longitudePropertyId);
    const latitudePropertyId = cleanText(value.latitudePropertyId);
    if (
      !objectTypeId
      || !longitudePropertyId
      || !latitudePropertyId
      || (
        value.filterExpression !== undefined
        && !isPlatformObjectFilterExpression(value.filterExpression)
      )
    ) return null;
    const optionalProperty = (propertyId: unknown) => cleanText(propertyId) ?? undefined;
    return {
      type: "object-properties",
      objectTypeId,
      longitudePropertyId,
      latitudePropertyId,
      ...(optionalProperty(value.labelPropertyId)
        ? { labelPropertyId: optionalProperty(value.labelPropertyId) }
        : {}),
      ...(optionalProperty(value.colorPropertyId)
        ? { colorPropertyId: optionalProperty(value.colorPropertyId) }
        : {}),
      ...(optionalProperty(value.sizePropertyId)
        ? { sizePropertyId: optionalProperty(value.sizePropertyId) }
        : {}),
      ...(optionalProperty(value.heatmapPropertyId)
        ? { heatmapPropertyId: optionalProperty(value.heatmapPropertyId) }
        : {}),
      ...(optionalProperty(value.directionPropertyId)
        ? { directionPropertyId: optionalProperty(value.directionPropertyId) }
        : {}),
      ...(value.filterExpression ? { filterExpression: value.filterExpression } : {})
    };
  }
  if (value.type === "saved-object-set") {
    const objectSetId = cleanText(value.objectSetId);
    const objectTypeId = cleanText(value.objectTypeId);
    const geometryBindingId = cleanText(value.geometryBindingId);
    if (
      !objectSetId
      || !objectTypeId
      || !geometryBindingId
      || (value.geometryType !== "point" && value.geometryType !== "shape")
    ) return null;
    return {
      type: "saved-object-set",
      objectSetId,
      objectTypeId,
      geometryBindingId,
      geometryType: value.geometryType
    };
  }
  if (value.type === "project-file") {
    const projectId = cleanText(value.projectId);
    const resourceId = cleanText(value.resourceId);
    const fileId = cleanText(value.fileId);
    const fileName = cleanText(value.fileName);
    if (
      !projectId
      || !resourceId
      || !fileId
      || !fileName
      || !isGeoJsonFileName(fileName)
    ) return null;
    return { type: "project-file", projectId, resourceId, fileId, fileName };
  }
  if (value.type === "mapbox") {
    const document = parseMapboxStyleFragment(value.document);
    return document ? { type: "mapbox", document } : null;
  }
  if (
    (value.type !== "raster" && value.type !== "vector")
    || !Array.isArray(value.tiles)
  ) return null;
  const tiles = value.tiles.flatMap((tile) => {
    const url = safeOverlayUrl(tile);
    return url ? [url] : [];
  });
  if (!tiles.length || tiles.length !== value.tiles.length) return null;
  const zoom = {
    minZoom: boundedNumber(value.minZoom, 0, 24, 0),
    maxZoom: boundedNumber(value.maxZoom, 0, 24, 22)
  };
  return value.type === "vector" ? {
    type: "vector",
    tiles,
    ...zoom
  } : {
    type: "raster",
    tiles,
    tileSize: value.tileSize === 512 ? 512 : 256,
    ...zoom
  };
}

function parseDisplay(
  value: unknown,
  sourceType: MapOverlaySource["type"]
): MapOverlayDisplay | null {
  if (!isRecord(value)) return null;
  const id = cleanId(value.id);
  const opacity = boundedNumber(value.opacity, 0, 1, 1);
  const minZoom = boundedNumber(value.minZoom, 0, 24, 0);
  const maxZoom = boundedNumber(value.maxZoom, minZoom, 24, 24);
  if (!id || typeof value.type !== "string") return null;
  if (value.type === "raster") {
    return sourceType === "raster" ? {
      id,
      type: value.type,
      opacity,
      sampling: value.sampling === "nearest" ? "nearest" : "linear",
      minZoom,
      maxZoom
    } : null;
  }
  if (sourceType === "raster" || sourceType === "mapbox") return null;
  const sourceLayer = cleanText(value.sourceLayer);
  if (sourceType === "vector" && !sourceLayer) return null;
  const shared = {
    opacity,
    ...(sourceLayer ? { sourceLayer } : {}),
    minZoom,
    maxZoom
  };
  const color = validColor(value.color) ? value.color : "#2d72d2";
  if (value.type === "circle") {
    return {
      id,
      type: value.type,
      color,
      radius: boundedNumber(value.radius, 1, 40, 6),
      ...shared
    };
  }
  if (value.type === "line") {
    return {
      id,
      type: value.type,
      color,
      width: boundedNumber(value.width, 1, 20, 2),
      ...shared
    };
  }
  return value.type === "fill"
    ? { id, type: value.type, color, ...shared }
    : null;
}

function parseMapboxStyleFragment(value: unknown): MapboxStyleFragment | null {
  if (!isRecord(value) || !isRecord(value.sources) || !Array.isArray(value.layers)) {
    return null;
  }
  const sources = Object.entries(value.sources).flatMap(([id, source]) => {
    const parsed = parseMapboxSource(source);
    return id.trim() && parsed ? [[id, parsed] as const] : [];
  });
  if (
    sources.length !== Object.keys(value.sources).length
    || new Set(sources.map(([id]) => id)).size !== sources.length
  ) return null;
  const sourceIds = new Set(sources.map(([id]) => id));
  const layers = value.layers.flatMap((layer) => {
    const parsed = parseMapboxLayer(layer, sourceIds);
    return parsed ? [parsed] : [];
  });
  if (
    !layers.length
    || layers.length !== value.layers.length
    || new Set(layers.map((layer) => layer.id)).size !== layers.length
  ) return null;
  return { sources: Object.fromEntries(sources), layers };
}

function parseMapboxSource(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value) || typeof value.type !== "string") return null;
  if (value.type === "geojson") {
    const data = typeof value.data === "string"
      ? safeOverlayUrl(value.data)
      : validGeoJson(value.data) ? value.data : null;
    return data ? { type: "geojson", data } : null;
  }
  if (
    (value.type !== "vector" && value.type !== "raster")
    || !Array.isArray(value.tiles)
  ) return null;
  const tiles = value.tiles.flatMap((tile) => {
    const url = safeOverlayUrl(tile);
    return url ? [url] : [];
  });
  if (!tiles.length || tiles.length !== value.tiles.length) return null;
  return {
    type: value.type,
    tiles,
    ...(value.type === "raster"
      ? { tileSize: value.tileSize === 512 ? 512 : 256 }
      : {}),
    minzoom: boundedNumber(value.minzoom, 0, 24, 0),
    maxzoom: boundedNumber(value.maxzoom, 0, 24, 22)
  };
}

function parseMapboxLayer(
  value: unknown,
  sourceIds: ReadonlySet<string>
): MapboxStyleFragment["layers"][number] | null {
  if (!isRecord(value)) return null;
  const id = cleanText(value.id);
  const supportedTypes = ["circle", "line", "fill", "raster", "heatmap", "symbol"] as const;
  const type = supportedTypes.find((candidate) => candidate === value.type);
  const source = cleanText(value.source);
  if (!id || !type || !source || !sourceIds.has(source)) return null;
  const normalized = safeJsonRecord(value);
  if (!normalized) return null;
  return {
    ...normalized,
    id,
    type,
    source,
    ...(cleanText(value["source-layer"])
      ? { "source-layer": cleanText(value["source-layer"])! }
      : {}),
    minzoom: boundedNumber(value.minzoom, 0, 24, 0),
    maxzoom: boundedNumber(value.maxzoom, 0, 24, 24)
  };
}

function safeJsonRecord(value: unknown): Record<string, unknown> | null {
  try {
    const serialized = JSON.stringify(value);
    if (serialized.length > 500_000) return null;
    const parsed = JSON.parse(serialized) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isGeoJsonFileName(value: string): boolean {
  return /\.(geojson|json)$/i.test(value.trim());
}

function safeOverlayUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const url = value.trim();
  if (url.startsWith("/api/")) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:") return parsed.toString();
    if (
      parsed.protocol === "http:"
      && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    ) return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

function validGeoJson(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value) || typeof value.type !== "string") return false;
  if (value.type === "FeatureCollection") return Array.isArray(value.features);
  if (value.type === "Feature") return isRecord(value.geometry);
  return ["Point", "MultiPoint", "LineString", "MultiLineString", "Polygon", "MultiPolygon"]
    .includes(value.type) && Array.isArray(value.coordinates);
}

function cleanId(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const cleaned = value.trim().replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || null;
}

function cleanText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function validColor(value: unknown): value is string {
  return typeof value === "string"
    && (/^#[0-9a-f]{6}$/i.test(value) || /^rgba?\([^)]+\)$/i.test(value));
}

function boundedNumber(
  value: unknown,
  minimum: number,
  maximum: number,
  fallback: number
): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(maximum, Math.max(minimum, value))
    : fallback;
}

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
