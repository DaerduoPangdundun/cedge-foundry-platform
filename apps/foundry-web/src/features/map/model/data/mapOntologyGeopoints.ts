import type { ObjectType } from "../../../../shared/types";

export type MapOntologyGeopointBinding = {
  bindingId: string;
  propertyId: string;
};

export function mapOntologyGeopointBindings(objectType: ObjectType): MapOntologyGeopointBinding[] {
  return (objectType.properties ?? [])
    .filter((property) => property.type.trim().toLowerCase() === "geopoint")
    .map((property) => ({
      bindingId: mapOntologyGeopointBindingId(property.id),
      propertyId: property.id
    }));
}

export function mapOntologyGeopointBindingId(propertyId: string): string {
  return `ontology-geopoint:${propertyId}`;
}

/** Ontology GeoPoint values use the official latitude,longitude string order. */
export function mapOntologyGeopointPosition(value: unknown): [longitude: number, latitude: number] | null {
  if (typeof value !== "string") return null;
  const coordinates = value.split(",").map((item) => item.trim());
  if (coordinates.length !== 2) return null;
  const latitude = Number(coordinates[0]);
  const longitude = Number(coordinates[1]);
  if (
    !Number.isFinite(latitude)
    || !Number.isFinite(longitude)
    || latitude < -90
    || latitude > 90
    || longitude < -180
    || longitude > 180
  ) return null;
  return [longitude, latitude];
}
