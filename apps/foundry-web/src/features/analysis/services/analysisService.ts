import type { AnalysisWorkspaceResponse } from "#shared/analysis";
import { apiFetch, apiGet, apiPatch, apiPost } from "../../../shared/api";
import { loadAllProjectResources, loadAllProjectResourceFiles } from "../../../shared/projectResourcePagination";
import type {
  PlatformProjectResourceFileListResponse,
  PlatformProjectResourceListResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse
} from "../../../shared/types";
import {
  datasetPreviewTableToCsv,
  type DatasetPreviewTable
} from "../../dataset-preview/domain/datasetPreviewModel";

const ANALYSIS_PROJECT_RESOURCE_PAGE_LIMIT = 8;

export function loadAnalysisWorkspace(locale: string, projectId?: string): Promise<AnalysisWorkspaceResponse> {
  const params = new URLSearchParams({ locale });
  if (projectId) params.set("projectId", projectId);
  return apiGet<AnalysisWorkspaceResponse>(`/api/analysis?${params.toString()}`);
}

export async function loadAnalysisProjectResources(
  projectId: string,
  {
    limitPerType = ANALYSIS_PROJECT_RESOURCE_PAGE_LIMIT,
    resourceTypes = ["upload-files", "runtime-analysis", "dataset"],
    signal
  }: {
    limitPerType?: number;
    resourceTypes?: readonly string[];
    signal?: AbortSignal;
  } = {}
): Promise<PlatformProjectResourceListResponse> {
  const pages = await Promise.all(resourceTypes.map((resourceType) =>
    loadAnalysisProjectResourcePages(projectId, resourceType, limitPerType, signal)
  ));
  const resources = uniqueResources(pages.flat());
  return {
    ok: true,
    kind: "platform_project_resources",
    generatedAt: new Date().toISOString(),
    total: resources.length,
    items: resources, page: { limit: 100, nextCursor: null }
  };
}

async function loadAnalysisProjectResourcePages(
  projectId: string,
  resourceType: string,
  limitPerType: number,
  signal?: AbortSignal
): Promise<PlatformProjectResourceRecord[]> {
  return loadAllProjectResources({
    context: `Analysis project resources (${resourceType})`,
    filters: { resourceType },
    pageSize: limitPerType,
    projectId,
    signal
  });
}

export function loadAnalysisProjectResource(
  projectId: string,
  resourceId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceResponse> {
  return apiGet<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`,
    signal ? { signal } : undefined
  );
}

export function loadAnalysisResourceFiles(
  projectId: string,
  resourceId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceFileListResponse> {
  return loadAllProjectResourceFiles({ context: "Analysis dataset files", projectId, resourceId, signal });
}

export async function loadAnalysisDatasetPreviewText(
  projectId: string,
  resourceId: string,
  fileId: string,
  signal?: AbortSignal
): Promise<string> {
  const response = await apiFetch(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files/${encodeURIComponent(fileId)}`,
    signal ? { signal } : undefined
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

export function createAnalysisResource(
  projectId: string,
  body: unknown
): Promise<PlatformProjectResourceResponse> {
  return apiPost<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources`,
    body
  );
}

export function createAnalysisResultDatasetResource({
  projectId,
  sourceAnalysisResourceId,
  sourceAnalysisName,
  sourceDatasetResourceId,
  sourceTitle,
  table
}: {
  projectId: string;
  sourceAnalysisResourceId?: string;
  sourceAnalysisName?: string;
  sourceDatasetResourceId: string;
  sourceTitle: string;
  table: DatasetPreviewTable;
}): Promise<PlatformProjectResourceResponse> {
  const csv = datasetPreviewTableToCsv(table);
  const fileName = `${safeDatasetFileBaseName(sourceTitle)}.csv`;
  return apiPost<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources`,
    {
      name: sourceTitle,
      kind: "file",
      resourceType: "upload-files",
      icon: "th",
      status: "active",
      section: "analysis",
      fileCount: 1,
      fileNames: [fileName],
      files: [{
        fileName,
        mimeType: "text/csv",
        contentBase64: base64EncodeUtf8(csv)
      }],
      metadata: {
        source: "contour-result-dataset",
        ...(sourceAnalysisResourceId ? { sourceAnalysisResourceId } : {}),
        ...(sourceAnalysisName ? { sourceAnalysisName } : {}),
        sourceDatasetResourceId,
        sourceTitle,
        rowCount: table.totalRows || table.rows.length,
        columnCount: table.columns.length,
        previewTable: table
      }
    }
  );
}

export function appendAnalysisResultDatasetResourceFile({
  projectId,
  resourceId,
  sourceTitle,
  table
}: {
  projectId: string;
  resourceId: string;
  sourceTitle: string;
  table: DatasetPreviewTable;
}): Promise<{ kind: string; total: number; files: PlatformProjectResourceFileRecord[] }> {
  const csv = datasetPreviewTableToCsv(table);
  const fileName = `${safeDatasetFileBaseName(sourceTitle)}-${timestampFileSuffix(new Date())}.csv`;
  return apiPost<{ kind: string; total: number; files: PlatformProjectResourceFileRecord[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files`,
    {
      files: [{
        fileName,
        mimeType: "text/csv",
        contentBase64: base64EncodeUtf8(csv)
      }]
    }
  );
}

export function updateAnalysisResource(
  projectId: string,
  resourceId: string,
  body: unknown
): Promise<PlatformProjectResourceResponse> {
  return apiPatch<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`,
    body
  );
}

function safeDatasetFileBaseName(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "contour-result";
}

function base64EncodeUtf8(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function timestampFileSuffix(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function uniqueResources(resources: PlatformProjectResourceRecord[]): PlatformProjectResourceRecord[] {
  const seen = new Set<string>();
  return resources.filter((resource) => {
    const key = `${resource.projectId}:${resource.resourceId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
