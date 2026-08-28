import type { PipelineDatasetReference } from "#shared/pipeline";
import type { ModelStudioSchemaField } from "#shared";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function schemaFromUnknown(value: unknown): ModelStudioSchemaField[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const schema = value.flatMap((field) => {
    if (!isRecord(field)) return [];
    const id = stringValue(field.id);
    if (!id) return [];
    const type: ModelStudioSchemaField["type"] =
      field.type === "integer" || field.type === "double" || field.type === "boolean" || field.type === "timestamp"
        ? field.type
        : "string";
    return [{
      id,
      label: stringValue(field.label) ?? id,
      type,
      required: typeof field.required === "boolean" ? field.required : true
    }];
  });
  return schema.length ? schema : undefined;
}

export function normalizePipelineDatasetReference(value: unknown): PipelineDatasetReference | null {
  if (!isRecord(value)) return null;
  const datasetId = stringValue(value.datasetId) ?? stringValue(value.sourceId) ?? stringValue(value.resourceId);
  if (!datasetId) return null;
  const fileId = stringValue(value.fileId);
  const fileName = stringValue(value.fileName);
  const fileSha256 = stringValue(value.fileSha256);
  const name = stringValue(value.name);
  const path = stringValue(value.path);
  const sourceId = stringValue(value.sourceId);
  const projectId = stringValue(value.projectId);
  const resourceId = stringValue(value.resourceId);
  const resourceType = stringValue(value.resourceType);
  const schema = schemaFromUnknown(value.schema);
  return {
    datasetId,
    ...(fileId ? { fileId } : {}),
    ...(fileName ? { fileName } : {}),
    ...(fileSha256 ? { fileSha256 } : {}),
    ...(name ? { name } : {}),
    ...(path ? { path } : {}),
    ...(sourceId ? { sourceId } : {}),
    ...(projectId ? { projectId } : {}),
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(schema ? { schema } : {})
  };
}
