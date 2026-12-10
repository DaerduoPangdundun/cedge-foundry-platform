import { ontologyPropertyPrimaryKeyEligibility } from "#shared/ontology";
import type {
  CreateObjectTypeProperty,
  DataSource,
  PlatformProjectResourceRecord,
  ProjectResourceBinding
} from "../../../../shared/types";
import type { DatasetPreviewColumn, DatasetPreviewColumnType, DatasetPreviewTable } from "../../domain/datasetPreviewModel";

export type DatasetObjectCreateRequest = {
  kind: "objectType";
  source: "datasetPreview";
  title: string;
  datasource: DataSource;
  properties: CreateObjectTypeProperty[];
  primaryKey?: string;
  titleProperty?: string;
  description: string;
  projectId: string;
  resourceId: string;
  resourceName: string;
  projectBinding: ProjectResourceBinding;
  columns: DatasetPreviewColumn[];
};

export function buildDatasetObjectCreateRequest({
  columnCount,
  fileCount,
  location,
  resource,
  sizeLabel,
  table
}: {
  columnCount: number;
  fileCount: number;
  location: string;
  resource: PlatformProjectResourceRecord;
  sizeLabel: string;
  table: DatasetPreviewTable;
}): DatasetObjectCreateRequest {
  const title = datasetTitleFromName(resource.name);
  const properties = datasetPropertiesFromColumns(table.columns);
  const primaryKey = pickPrimaryKey(properties);
  const titleProperty = pickTitleProperty(properties, primaryKey);
  const datasourceId = `dataset:${resource.projectId}:${resource.resourceId}`;
  const description = `Object type generated from uploaded dataset ${resource.name}.`;
  return {
    kind: "objectType",
    source: "datasetPreview",
    title,
    datasource: {
      id: datasourceId,
      label: title,
      name: title,
      kind: "uploaded-dataset",
      status: "ready",
      objectBackingMode: "dataset",
      objectStorageVersion: "osv2",
      description,
      evidence: [
        `${columnCount} columns`,
        `${fileCount} file${fileCount === 1 ? "" : "s"}`,
        sizeLabel,
        location || resource.projectId
      ].filter(Boolean)
    },
    properties,
    primaryKey,
    titleProperty,
    description,
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceName: resource.name,
    projectBinding: {
      projectId: resource.projectId,
      resourceId: resource.resourceId,
      resourceType: resource.resourceType,
      resourceName: resource.name,
      source: "datasetPreview"
    },
    columns: table.columns
  };
}

function datasetTitleFromName(name: string): string {
  return name.replace(/\.[^.]+$/, "").trim() || "Dataset Object";
}

function datasetPropertiesFromColumns(columns: DatasetPreviewColumn[]): CreateObjectTypeProperty[] {
  const sourceColumns = columns.length ? columns : [
    { id: "record_id", label: "record_id", type: "string" },
    { id: "updated_at", label: "updated_at", type: "date" }
  ] satisfies DatasetPreviewColumn[];
  const usedIds = new Set<string>();
  return sourceColumns.map((column, index) => {
    const baseId = cleanPropertyId(column.id || column.label || `column_${index + 1}`);
    const id = uniquePropertyId(baseId, usedIds);
    return {
      id,
      label: column.label || id,
      required: false,
      sourceField: column.label || column.id,
      type: ontologyPropertyTypeFromColumn(column.type)
    };
  });
}

function cleanPropertyId(value: string): string {
  return value.trim().replace(/^\uFEFF/, "").replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "property";
}

function uniquePropertyId(baseId: string, usedIds: Set<string>): string {
  let id = baseId;
  let suffix = 2;
  while (usedIds.has(id)) id = `${baseId}_${suffix++}`;
  usedIds.add(id);
  return id;
}

function ontologyPropertyTypeFromColumn(type: DatasetPreviewColumnType): string {
  return type === "boolean" || type === "integer" || type === "double" || type === "date" || type === "timestamp" ? type : "string";
}

function pickPrimaryKey(properties: CreateObjectTypeProperty[]): string | undefined {
  const eligible = properties.filter((property) => ontologyPropertyPrimaryKeyEligibility(property.type) !== "invalid");
  const preferred = eligible.find((property) => {
    const normalized = property.id.toLowerCase();
    return normalized === "id" || normalized === "record_id" || normalized.endsWith("_id");
  }) ?? eligible[0];
  if (preferred) preferred.required = true;
  return preferred?.id;
}

function pickTitleProperty(properties: CreateObjectTypeProperty[], primaryKey?: string): string | undefined {
  const preferredNames = new Set(["name", "title", "product_name", "description"]);
  return properties.find((property) => preferredNames.has(property.id.toLowerCase()))?.id
    ?? properties.find((property) => property.id !== primaryKey && property.type === "string")?.id
    ?? primaryKey
    ?? properties[0]?.id;
}
