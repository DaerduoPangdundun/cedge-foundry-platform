import type {
  PlatformObjectFilterExpression,
  PlatformObjectSpatialPointBinding,
  PlatformObjectSpatialPointFilterTerm,
  PlatformObjectSpatialShapeBinding,
  PlatformObjectSpatialShapeFilterTerm,
  PlatformObjectSpatialTrackBinding,
  PlatformObjectSpatialTrackFilterTerm
} from "#shared/objects";
import type { SpatialFilterGeometry } from "#shared/spatial";
import type { ObjectType } from "../../../../shared/types";
import { isWgs84MapSpatialReference } from "../data/mapSpatialBindings";
import { mapDrawingGeometry, type MapDrawing } from "../tools/mapTools";

export type MapDistanceUnit = "meters" | "kilometers" | "nauticalMiles";
export type MapSpatialPredicate = "intersects" | "withinDistance";

export type MapSpatialQuery = {
  predicate: MapSpatialPredicate;
  distance: number;
  unit: MapDistanceUnit;
};

export const defaultMapSpatialQuery: MapSpatialQuery = {
  predicate: "intersects",
  distance: 1,
  unit: "kilometers"
};

export function mapDistanceToKilometers(value: number, unit: MapDistanceUnit): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  if (unit === "meters") return value / 1000;
  if (unit === "nauticalMiles") return value * 1.852;
  return value;
}

export function mapSpatialSearchFilterExpression(
  objectType: ObjectType,
  drawing: MapDrawing,
  query: MapSpatialQuery,
  bindingIds?: ReadonlySet<string>
): PlatformObjectFilterExpression {
  return mapSpatialGeometrySearchFilterExpression(
    objectType,
    mapDrawingGeometry(drawing) as SpatialFilterGeometry,
    query,
    bindingIds
  );
}

export function mapSpatialGeometrySearchFilterExpression(
  objectType: ObjectType,
  geometry: SpatialFilterGeometry,
  query: MapSpatialQuery,
  bindingIds?: ReadonlySet<string>,
  kinds: ReadonlySet<"point" | "shape" | "track"> = new Set(["point", "shape", "track"])
): PlatformObjectFilterExpression {
  const pointBindings = kinds.has("point") ? (objectType.spatial?.pointBindings ?? []).filter(
    (binding) => (
      isWgs84MapSpatialReference(binding.spatialReference)
      && (!bindingIds || bindingIds.has(binding.bindingId))
    )
  ) : [];
  const shapeBindings = kinds.has("shape") ? (objectType.spatial?.shapeBindings ?? []).filter(
    (binding) => (
      isWgs84MapSpatialReference(binding.spatialReference)
      && (!bindingIds || bindingIds.has(binding.bindingId))
    )
  ) : [];
  const trackBindings = kinds.has("track") ? (objectType.spatial?.trackBindings ?? []).filter(
    (binding) => (
      isWgs84MapSpatialReference(binding.spatialReference)
      && (!bindingIds || bindingIds.has(binding.bindingId))
    )
  ) : [];
  if (!pointBindings.length && !shapeBindings.length && !trackBindings.length) {
    throw new Error(`Object type '${objectType.id}' has no published WGS84 spatial binding`);
  }
  if (pointBindings.length + shapeBindings.length + trackBindings.length > 20) {
    throw new Error(`Object type '${objectType.id}' exceeds the system spatial binding limit`);
  }
  const distanceMeters = mapDistanceToKilometers(query.distance, query.unit) * 1000;
  const clauses: PlatformObjectFilterExpression[] = [
    ...pointBindings.map((binding) =>
      bindPointGeometry(binding, geometry, query.predicate, distanceMeters)
    ),
    ...shapeBindings.map((binding) =>
      bindShapeGeometry(binding, geometry, query.predicate, distanceMeters)
    ),
    ...trackBindings.map((binding) =>
      bindTrackGeometry(binding, geometry, query.predicate, distanceMeters)
    )
  ];
  return clauses.length === 1
    ? clauses[0]!
    : { kind: "group", operator: "or", clauses };
}

function bindTrackGeometry(
  binding: PlatformObjectSpatialTrackBinding,
  geometry: SpatialFilterGeometry,
  predicate: MapSpatialPredicate,
  distanceMeters: number
): PlatformObjectSpatialTrackFilterTerm {
  const base = {
    kind: "spatial_track" as const,
    latitudeTimeSeriesPropertyId: binding.latitudeTimeSeriesPropertyId,
    longitudeTimeSeriesPropertyId: binding.longitudeTimeSeriesPropertyId,
    geometry
  };
  return predicate === "intersects"
    ? { ...base, operator: "intersects_geometry" }
    : { ...base, operator: "within_geometry_distance", distanceMeters };
}

function bindPointGeometry(
  binding: PlatformObjectSpatialPointBinding,
  geometry: SpatialFilterGeometry,
  predicate: MapSpatialPredicate,
  distanceMeters: number
): PlatformObjectSpatialPointFilterTerm {
  const base = {
    kind: "spatial_point" as const,
    longitudePropertyId: binding.longitudePropertyId,
    latitudePropertyId: binding.latitudePropertyId,
    geometry
  };
  return predicate === "intersects"
    ? { ...base, operator: "intersects_geometry" }
    : { ...base, operator: "within_geometry_distance", distanceMeters };
}

function bindShapeGeometry(
  binding: PlatformObjectSpatialShapeBinding,
  geometry: SpatialFilterGeometry,
  predicate: MapSpatialPredicate,
  distanceMeters: number
): PlatformObjectSpatialShapeFilterTerm {
  const base = {
    kind: "spatial_shape" as const,
    propertyId: binding.propertyId,
    geometry
  };
  return predicate === "intersects"
    ? { ...base, operator: "intersects_geometry" }
    : { ...base, operator: "within_geometry_distance", distanceMeters };
}
