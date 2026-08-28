import type { PlatformObjectRecord } from "#shared/objects";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import type { ObjectType } from "../../../../shared/types";
import { mapObjectPoints } from "../../model/data/mapData";
import { mapObjectGeoshapes } from "../../model/data/mapGeoshapes";
import {
  objectPropertyOverlayBindingId,
  objectPropertyOverlayDocument
} from "../../model/overlays/mapObjectPropertyOverlay";
import type {
  MapOverlayDefinition,
  MapOverlaySource
} from "../../model/overlays/mapOverlays";
import { collectSavedObjectSetItems } from "../../model/resource/savedObjectSetPagination";
import {
  loadMapOntologyCatalog,
  loadMapNumericPropertyDomain
} from "../services/mapService";
import {
  loadMapResource,
  loadMapResourceFiles,
  loadMapResourceFileText,
  loadMapSavedObjectSetPage
} from "../services/mapResourceService";
import {
  loadAllMapFilteredObjectRecords,
  queryMapObjectRecordPage
} from "../services/mapObjectRecordService";
import { measureMapPerformance } from "../services/mapPerformance";

const MAX_GEOJSON_FILE_BYTES = 10 * 1024 * 1024;
const MAX_SAVED_OBJECT_SET_RECORDS = 5_000;

export function resolveMapObjectOverlay(
  definition: MapOverlayDefinition,
  signal?: AbortSignal
): Promise<MapOverlayDefinition> {
  return measureMapPerformance(
    "overlay_content",
    { operation: "resolve", sourceType: definition.source.type },
    () => resolveMapObjectOverlayContent(definition, signal)
  );
}

async function resolveMapObjectOverlayContent(
  definition: MapOverlayDefinition,
  signal?: AbortSignal
): Promise<MapOverlayDefinition> {
  if (definition.source.type === "project-file") {
    return resolveProjectFileOverlay(definition, signal);
  }
  if (definition.source.type === "saved-object-set") {
    return resolveSavedObjectSetOverlay(definition, signal);
  }
  if (definition.source.type === "object-properties") {
    return resolveObjectPropertyOverlay(definition, signal);
  }
  if (definition.source.type !== "object") return definition;
  const source = definition.source;
  const catalog = await loadMapOntologyCatalog(
    { projectId: definition.projectId },
    signal
  );
  const objectType = catalog.canonicalObjectTypes.find(
    (candidate) => candidate.id === source.objectTypeId
  );
  if (!objectType || !hasGeometryBinding(objectType, source)) {
    throw new Error("The configured Ontology spatial binding is unavailable");
  }
  const response = await queryMapObjectRecordPage(
    source.objectTypeId,
    { projectId: definition.projectId },
    source.filterExpression,
    { limit: 500, signal }
  );
  if (response.page.nextCursor !== null) {
    throw new Error("The object layer exceeds the governed 500-object preview limit");
  }
  return {
    ...definition,
    objectSelection: {
      bindingId: source.geometryBindingId,
      objectTypeId: source.objectTypeId,
      records: response.items
    },
    source: {
      type: "geojson",
      data: objectOverlayFeatureCollection(response.items, objectType, source)
    }
  };
}

async function resolveObjectPropertyOverlay(
  definition: MapOverlayDefinition,
  signal?: AbortSignal
): Promise<MapOverlayDefinition> {
  if (definition.source.type !== "object-properties") return definition;
  const source = definition.source;
  const catalog = await loadMapOntologyCatalog(
    { projectId: definition.projectId },
    signal
  );
  const objectType = catalog.canonicalObjectTypes.find(
    (candidate) => candidate.id === source.objectTypeId
  );
  if (!objectType || !hasObjectPropertyBindings(objectType, source)) {
    throw new Error("The configured Ontology object properties are unavailable");
  }
  const records = await loadAllMapFilteredObjectRecords(
    source.objectTypeId,
    { projectId: definition.projectId },
    source.filterExpression,
    signal
  );
  if (records.length > MAX_SAVED_OBJECT_SET_RECORDS) {
    throw new Error("Object-property map layers are limited to 5,000 objects");
  }
  const domainEntries = await Promise.all([
    source.colorPropertyId,
    source.sizePropertyId,
    source.heatmapPropertyId
  ].filter((propertyId): propertyId is string => Boolean(propertyId))
    .filter((propertyId, index, values) => values.indexOf(propertyId) === index)
    .map(async (propertyId) => [
      propertyId,
      await loadMapNumericPropertyDomain(
        source.objectTypeId,
        propertyId,
        { projectId: definition.projectId },
        source.filterExpression,
        signal
      )
    ] as const));
  const domains = new Map(domainEntries);
  return {
    ...definition,
    objectSelection: {
      bindingId: objectPropertyOverlayBindingId(source),
      objectTypeId: source.objectTypeId,
      records
    },
    source: {
      type: "mapbox",
      document: objectPropertyOverlayDocument(records, source, {
        color: source.colorPropertyId ? domains.get(source.colorPropertyId) ?? null : null,
        size: source.sizePropertyId ? domains.get(source.sizePropertyId) ?? null : null,
        heatmap: source.heatmapPropertyId
          ? domains.get(source.heatmapPropertyId) ?? null
          : null
      })
    }
  };
}

