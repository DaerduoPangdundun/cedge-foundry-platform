import type { PlatformProjectResourceRecord, Selection } from "./types";

export const CONTOUR_ANALYSIS_SELECTION_STORAGE_KEY = "foundry.contourAnalysis.activeSelection";
export const PIPELINE_DATASET_HANDOFF_SELECTION_STORAGE_KEY = "foundry.pipeline.datasetHandoff.activeSelection";

type ContourAnalysisSessionPreviewColumnType = "string" | "boolean" | "integer" | "double" | "date" | "timestamp";

type ContourAnalysisSessionPreviewTable = {
  columns: Array<{
    id: string;
    label: string;
    type: ContourAnalysisSessionPreviewColumnType;
  }>;
  rows: Array<Record<string, string>>;
  totalRows: number;
};

type ContourAnalysisSessionRequest = {
  resource: PlatformProjectResourceRecord;
  analysisResource?: PlatformProjectResourceRecord;
  creationStartedAt?: string;
  previewTable?: ContourAnalysisSessionPreviewTable;
  requestedAt?: string;
  source?: string;
};

export function contourAnalysisSessionSelection({
  analysisResource,
  previewTable,
  requestedAt,
  resource,
  source
}: {
  analysisResource?: PlatformProjectResourceRecord | null;
  previewTable?: ContourAnalysisSessionPreviewTable;
  requestedAt?: string;
  resource: PlatformProjectResourceRecord;
  source?: string;
}): Selection {
  return {
    type: "contourAnalysisDataset",
    id: contourAnalysisSessionSelectionId(resource, analysisResource),
    payload: {
      resource,
      ...(analysisResource ? { analysisResource } : {}),
      ...(previewTable ? { previewTable } : {}),
      ...(requestedAt ? { requestedAt } : {}),
      ...(source ? { source } : {})
    }
  };
}

export function restoreContourAnalysisSelectionForSection(section: string): Selection {
  if (section !== "analysis" || typeof window === "undefined") return null;
  const raw = window.sessionStorage.getItem(CONTOUR_ANALYSIS_SELECTION_STORAGE_KEY);
  if (!raw) return null;
  try {
    const selection = JSON.parse(raw) as Selection;
    return contourAnalysisSessionRequestFromSelection(selection) ? selection : null;
  } catch {
    return null;
  }
}

export function restorePipelineDatasetHandoffSelectionForSection(section: string): Selection {
  if (section !== "pipeline" || typeof window === "undefined") return null;
  const raw = window.sessionStorage.getItem(PIPELINE_DATASET_HANDOFF_SELECTION_STORAGE_KEY);
  if (!raw) return null;
  try {
    const selection = JSON.parse(raw) as Selection;
    return pipelineDatasetHandoffSessionRequestFromSelection(selection) ? selection : null;
  } catch {
    return null;
  }
}

export function restoreWorkspaceSelectionForSection(section: string): Selection {
  return restoreContourAnalysisSelectionForSection(section)
    ?? restorePipelineDatasetHandoffSelectionForSection(section);
}

export function rememberContourAnalysisSelection(selection: Selection) {
  if (typeof window === "undefined") return;
  if (contourAnalysisSessionRequestFromSelection(selection)) {
    window.sessionStorage.setItem(CONTOUR_ANALYSIS_SELECTION_STORAGE_KEY, JSON.stringify(selection));
    return;
  }
  window.sessionStorage.removeItem(CONTOUR_ANALYSIS_SELECTION_STORAGE_KEY);
}

export function rememberPipelineDatasetHandoffSelection(selection: Selection) {
  if (typeof window === "undefined") return;
  if (pipelineDatasetHandoffSessionRequestFromSelection(selection)) {
    window.sessionStorage.setItem(PIPELINE_DATASET_HANDOFF_SELECTION_STORAGE_KEY, JSON.stringify(selection));
    return;
  }
  window.sessionStorage.removeItem(PIPELINE_DATASET_HANDOFF_SELECTION_STORAGE_KEY);
}

export function rememberWorkspaceSectionSelection(selection: Selection) {
  rememberContourAnalysisSelection(selection);
  rememberPipelineDatasetHandoffSelection(selection);
}

