import { apiFetch, apiGet, apiPatch } from "../../../shared/api";
import { withProjectIdQuery } from "../../../shared/project-query";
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
  return parseDatasetPreviewText(await response.text(), file.fileName, limit);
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

export function updateDatasetResourceMetadata(
  resource: PlatformProjectResourceRecord,
  metadata: Record<string, unknown>
) {
  return apiPatch<PlatformProjectResourceResponse>(datasetResourcePath(resource), { metadata });
}