async function resolveProjectFileOverlay(
  definition: MapOverlayDefinition,
  signal?: AbortSignal
): Promise<MapOverlayDefinition> {
  if (definition.source.type !== "project-file") return definition;
  const source = definition.source;
  if (source.projectId !== definition.projectId) {
    throw new Error("Map layer file reference is outside the current project");
  }
  const [resourceResponse, fileResponse] = await Promise.all([
    loadMapResource(source.projectId, source.resourceId, signal),
    loadMapResourceFiles(source.projectId, source.resourceId, signal)
  ]);
  if (resourceResponse.resource.status === "archived") {
    throw new Error("The configured GeoJSON resource is archived");
  }
  const file = fileResponse.items.find((candidate) => candidate.fileId === source.fileId);
  if (!file || file.fileName !== source.fileName) {
    throw new Error("The configured GeoJSON file is unavailable or changed");
  }
  if (file.sizeBytes > MAX_GEOJSON_FILE_BYTES) {
    throw new Error("GeoJSON files are limited to 10 MB for interactive map layers");
  }
  const text = await loadMapResourceFileText(
    source.projectId,
    source.resourceId,
    source.fileId,
    signal
  );
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("The configured project file is not valid JSON");
  }
  if (!isGeoJson(data)) {
    throw new Error("The configured project file is not valid GeoJSON");
  }
  return {
    ...definition,
    source: { type: "geojson", data }
  };
}

async function resolveSavedObjectSetOverlay(
  definition: MapOverlayDefinition,
  signal?: AbortSignal
): Promise<MapOverlayDefinition> {
  if (definition.source.type !== "saved-object-set") return definition;
  const source = definition.source;
  const catalog = await loadMapOntologyCatalog(
    { projectId: definition.projectId },
    signal
  );
  const objectType = catalog.canonicalObjectTypes.find(
    (candidate) => candidate.id === source.objectTypeId
  );
  if (!objectType || !hasGeometryBinding(objectType, source)) {
    throw new Error("The Saved ObjectSet spatial binding is unavailable");
  }
  const records = await collectSavedObjectSetItems({
    context: "Saved ObjectSet map layer",
    expectedObjectTypeId: source.objectTypeId,
    itemKey: (record: PlatformObjectRecord) => `${record.objectTypeId}\u0000${record.objectId}`,
    items: (response) => response.records,
    loadPage: (cursor, activeSignal) => loadMapSavedObjectSetPage(
      definition.projectId,
      source.objectSetId,
      cursor,
      activeSignal
    ),
    maxItems: MAX_SAVED_OBJECT_SET_RECORDS,
    signal
  });
  return {
    ...definition,
    objectSelection: {
      bindingId: source.geometryBindingId,
      objectTypeId: source.objectTypeId,
      records
    },
    source: {
      type: "geojson",
      data: objectOverlayFeatureCollection(records, objectType, {
        type: "object",
        objectTypeId: source.objectTypeId,
        geometryBindingId: source.geometryBindingId,
        geometryType: source.geometryType
      })
    }
  };
}

export function objectOverlayFeatureCollection(
  records: readonly PlatformObjectRecord[],
  objectType: ObjectType,
  source: Extract<MapOverlaySource, { type: "object" }>
): Record<string, unknown> {
  const properties = (record: PlatformObjectRecord) => ({
    ...record.properties,
    bindingId: source.geometryBindingId,
    mapOverlayObject: true,
    objectId: record.objectId,
    objectTypeId: record.objectTypeId,
    displayName: record.displayName?.trim() || record.objectId
  });
  const features = source.geometryType === "point"
    ? records.flatMap((record) => mapObjectPoints([record], objectType)
      .filter((point) => point.bindingId === source.geometryBindingId)
      .map((point) => ({
        type: "Feature",
        id: point.id,
        properties: properties(record),
        geometry: {
          type: "Point",
          coordinates: [point.longitude, point.latitude]
        }
      })))
    : records.flatMap((record) => mapObjectGeoshapes(
      [record],
      objectType,
      source.geometryBindingId
    ).map((shape) => ({
      type: "Feature",
      id: shape.id,
      properties: properties(record),
      geometry: shape.geometry
    })));
  return { type: "FeatureCollection", features };
}

function hasGeometryBinding(
  objectType: ObjectType,
  source: Extract<MapOverlaySource, { type: "object" | "saved-object-set" }>
): boolean {
  return source.geometryType === "point"
    ? (objectType.spatial?.pointBindings ?? []).some(
      (binding) => binding.bindingId === source.geometryBindingId
    )
    : (objectType.spatial?.shapeBindings ?? []).some(
      (binding) => binding.bindingId === source.geometryBindingId
    );
}

function hasObjectPropertyBindings(
  objectType: ObjectType,
  source: Extract<MapOverlaySource, { type: "object-properties" }>
): boolean {
  const properties = new Map(
    objectType.properties.map((property) => [property.id, property])
  );
  const numericPropertyIds = [
    source.longitudePropertyId,
    source.latitudePropertyId,
    source.colorPropertyId,
    source.sizePropertyId,
    source.heatmapPropertyId,
    source.directionPropertyId
  ].filter((propertyId): propertyId is string => Boolean(propertyId));
  return numericPropertyIds.every(
    (propertyId) => ontologyPropertyTypeIsNumeric(
      properties.get(propertyId)?.type ?? ""
    )
  ) && (!source.labelPropertyId || properties.has(source.labelPropertyId));
}

function isGeoJson(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  if (candidate.type === "FeatureCollection") return Array.isArray(candidate.features);
  if (candidate.type === "Feature") {
    return Boolean(candidate.geometry && typeof candidate.geometry === "object");
  }
  return (
    typeof candidate.type === "string"
    && ["Point", "MultiPoint", "LineString", "MultiLineString", "Polygon", "MultiPolygon"]
      .includes(candidate.type)
    && Array.isArray(candidate.coordinates)
  );
}
