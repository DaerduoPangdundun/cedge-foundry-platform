import type { ModelStudioDatasetReference } from "#shared";
import type { PipelineDatasetReference } from "../../pipeline/core/pipelineTypes";

export function normalizeModelStudioDatasetReference(
  dataset: ModelStudioDatasetReference | null | undefined
): ModelStudioDatasetReference | null {
  if (!dataset?.datasetId) return null;
  if (!dataset.sourceId || !dataset.projectId || !dataset.resourceId || !dataset.resourceType) return null;
  return {
    ...dataset
  };
}

export function pipelineDatasetReferenceFromModelStudio(
  dataset: ModelStudioDatasetReference | null | undefined
): PipelineDatasetReference | undefined {
  const normalized = normalizeModelStudioDatasetReference(dataset);
  if (!normalized) return undefined;
  return {
    datasetId: normalized.datasetId,
    ...(normalized.name ? { name: normalized.name } : {}),
    ...(normalized.path ? { path: normalized.path } : {}),
    sourceId: normalized.sourceId,
    ...(normalized.projectId ? { projectId: normalized.projectId } : {}),
    resourceId: normalized.resourceId,
    resourceType: normalized.resourceType,
    ...(normalized.schema?.length ? { schema: normalized.schema } : {})
  };
}
