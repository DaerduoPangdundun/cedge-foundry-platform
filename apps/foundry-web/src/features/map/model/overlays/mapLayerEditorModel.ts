import type { PlatformProjectResourceRecord } from "#shared/projects";
import {
  MAP_OVERLAY_RESOURCE_TYPE,
  MAP_OVERLAY_SCHEMA_VERSION,
  parseMapOverlayConfiguration,
  type MapOverlayConfiguration,
  type MapOverlayDisplay
} from "./mapOverlays";

export type MapLayerEditorSourceType =
  | "geojson"
  | "vector"
  | "raster"
  | "object"
  | "object-properties"
  | "saved-object-set"
  | "project-file"
  | "mapbox";

export type MapLayerEditorDisplayDraft = {
  id: string;
  type: MapOverlayDisplay["type"];
  color: string;
  radius: number;
  width: number;
  opacity: number;
  sourceLayer: string;
  sampling: "linear" | "nearest";
  minZoom: number;
  maxZoom: number;
};

export type MapLayerEditorDraft = {
  sourceType: MapLayerEditorSourceType;
  sourceUrl: string;
  inlineGeoJson: string;
  useInlineGeoJson: boolean;
  tileSize: 256 | 512;
  minZoom: number;
  maxZoom: number;
  objectTypeId: string;
  objectBindingId: string;
  objectGeometryType: "point" | "shape";
  objectFilterJson: string;
  longitudePropertyId: string;
  latitudePropertyId: string;
  labelPropertyId: string;
  colorPropertyId: string;
  sizePropertyId: string;
  heatmapPropertyId: string;
  directionPropertyId: string;
  savedObjectSetId: string;
  projectFileProjectId: string;
  projectFileResourceId: string;
  projectFileId: string;
  projectFileName: string;
  mapboxJson: string;
  displays: MapLayerEditorDisplayDraft[];
};

export type MapLayerEditorBinding = {
  projectId: string;
  resourceId: string;
};

export type MapLayerEditorValidationError =
  | "sourceRequired"
  | "invalidGeoJson"
  | "displayRequired"
  | "sourceLayerRequired"
  | "objectBindingRequired"
  | "coordinatePropertiesRequired"
  | "savedObjectSetRequired"
  | "projectFileRequired"
  | "invalidFilter"
  | "invalidMapboxJson"
  | "invalidConfiguration";

export type MapLayerEditorValidation = {
  configuration: MapOverlayConfiguration | null;
  errors: MapLayerEditorValidationError[];
};

export function defaultMapLayerEditorDraft(): MapLayerEditorDraft {
  return {
    sourceType: "geojson",
    sourceUrl: "",
    inlineGeoJson: '{\n  "type": "FeatureCollection",\n  "features": []\n}',
    useInlineGeoJson: false,
    tileSize: 256,
    minZoom: 0,
    maxZoom: 22,
    objectTypeId: "",
    objectBindingId: "",
    objectGeometryType: "point",
    objectFilterJson: "",
    longitudePropertyId: "",
    latitudePropertyId: "",
    labelPropertyId: "",
    colorPropertyId: "",
    sizePropertyId: "",
    heatmapPropertyId: "",
    directionPropertyId: "",
    savedObjectSetId: "",
    projectFileProjectId: "",
    projectFileResourceId: "",
    projectFileId: "",
    projectFileName: "",
    mapboxJson: '{\n  "sources": {},\n  "layers": []\n}',
    displays: [defaultMapLayerDisplay("circle", 0)]
  };
}

export function defaultMapLayerDisplay(
  type: MapOverlayDisplay["type"],
  index: number
): MapLayerEditorDisplayDraft {
  return {
    id: `${type}-${index + 1}`,
    type,
    color: "#2d72d2",
    radius: 6,
    width: 2,
    opacity: 1,
    sourceLayer: "",
    sampling: "linear",
    minZoom: 0,
    maxZoom: 24
  };
}

