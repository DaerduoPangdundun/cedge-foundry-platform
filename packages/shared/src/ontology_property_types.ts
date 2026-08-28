export const ontologyCanonicalPropertyTypes = [
  "string",
  "integer",
  "short",
  "date",
  "timestamp",
  "boolean",
  "byte",
  "long",
  "float",
  "double",
  "decimal",
  "vector",
  "array",
  "struct",
  "media_reference",
  "time_series",
  "geotemporal_series",
  "attachment",
  "geopoint",
  "geoshape",
  "marking",
  "cipher"
] as const;

export const ontologyLegacyPropertyTypes = [
  "number",
  "datetime",
  "enum",
  "object"
] as const;

export type OntologyCanonicalPropertyType = (typeof ontologyCanonicalPropertyTypes)[number];
export type OntologyLegacyPropertyType = (typeof ontologyLegacyPropertyTypes)[number];
export type OntologyPropertyType = OntologyCanonicalPropertyType | OntologyLegacyPropertyType;
export type OntologyArrayItemType = Exclude<OntologyPropertyType, "array" | "vector" | "time_series">;

export const ontologySupportedPropertyTypes: readonly OntologyPropertyType[] = [
  ...ontologyCanonicalPropertyTypes,
  ...ontologyLegacyPropertyTypes
];

// Read paths can still identify legacy persisted definitions so that operators
// can migrate them, but every create/edit/import surface must use this list.
export const ontologyWritablePropertyTypes: readonly OntologyCanonicalPropertyType[] = ontologyCanonicalPropertyTypes;
