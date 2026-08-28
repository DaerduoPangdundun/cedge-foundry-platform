import type { ObjectType, PlatformProjectResourceRecord } from "../../../shared/types";
import type {
  DatasetPreviewColumnType,
  DatasetPreviewTable
} from "../../dataset-preview/domain/datasetPreviewModel";
import type {
  PipelineLocalFilePreview,
  PipelineLocalOutputRecord
} from "../core/pipelineTypes";

function pipelineColumnTypeToDatasetType(type: string | undefined): DatasetPreviewColumnType {
  const normalized = (type ?? "").toLowerCase();
  if (normalized === "integer" || normalized === "long") return "integer";
  if (normalized === "double" || normalized === "float" || normalized === "decimal") return "double";
  if (normalized === "date" || normalized === "timestamp") return "date";
  return "string";
}

function pipelineColumnTypeToOntologyType(type: string | undefined): NonNullable<ObjectType["properties"]>[number]["type"] {
  const normalized = (type ?? "").toLowerCase();
  if (normalized === "integer" || normalized === "long" || normalized === "short" || normalized === "byte"
    || normalized === "double" || normalized === "float" || normalized === "decimal") return normalized;
  if (normalized === "number") return "number";
  if (normalized === "boolean") return "boolean";
  if (normalized === "date") return "date";
  if (normalized === "timestamp" || normalized === "datetime") return "timestamp";
  if (normalized === "vector" || normalized.startsWith("vector")) return "vector";
  return "string";
}

export function pipelinePreviewTableFromLocalPreview(preview: PipelineLocalFilePreview): DatasetPreviewTable {
  const columns = preview.columns.map((column, index) => ({
    id: column.key || `column_${index + 1}`,
    label: column.label || column.key || `column_${index + 1}`,
    type: pipelineColumnTypeToDatasetType(column.type)
  }));
  const rows = preview.rows.map((row) =>
    Object.fromEntries(columns.map((column, index) => [column.id, row[index] ?? ""]))
  );
  return {
    columns,
    rows,
    totalRows: preview.rowCount || rows.length
  };
}

export function pipelineOutputObjectType({
  output,
  pipelineName,
  projectId,
  pipelineResourceId,
  pipelineResourceType = "data-pipeline"
}: {
  output: PipelineLocalOutputRecord;
  pipelineName: string;
  projectId: string | null | undefined;
  pipelineResourceId?: string | null;
  pipelineResourceType?: string | null;
}): ObjectType | null {
  const ontologyOutput = output.ontologyOutput;
  if (!ontologyOutput?.objectTypeName) return null;
  const hasExplicitFields = Boolean(ontologyOutput.fields?.length);
  const fields = hasExplicitFields
    ? ontologyOutput.fields!
    : output.preview.columns.map((column) => ({
      columnKey: column.key,
      displayName: column.label || column.key,
      type: column.type,
      primaryKey: column.key === ontologyOutput.primaryKeyColumnKey
    }));
  const primaryKeyColumnKey = ontologyOutput.primaryKeyColumnKey
    ?? fields.find((field) => field.primaryKey)?.columnKey;
  if (!primaryKeyColumnKey || !output.preview.columns.some((column) => column.key === primaryKeyColumnKey)) return null;
  const propertyId = (field: typeof fields[number]) => {
    if (hasExplicitFields) return field.columnKey;
    const label = output.preview.columns.find((column) => column.key === field.columnKey)?.label?.trim();
    return label && /^[A-Za-z][A-Za-z0-9_]*$/.test(label) ? label : field.columnKey;
  };
  const primaryKeyField = fields.find((field) => field.columnKey === primaryKeyColumnKey);
  if (!primaryKeyField) return null;
  const primaryKey = propertyId(primaryKeyField);
  const displayFieldDefinition = fields.find((field) => !field.primaryKey && pipelineColumnTypeToOntologyType(field.type) === "string")
    ?? primaryKeyField;
  const displayField = propertyId(displayFieldDefinition);
  const primaryKeyIndex = output.preview.columns.findIndex((column) => column.key === primaryKeyColumnKey);
  const displayFieldIndex = output.preview.columns.findIndex((column) => column.key === displayFieldDefinition.columnKey);
  const sampleIds = output.preview.rows
    .map((row) => row[displayFieldIndex] || row[primaryKeyIndex] || row[0])
    .filter((value): value is string => Boolean(value))
    .slice(0, 30);
  const objectTypeId = ontologyOutput.objectTypeId?.trim();
  if (!objectTypeId || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(objectTypeId)) return null;
  const safeOutputId = output.id.replace(/[^a-zA-Z0-9_-]+/g, "-");
  const resourceId = pipelineResourceId || `ri.foundry.main.dataset.${safeOutputId}`;
  const resourceType = pipelineResourceId
    ? pipelineResourceType || "data-pipeline"
    : "upload-files";

  return {
    id: objectTypeId,
    name: ontologyOutput.objectTypeName,
    pluralName: ontologyOutput.objectTypePluralName,
    icon: ontologyOutput.icon,
    iconColor: ontologyOutput.color,
    label: ontologyOutput.objectTypeName,
    description: `Object type created by Pipeline Builder from ${pipelineName}.`,
    category: "project-output",
    primaryKey,
    displayField,
    dataSources: [projectId ? `dataset:${projectId}:${resourceId}` : `generated:pipeline/${safeOutputId}`],
    properties: fields.map((field) => ({
      id: propertyId(field),
      label: field.displayName || field.columnKey,
      type: pipelineColumnTypeToOntologyType(field.type),
      required: field.primaryKey === true || field.columnKey === primaryKeyColumnKey,
      sourceField: hasExplicitFields ? field.columnKey : propertyId(field)
    })),
    tools: [],
    sampleCount: output.preview.rowCount,
    ...(sampleIds.length ? { sampleIds } : {}),
    ...(projectId ? {
      projectId,
      resourceId,
      resourceType,
      resourceName: pipelineResourceId ? pipelineName : output.preview.fileName,
      projectBinding: {
        projectId,
        resourceId,
        resourceType,
        resourceName: pipelineResourceId ? pipelineName : output.preview.fileName,
        source: "pipeline-output"
      }
    } : {})
  };
}