export function mapLayerEditorDraftFromResource(
  resource: PlatformProjectResourceRecord
): MapLayerEditorDraft {
  const configuration = parseMapOverlayConfiguration(resource.metadata?.mapLayer);
  if (!configuration) return defaultMapLayerEditorDraft();
  const source = configuration.source;
  return {
    sourceType: source.type,
    sourceUrl: source.type === "geojson"
      ? typeof source.data === "string" ? source.data : ""
      : source.type === "vector" || source.type === "raster"
        ? source.tiles[0] ?? ""
        : "",
    inlineGeoJson: source.type === "geojson" && typeof source.data !== "string"
      ? JSON.stringify(source.data, null, 2)
      : defaultMapLayerEditorDraft().inlineGeoJson,
    useInlineGeoJson: source.type === "geojson" && typeof source.data !== "string",
    tileSize: source.type === "raster" ? source.tileSize : 256,
    minZoom: source.type === "vector" || source.type === "raster" ? source.minZoom : 0,
    maxZoom: source.type === "vector" || source.type === "raster" ? source.maxZoom : 22,
    objectTypeId: source.type === "object"
      || source.type === "object-properties"
      || source.type === "saved-object-set"
      ? source.objectTypeId
      : "",
    objectBindingId: source.type === "object" || source.type === "saved-object-set"
      ? source.geometryBindingId
      : "",
    objectGeometryType: source.type === "object" || source.type === "saved-object-set"
      ? source.geometryType
      : "point",
    objectFilterJson: source.type === "object" && source.filterExpression
      ? JSON.stringify(source.filterExpression, null, 2)
      : source.type === "object-properties" && source.filterExpression
        ? JSON.stringify(source.filterExpression, null, 2)
      : "",
    longitudePropertyId: source.type === "object-properties"
      ? source.longitudePropertyId
      : "",
    latitudePropertyId: source.type === "object-properties"
      ? source.latitudePropertyId
      : "",
    labelPropertyId: source.type === "object-properties"
      ? source.labelPropertyId ?? ""
      : "",
    colorPropertyId: source.type === "object-properties"
      ? source.colorPropertyId ?? ""
      : "",
    sizePropertyId: source.type === "object-properties"
      ? source.sizePropertyId ?? ""
      : "",
    heatmapPropertyId: source.type === "object-properties"
      ? source.heatmapPropertyId ?? ""
      : "",
    directionPropertyId: source.type === "object-properties"
      ? source.directionPropertyId ?? ""
      : "",
    savedObjectSetId: source.type === "saved-object-set" ? source.objectSetId : "",
    projectFileProjectId: source.type === "project-file" ? source.projectId : "",
    projectFileResourceId: source.type === "project-file" ? source.resourceId : "",
    projectFileId: source.type === "project-file" ? source.fileId : "",
    projectFileName: source.type === "project-file" ? source.fileName : "",
    mapboxJson: source.type === "mapbox"
      ? JSON.stringify(source.document, null, 2)
      : defaultMapLayerEditorDraft().mapboxJson,
    displays: configuration.displays.map((display) => ({
      id: display.id,
      type: display.type,
      color: display.type === "raster" ? "#2d72d2" : display.color,
      radius: display.type === "circle" ? display.radius : 6,
      width: display.type === "line" ? display.width : 2,
      opacity: display.opacity,
      sourceLayer: display.type === "raster" ? "" : display.sourceLayer ?? "",
      sampling: display.type === "raster" ? display.sampling : "linear",
      minZoom: display.minZoom,
      maxZoom: display.maxZoom
    }))
  };
}

