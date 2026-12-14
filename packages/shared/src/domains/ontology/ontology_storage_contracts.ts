export type OntologyObjectTypeId = string;
export type OntologyObjectCategory = string;
export type OntologyDataSourceKind = string;
export type LocalizedText = string | { default: string; translations?: Record<string, string> };
export type OntologyObjectBackingMode = "dataset" | "restricted_view" | "streaming";
export type OntologyObjectStorageVersion = "osv2";
export type OntologyTypeDisplayVisibility = "prominent" | "normal" | "hidden";
export type OntologyTypeDevelopmentStatus = "active" | "experimental" | "deprecated" | "example";
export type OntologyObjectTypeDevelopmentStatus = "promoted" | OntologyTypeDevelopmentStatus;

export interface PlatformOntologyDatasetDataSourceBinding {
  dataSourceId: string;
  projectId: string;
  resourceId: string;
}

export const ONTOLOGY_PROJECT_DATASET_SOURCE_PREFIX = "dataset:";

export function ontologyProjectDatasetDataSourceId(projectId: string, resourceId: string): string {
  return `${ONTOLOGY_PROJECT_DATASET_SOURCE_PREFIX}${encodeURIComponent(projectId)}:${encodeURIComponent(resourceId)}`;
}

export function parseOntologyProjectDatasetDataSourceId(
  dataSourceId: string
): PlatformOntologyDatasetDataSourceBinding | null {
  const trimmedDataSourceId = dataSourceId.trim();
  const parts = trimmedDataSourceId.split(":");
  if (parts.length !== 3 || parts[0] !== "dataset") return null;
  try {
    const projectId = decodeURIComponent(parts[1]);
    const resourceId = decodeURIComponent(parts[2]);
    if (!projectId || !resourceId) return null;
    return { dataSourceId: trimmedDataSourceId, projectId, resourceId };
  } catch {
    return null;
  }
}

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