export function pipelineOutputObjectTypeCreateRequest({
  output,
  pipelineName,
  projectId,
  pipelineResourceId,
  pipelineResourceType
}: {
  output: PipelineLocalOutputRecord;
  pipelineName: string;
  projectId: string | null | undefined;
  pipelineResourceId?: string | null;
  pipelineResourceType?: string | null;
}): Record<string, unknown> | null {
  const objectType = pipelineOutputObjectType({
    output,
    pipelineName,
    projectId,
    pipelineResourceId,
    pipelineResourceType
  });
  const datasourceId = objectType?.dataSources[0];
  if (!objectType || !datasourceId) return null;
  return {
    kind: "objectType",
    title: objectType.name ?? objectType.label,
    pluralName: objectType.pluralName,
    id: objectType.id,
    description: objectType.description,
    icon: objectType.icon,
    iconColor: objectType.iconColor,
    datasourceId,
    datasource: {
      id: datasourceId,
      label: output.targetName || output.preview.datasetName,
      name: output.targetName || output.preview.datasetName,
      kind: "uploaded-dataset",
      status: "ready",
      description: `Deployed output from ${pipelineName}.`,
      evidence: [
        `Pipeline output ${output.id}`,
        `${output.preview.rowCount} rows`,
        `${output.preview.columns.length} columns`
      ],
      coverage: objectType.properties.map((property) => property.id),
      gaps: []
    },
    properties: objectType.properties,
    primaryKey: objectType.primaryKey,
    titleProperty: objectType.displayField,
    generatedActionKinds: [],
    ...(objectType.projectBinding ? { projectBinding: objectType.projectBinding } : {})
  };
}

export function pipelineOutputDatasetResource({
  output,
  pipelineName,
  projectId,
  trainedModelOutput = false
}: {
  output: PipelineLocalOutputRecord;
  pipelineName: string;
  projectId: string | null | undefined;
  trainedModelOutput?: boolean;
}): PlatformProjectResourceRecord | null {
  void trainedModelOutput;
  if (!projectId) return null;
  const safeId = output.id.replace(/[^a-zA-Z0-9_-]+/g, "-");
  const now = new Date().toISOString();
  const datasetName = output.targetName || output.preview.datasetName || "pipeline_output";
  return {
    resourceId: `ri.foundry.main.dataset.${safeId}`,
    projectId,
    name: datasetName,
    kind: "file",
    resourceType: "upload-files",
    status: "active",
    icon: "panel-table",
    createdAt: output.createdAt,
    createdBy: "",
    updatedAt: now,
    updatedBy: "",
    tags: ["pipeline-output"],
    section: "datasetPreview",
    fileCount: 2,
    fileNames: [output.preview.fileName || `${datasetName}.csv`, "_schema.json"],
    files: [
      {
        projectId,
        resourceId: `ri.foundry.main.dataset.${safeId}`,
        fileId: "part-00000",
        fileName: output.preview.fileName || `${datasetName}.csv`,
        mimeType: "text/csv",
        sizeBytes: 1712960,
        sha256: "pipeline-output-preview",
        createdAt: output.createdAt,
        createdBy: ""
      },
      {
        projectId,
        resourceId: `ri.foundry.main.dataset.${safeId}`,
        fileId: "schema",
        fileName: "_schema.json",
        mimeType: "application/json",
        sizeBytes: 16928,
        sha256: "pipeline-output-schema",
        createdAt: output.createdAt,
        createdBy: ""
      }
    ],
    metadata: {
      source: "pipeline-output",
      sourcePipelineOutputId: output.id,
      sourcePipelineNodeId: output.sourceNodeId,
      projectDisplayName: "",
      locationDisplay: "",
      parentFolderPath: "",
      rowCount: output.preview.rowCount,
      columnCount: output.preview.columns.length,
      typeDisplay: "Dataset",
      sizeDisplay: `${output.preview.columns.length} columns | ${output.preview.rowCount} rows | 2 files | 1.7MB`,
      updatedDisplay: "",
      createdDisplay: "",
      updatedViaDisplay: pipelineName,
      inputDatasetDisplay: "",
      inputModelDisplay: "",
      inputLocationDisplay: ""
    }
  };
}