export function validateMapLayerEditorDraft(
  draft: MapLayerEditorDraft
): MapLayerEditorValidation {
  const errors: MapLayerEditorValidationError[] = [];
  let source: unknown;
  if (draft.sourceType === "mapbox") {
    try {
      source = { type: "mapbox", document: JSON.parse(draft.mapboxJson) };
    } catch {
      errors.push("invalidMapboxJson");
    }
  } else if (draft.sourceType === "project-file") {
    if (
      !draft.projectFileProjectId.trim()
      || !draft.projectFileResourceId.trim()
      || !draft.projectFileId.trim()
      || !draft.projectFileName.trim()
    ) {
      errors.push("projectFileRequired");
    } else {
      source = {
        type: "project-file",
        projectId: draft.projectFileProjectId.trim(),
        resourceId: draft.projectFileResourceId.trim(),
        fileId: draft.projectFileId.trim(),
        fileName: draft.projectFileName.trim()
      };
    }
  } else if (draft.sourceType === "saved-object-set") {
    if (!draft.savedObjectSetId.trim()) errors.push("savedObjectSetRequired");
    if (!draft.objectTypeId.trim() || !draft.objectBindingId.trim()) {
      errors.push("objectBindingRequired");
    }
    source = {
      type: "saved-object-set",
      objectSetId: draft.savedObjectSetId.trim(),
      objectTypeId: draft.objectTypeId.trim(),
      geometryBindingId: draft.objectBindingId.trim(),
      geometryType: draft.objectGeometryType
    };
  } else if (draft.sourceType === "object-properties") {
    if (
      !draft.objectTypeId.trim()
      || !draft.longitudePropertyId.trim()
      || !draft.latitudePropertyId.trim()
    ) {
      errors.push("coordinatePropertiesRequired");
    } else {
      let filterExpression: unknown;
      if (draft.objectFilterJson.trim()) {
        try {
          filterExpression = JSON.parse(draft.objectFilterJson);
        } catch {
          errors.push("invalidFilter");
        }
      }
      source = {
        type: "object-properties",
        objectTypeId: draft.objectTypeId.trim(),
        longitudePropertyId: draft.longitudePropertyId.trim(),
        latitudePropertyId: draft.latitudePropertyId.trim(),
        ...(draft.labelPropertyId.trim()
          ? { labelPropertyId: draft.labelPropertyId.trim() }
          : {}),
        ...(draft.colorPropertyId.trim()
          ? { colorPropertyId: draft.colorPropertyId.trim() }
          : {}),
        ...(draft.sizePropertyId.trim()
          ? { sizePropertyId: draft.sizePropertyId.trim() }
          : {}),
        ...(draft.heatmapPropertyId.trim()
          ? { heatmapPropertyId: draft.heatmapPropertyId.trim() }
          : {}),
        ...(draft.directionPropertyId.trim()
          ? { directionPropertyId: draft.directionPropertyId.trim() }
          : {}),
        ...(filterExpression ? { filterExpression } : {})
      };
    }
  } else if (draft.sourceType === "object") {
    if (!draft.objectTypeId.trim() || !draft.objectBindingId.trim()) {
      errors.push("objectBindingRequired");
    } else {
      let filterExpression: unknown;
      if (draft.objectFilterJson.trim()) {
        try {
          filterExpression = JSON.parse(draft.objectFilterJson);
        } catch {
          errors.push("invalidFilter");
        }
      }
      source = {
        type: "object",
        objectTypeId: draft.objectTypeId.trim(),
        geometryBindingId: draft.objectBindingId.trim(),
        geometryType: draft.objectGeometryType,
        ...(filterExpression ? { filterExpression } : {})
      };
    }
  } else if (draft.sourceType === "geojson") {
    if (draft.useInlineGeoJson) {
      try {
        source = { type: "geojson", data: JSON.parse(draft.inlineGeoJson) };
      } catch {
        errors.push("invalidGeoJson");
      }
    } else if (draft.sourceUrl.trim()) {
      source = { type: "geojson", data: draft.sourceUrl.trim() };
    } else {
      errors.push("sourceRequired");
    }
  } else if (draft.sourceUrl.trim()) {
    source = {
      type: draft.sourceType,
      tiles: [draft.sourceUrl.trim()],
      ...(draft.sourceType === "raster" ? { tileSize: draft.tileSize } : {}),
      minZoom: draft.minZoom,
      maxZoom: draft.maxZoom
    };
  } else {
    errors.push("sourceRequired");
  }
  if (
    draft.sourceType !== "mapbox"
    && draft.sourceType !== "object-properties"
    && !draft.displays.length
  ) {
    errors.push("displayRequired");
  }
  if (
    draft.sourceType === "vector"
    && draft.displays.some((display) => !display.sourceLayer.trim())
  ) {
    errors.push("sourceLayerRequired");
  }
  if (errors.length) return { configuration: null, errors };
  const candidate = {
    schemaVersion: MAP_OVERLAY_SCHEMA_VERSION,
    source,
    displays: draft.sourceType === "mapbox" || draft.sourceType === "object-properties"
      ? []
      : draft.displays.map((display) => (
      display.type === "raster" ? {
        id: display.id,
        type: display.type,
        opacity: display.opacity,
        sampling: display.sampling,
        minZoom: display.minZoom,
        maxZoom: display.maxZoom
      } : {
        id: display.id,
        type: display.type,
        color: display.color,
        opacity: display.opacity,
        ...(display.type === "circle" ? { radius: display.radius } : {}),
        ...(display.type === "line" ? { width: display.width } : {}),
        ...(draft.sourceType === "vector"
          ? { sourceLayer: display.sourceLayer.trim() }
          : {}),
        minZoom: display.minZoom,
        maxZoom: display.maxZoom
      }
    ))
  };
  const configuration = parseMapOverlayConfiguration(candidate);
  return configuration
    ? { configuration, errors: [] }
    : { configuration: null, errors: ["invalidConfiguration"] };
}

