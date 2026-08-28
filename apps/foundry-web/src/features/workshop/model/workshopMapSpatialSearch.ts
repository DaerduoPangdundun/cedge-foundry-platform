import type {
  PlatformObjectFilterExpression,
  PlatformObjectRecord
} from "#shared/objects";
import type { SpatialFilterGeometry } from "#shared/spatial";
import type { WorkshopMapGeometryDisplay } from "#shared/workshop";
import type { ObjectType } from "../../../shared/types";
import { isWgs84MapSpatialReference } from "../../map/model/data/mapSpatialBindings";
import {
  mapSpatialGeometrySearchFilterExpression,
  type MapSpatialQuery
} from "../../map/model/add/mapSpatialSearch";
import type { MapDrawing } from "../../map/model/tools/mapTools";
import type { WorkshopLocalMapLayerRuntime } from "./localMapRuntime";
import type {
  WorkshopMapDrawnShape,
  WorkshopMapShapeGeometry
} from "./localMapDrawing";
import { workshopRuntimeObjectFromPlatformRecord } from "./workshopObjectRuntime";

export function workshopMapSpatialSearchFilterExpression(
  objectType: ObjectType,
  shape: WorkshopMapDrawnShape,
  query: MapSpatialQuery,
  kinds?: ReadonlySet<"point" | "shape" | "track">
): PlatformObjectFilterExpression {
  const geometries = workshopMapSpatialFilterGeometries(shape.geometry);
  if (!geometries.length) throw new Error("Selected Shape has no searchable geometry");
  const clauses = geometries.map((geometry) => (
    mapSpatialGeometrySearchFilterExpression(objectType, geometry, query, undefined, kinds)
  ));
  return clauses.length === 1
    ? clauses[0]!
    : { kind: "group", operator: "or", clauses };
}

export function workshopMapSpatialSearchDrawing(
  shape: WorkshopMapDrawnShape
): MapDrawing {
  const geometry = workshopMapSpatialFilterGeometries(shape.geometry)[0];
  const coordinates = geometry?.type === "Point"
    ? [geometry.coordinates]
    : geometry?.type === "LineString"
      ? [...geometry.coordinates]
      : geometry?.coordinates[0]?.slice(0, -1) ?? [];
  return { id: shape.id, shape: shape.kind, coordinates: coordinates as MapDrawing["coordinates"] };
}

export function workshopMapSpatialSearchLayer(
  objectType: ObjectType,
  records: readonly PlatformObjectRecord[],
  name: string,
  color: string
): WorkshopLocalMapLayerRuntime {
  const id = `workshop-spatial-search:${objectType.id}`;
  return {
    id,
    name,
    objectTypeId: objectType.id,
    inputObjectSetVariableId: id,
    visible: true,
    locked: false,
    legendVisible: true,
    color,
    records: records.map(workshopRuntimeObjectFromPlatformRecord),
    selectedObjectIds: new Set(),
    displays: workshopMapSpatialSearchDisplays(objectType, id, color),
    tileMembership: "unavailable"
  };
}

export function workshopMapSearchAroundLayer(
  objectType: ObjectType,
  records: readonly PlatformObjectRecord[],
  color: string
): WorkshopLocalMapLayerRuntime {
  const id = `workshop-search-around:${objectType.id}`;
  return {
    ...workshopMapSpatialSearchLayer(objectType, records, objectType.id, color),
    id,
    name: objectType.id,
    inputObjectSetVariableId: id,
    displays: workshopMapSpatialSearchDisplays(objectType, id, color)
  };
}

export function workshopMapSearchAroundLayers(
  catalogObjectTypes: readonly ObjectType[],
  records: readonly PlatformObjectRecord[],
  colorForObjectType: (objectTypeId: string) => string
): WorkshopLocalMapLayerRuntime[] {
  const recordsByObjectType = new Map<string, PlatformObjectRecord[]>();
  for (const record of records) {
    const current = recordsByObjectType.get(record.objectTypeId) ?? [];
    current.push(record);
    recordsByObjectType.set(record.objectTypeId, current);
  }
  return [...recordsByObjectType.entries()].flatMap(([objectTypeId, objectRecords]) => {
    const objectType = catalogObjectTypes.find((candidate) => candidate.id === objectTypeId);
    return objectType
      ? [workshopMapSearchAroundLayer(objectType, objectRecords, colorForObjectType(objectTypeId))]
      : [];
  });
}

export function workshopMapMergeSpatialSearchLayer(
  layers: readonly WorkshopLocalMapLayerRuntime[],
  added: WorkshopLocalMapLayerRuntime
): WorkshopLocalMapLayerRuntime[] {
  const existing = layers.find((layer) => layer.id === added.id);
  if (!existing) return [...layers, added];
  const records = new Map(
    [...existing.records, ...added.records].map((record) => [
      `${record.objectTypeId}\n${record.id}`,
      record
    ])
  );
  return layers.map((layer) => layer.id === added.id
    ? { ...layer, records: [...records.values()] }
    : layer);
}

function workshopMapSpatialFilterGeometries(
  geometry: WorkshopMapShapeGeometry
): SpatialFilterGeometry[] {
  if (geometry.type === "GeometryCollection") {
    return geometry.geometries.flatMap(workshopMapSpatialFilterGeometries);
  }
  return [geometry as SpatialFilterGeometry];
}

function workshopMapSpatialSearchDisplays(
  objectType: ObjectType,
  layerId: string,
  color: string
): WorkshopMapGeometryDisplay[] {
  const points = (objectType.spatial?.pointBindings ?? [])
    .filter((binding) => isWgs84MapSpatialReference(binding.spatialReference))
    .map((binding, index): WorkshopMapGeometryDisplay => ({
      id: `${layerId}:point:${binding.bindingId || index}`,
      kind: "point",
      geometrySource: { type: "geopoint", bindingId: binding.bindingId },
      color,
      loadingMethod: "object"
    }));
  const shapes = (objectType.spatial?.shapeBindings ?? [])
    .filter((binding) => isWgs84MapSpatialReference(binding.spatialReference))
    .map((binding, index): WorkshopMapGeometryDisplay => ({
      id: `${layerId}:shape:${binding.bindingId || index}`,
      kind: "geoshape",
      geometrySource: { type: "geoshape", bindingId: binding.bindingId },
      color,
      loadingMethod: "object"
    }));
  const tracks = (objectType.spatial?.trackBindings ?? [])
    .filter((binding) => isWgs84MapSpatialReference(binding.spatialReference))
    .flatMap((binding, index): WorkshopMapGeometryDisplay[] => ([{
      id: `${layerId}:track-line:${binding.bindingId || index}`,
      kind: "track-line",
      geometrySource: { type: "track", bindingId: binding.bindingId },
      color,
      size: 3,
      loadingMethod: "object"
    }, {
      id: `${layerId}:track-breadcrumb:${binding.bindingId || index}`,
      kind: "track-breadcrumb",
      geometrySource: { type: "track", bindingId: binding.bindingId },
      color,
      size: 10,
      loadingMethod: "object"
    }]));
  return [...points, ...shapes, ...tracks];
}
