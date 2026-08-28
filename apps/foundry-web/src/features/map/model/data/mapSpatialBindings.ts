import type { SpatialReference } from "#shared/spatial";

export function isWgs84MapSpatialReference(
  spatialReference: SpatialReference | undefined
): boolean {
  return !spatialReference
    || (
      spatialReference.srid === 4326
      && (
        !spatialReference.axisOrder
        || spatialReference.axisOrder === "longitude_latitude"
      )
    );
}