export function mapLayerResourceMetadata(
  resource: PlatformProjectResourceRecord,
  configuration: MapOverlayConfiguration
): Record<string, unknown> {
  return {
    ...(resource.metadata ?? {}),
    source: "map-layer-editor",
    mapLayer: {
      schemaVersion: MAP_OVERLAY_SCHEMA_VERSION,
      ...configuration
    }
  };
}

export function mapLayerEditorBinding(
  selection: unknown,
  search: string
): MapLayerEditorBinding | null {
  const query = new URLSearchParams(search);
  if (query.get("resourceType") === MAP_OVERLAY_RESOURCE_TYPE) {
    const projectId = cleanText(query.get("projectId"));
    const resourceId = cleanText(query.get("resourceId"));
    if (projectId && resourceId) return { projectId, resourceId };
  }
  const selectionRecord = isRecord(selection) ? selection : {};
  const payload = isRecord(selectionRecord.payload) ? selectionRecord.payload : {};
  const resource = isRecord(payload.resource) ? payload.resource : {};
  const resourceType = cleanText(payload.resourceType) ?? cleanText(resource.resourceType);
  const projectId = cleanText(payload.projectId) ?? cleanText(resource.projectId);
  const resourceId = cleanText(payload.resourceId) ?? cleanText(resource.resourceId);
  return resourceType === MAP_OVERLAY_RESOURCE_TYPE && projectId && resourceId
    ? { projectId, resourceId }
    : null;
}

export function mapLayerEditorUrl(
  currentHref: string,
  binding: MapLayerEditorBinding,
  returnHref?: string
): string {
  const url = new URL(currentHref);
  url.searchParams.set("section", "map");
  url.searchParams.set("projectId", binding.projectId);
  url.searchParams.set("resourceId", binding.resourceId);
  url.searchParams.set("resourceType", MAP_OVERLAY_RESOURCE_TYPE);
  if (returnHref) {
    const returnUrl = new URL(returnHref, url);
    if (returnUrl.origin === url.origin && returnUrl.pathname === url.pathname) {
      url.searchParams.set(
        "mapLayerReturn",
        `${returnUrl.pathname}?${returnUrl.searchParams.toString()}${returnUrl.hash}`
      );
    }
  }
  return `${url.pathname}?${url.searchParams.toString()}${url.hash}`;
}

export function mapLayerEditorReturnUrl(currentHref: string): string | null {
  const current = new URL(currentHref);
  const candidate = current.searchParams.get("mapLayerReturn");
  if (!candidate) return null;
  const returnUrl = new URL(candidate, current);
  return returnUrl.origin === current.origin && returnUrl.pathname === current.pathname
    ? `${returnUrl.pathname}?${returnUrl.searchParams.toString()}${returnUrl.hash}`
    : null;
}

function cleanText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
