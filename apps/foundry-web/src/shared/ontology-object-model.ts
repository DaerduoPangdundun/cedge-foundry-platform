import type { ObjectType } from "./types";

export function objectTypeProperties(objectType: ObjectType): string[] {
  const configured = objectType.keyProperties?.length
    ? objectType.keyProperties
    : objectType.properties?.filter((property) => property.required).map((property) => property.id);
  return configured?.length ? configured : [objectType.primaryKey].filter((item): item is string => Boolean(item));
}

export function objectTypePropertyIds(objectType: ObjectType): string[] {
  const configured = objectType.properties?.map((property) => property.id).filter(Boolean);
  return configured?.length ? configured : objectTypeProperties(objectType);
}
