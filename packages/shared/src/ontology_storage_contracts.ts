export type OntologyObjectTypeId = string;
export type OntologyObjectCategory = string;
export type OntologyDataSourceKind = string;
export type LocalizedText = string | { default: string; translations?: Record<string, string> };
export type OntologyObjectBackingMode = "dataset" | "restricted_view" | "streaming";
export type OntologyObjectStorageVersion = "osv2";
export type OntologyTypeDevelopmentStatus = "active" | "experimental" | "deprecated" | "example";
export type OntologyObjectTypeDevelopmentStatus = "promoted" | OntologyTypeDevelopmentStatus;

export const ontologyStructFieldTypes = [
  "boolean",
  "byte",
  "date",
  "decimal",
  "double",
  "float",
  "geopoint",
  "integer",
  "long",
  "short",
  "string",
  "timestamp"
] as const;

export type OntologyStructFieldType = (typeof ontologyStructFieldTypes)[number];

export interface OntologyStructFieldDefinition {
  id: string;
  apiName: string;
  rid?: string;
  label: LocalizedText;
  description?: LocalizedText;
  type: OntologyStructFieldType;
  sourceField?: string;
  sharedPropertyId?: string;
  mainField?: boolean;
}
