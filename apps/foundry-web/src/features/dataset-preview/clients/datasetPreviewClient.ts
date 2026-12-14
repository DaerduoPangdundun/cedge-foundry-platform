import { apiFetch, apiGet, apiPatch } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";
import { applyDatasetDeclaredSchema } from "../domain/datasetDeclaredSchema";
import type {
  DataConnectionSyncRunsResponse,
  PlatformProjectResourceFileListResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse
} from "../../../shared/types";
import {
  isPreviewableDelimitedFile,
  parseDatasetPreviewText,
  type DatasetPreviewTable
} from "../domain/datasetPreviewModel";

function datasetResourcePath(resource: Pick<PlatformProjectResourceRecord, "projectId" | "resourceId">): string {
  return `/api/projects/${encodeURIComponent(resource.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`;
}

export async function loadDatasetResource(resource: Pick<PlatformProjectResourceRecord, "projectId" | "resourceId">) {
  const response = await apiGet<PlatformProjectResourceResponse>(datasetResourcePath(resource));
  if (response.resource.projectId !== resource.projectId || response.resource.resourceId !== resource.resourceId)
    throw new Error("Dataset route response does not match the requested project resource");
  return response.resource;
}

export async function loadDatasetResourceFiles(resource: PlatformProjectResourceRecord) {
  const response = await apiGet<PlatformProjectResourceFileListResponse>(`${datasetResourcePath(resource)}/files`);
  return response.items ?? [];
}

export async function loadDatasetFilePreview(
  resource: PlatformProjectResourceRecord,
  file: PlatformProjectResourceFileRecord,
  limit = 108
): Promise<DatasetPreviewTable> {
  const path = `${datasetResourcePath(resource)}/files/${encodeURIComponent(file.fileId)}`;
  if (!isPreviewableDelimitedFile(file)) {
    return apiGet<DatasetPreviewTable>(`${path}/tabular-preview?limit=${limit}`);
  }
  const response = await apiFetch(path);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const table = parseDatasetPreviewText(new TextDecoder().decode(bytes), file.fileName, limit);
  const current = resource.metadata?.tabularFileSchema ? await loadDatasetResource(resource) : resource;
  return applyDatasetDeclaredSchema(table, current, file, bytes);
}

export async function loadDatasetSyncHistory(
  resource: PlatformProjectResourceRecord,
  sourceId: string,
  syncId: string,
  limit = 50
) {
  const query = new URLSearchParams({ limit: String(limit), sourceId, syncId });
  const response = await apiGet<DataConnectionSyncRunsResponse>(
    withProjectIdQuery(`/api/data-connection/runs?${query.toString()}`, resource.projectId)
  );
  return response.items;
}

export async function updateDatasetResourceMetadata(
  resource: PlatformProjectResourceRecord,
  metadata: Record<string, unknown>
) {
  const result = await apiPatch<PlatformProjectResourceResponse>(datasetResourcePath(resource), { metadata });
  if (result.resource.projectId !== resource.projectId || result.resource.resourceId !== resource.resourceId)
    throw new Error("Dataset metadata response does not match the requested project resource");
  return result;
}

export async function renameDatasetResource(resource: PlatformProjectResourceRecord, name: string) {
  const result = await apiPatch<PlatformProjectResourceResponse>(datasetResourcePath(resource), { name });
  if (result.resource.projectId !== resource.projectId || result.resource.resourceId !== resource.resourceId)
    throw new Error("Dataset rename response does not match the requested project resource");
  return result.resource;
}