function contourAnalysisSessionRequestFromSelection(selection: Selection): ContourAnalysisSessionRequest | null {
  if (selection?.type !== "contourAnalysisDataset") return null;
  if (!selection.payload || typeof selection.payload !== "object") return null;
  const payload = selection.payload as Partial<ContourAnalysisSessionRequest> & Partial<PlatformProjectResourceRecord>;
  const resource = isUploadResource(payload.resource) ? payload.resource : isUploadResource(payload) ? payload : null;
  if (!resource) return null;
  const analysisResource = isAnalysisResource(payload.analysisResource) ? payload.analysisResource : undefined;
  const previewTable = isContourAnalysisSessionPreviewTable(payload.previewTable) ? payload.previewTable : undefined;
  return {
    resource,
    ...(analysisResource ? { analysisResource } : {}),
    ...(typeof payload.creationStartedAt === "string" ? { creationStartedAt: payload.creationStartedAt } : {}),
    ...(previewTable ? { previewTable } : {}),
    requestedAt: typeof payload.requestedAt === "string"
      ? payload.requestedAt
      : metadataText(analysisResource?.metadata, "requestedAt") ?? undefined,
    source: typeof payload.source === "string" ? payload.source : undefined
  };
}

function pipelineDatasetHandoffSessionRequestFromSelection(selection: Selection): Record<string, unknown> | null {
  if (selection?.type !== "pipelineDatasetHandoff") return null;
  if (!selection.payload || typeof selection.payload !== "object" || Array.isArray(selection.payload)) return null;
  const payload = selection.payload as Record<string, unknown>;
  const table = payload.table;
  if (
    payload.source !== "dataset-preview" ||
    typeof payload.createdAt !== "string" ||
    typeof payload.datasetName !== "string" ||
    typeof payload.projectId !== "string" ||
    typeof payload.sourceResourceId !== "string" ||
    typeof payload.sourceTitle !== "string" ||
    !isPipelineDatasetHandoffTable(table)
  ) {
    return null;
  }
  return payload;
}

function contourAnalysisSessionSelectionId(
  resource: PlatformProjectResourceRecord,
  analysisResource?: PlatformProjectResourceRecord | null
): string {
  return analysisResource?.resourceId ?? resource.resourceId;
}

function isUploadResource(value: unknown): value is PlatformProjectResourceRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<PlatformProjectResourceRecord>;
  return typeof record.resourceId === "string"
    && typeof record.projectId === "string"
    && (record.resourceType === "upload-files" || (record.resourceType === "dataset" && record.metadata?.source === "sql-studio"));
}

function isAnalysisResource(value: unknown): value is PlatformProjectResourceRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<PlatformProjectResourceRecord>;
  return typeof record.resourceId === "string"
    && typeof record.projectId === "string"
    && record.resourceType === "runtime-analysis";
}

function isContourAnalysisSessionPreviewTable(value: unknown): value is ContourAnalysisSessionPreviewTable {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const table = value as Partial<ContourAnalysisSessionPreviewTable>;
  if (!Array.isArray(table.columns) || !Array.isArray(table.rows)) return false;
  if (typeof table.totalRows !== "number" || !Number.isFinite(table.totalRows)) return false;
  return table.columns.every((column) =>
    Boolean(column)
    && typeof column === "object"
    && typeof column.id === "string"
    && typeof column.label === "string"
    && isContourAnalysisSessionPreviewColumnType(column.type)
  ) && table.rows.every((row) =>
    Boolean(row)
    && typeof row === "object"
    && !Array.isArray(row)
    && Object.values(row).every((value) => typeof value === "string")
  );
}

function isContourAnalysisSessionPreviewColumnType(value: unknown): value is ContourAnalysisSessionPreviewColumnType {
  return value === "string" || value === "boolean" || value === "integer" || value === "double" || value === "date" || value === "timestamp";
}

function isPipelineDatasetHandoffTable(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const table = value as { columns?: unknown; rows?: unknown; totalRows?: unknown };
  return Array.isArray(table.columns)
    && Array.isArray(table.rows)
    && typeof table.totalRows === "number";
}

function metadataText(metadata: Record<string, unknown> | undefined, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
