import type { ModelStudioDatasetReference, PlatformProjectResourceListResponse, PlatformProjectResourceRecord } from "#shared";
import { apiGet } from "../../../shared/api";
import { loadDatasetResourceFiles, loadDatasetFilePreview } from "../../dataset-preview/clients/datasetPreviewClient";

export async function loadTrainingDatasets(projectId: string) {
  const items: PlatformProjectResourceRecord[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ resourceType: "dataset", limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const page: PlatformProjectResourceListResponse = await apiGet(`/api/projects/${encodeURIComponent(projectId)}/resources?${query}`);
    items.push(...page.items.filter(item => item.projectId === projectId && item.resourceType === "dataset" && item.status !== "archived"));
    cursor = page.page.nextCursor;
  } while (cursor);
  return items;
}

export async function trainingDatasetReference(resource: PlatformProjectResourceRecord): Promise<ModelStudioDatasetReference> {
  const files = await loadDatasetResourceFiles(resource);
  if (files.length !== 1 || !files[0].fileName.toLowerCase().endsWith(".csv")) throw new Error("Training requires a single CSV release");
  if (files[0].sizeBytes > 16 * 1024 * 1024) throw new Error("Training release exceeds 16 MiB");
  const table = await loadDatasetFilePreview(resource, files[0], 100);
  if (!table.columns.length) throw new Error("Dataset schema is empty");
  return {
    datasetId: resource.resourceId, sourceId: resource.resourceId,
    projectId: resource.projectId, resourceId: resource.resourceId, resourceType: "dataset",
    name: resource.name, path: `/${resource.projectId}/${resource.resourceId}`,
    schema: table.columns.map(column => ({ ...column, type: column.type === "date" ? "timestamp" : column.type, required: true }))
  };
}
