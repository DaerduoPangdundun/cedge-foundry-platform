import type { PlatformProjectResourceRecord } from "../../../shared/types";
import { isPreviewableDelimitedFile, parseDatasetPreviewText } from "../../dataset-preview/domain/datasetPreviewModel";
import { loadAnalysisProjectResource, loadAnalysisResourceFiles, loadAnalysisDatasetPreviewText } from "./analysisService";

export type ContourDatasetSource = { projectId: string; resourceId: string };

export function contourDatasetSource(value: unknown): ContourDatasetSource | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.projectId !== "string" || !record.projectId.trim()
    || typeof record.resourceId !== "string" || !record.resourceId.trim()) return null;
  return { projectId:record.projectId.trim(), resourceId:record.resourceId.trim() };
}

export function assertContourDatasetSource(resource: PlatformProjectResourceRecord, source: ContourDatasetSource) {
  if (resource.projectId !== source.projectId || resource.resourceId !== source.resourceId
    || resource.status === "archived" || !["dataset", "upload-files"].includes(resource.resourceType)) {
    throw new Error("Dataset source identity or availability changed.");
  }
}

/** Always resolve the current resource and file with the current caller's authorization. */
export async function loadContourDatasetSource(source: ContourDatasetSource, signal?: AbortSignal) {
  if (!contourDatasetSource(source)) throw new Error("Dataset project and resource identities are required.");
  const { resource } = await loadAnalysisProjectResource(source.projectId, source.resourceId, signal);
  assertContourDatasetSource(resource, source);
  const { items: files } = await loadAnalysisResourceFiles(source.projectId, source.resourceId, signal);
  const candidates = files.filter(isPreviewableDelimitedFile);
  if (candidates.length !== 1) throw new Error("Select a Dataset containing exactly one delimited source file.");
  const file = candidates[0];
  const text = await loadAnalysisDatasetPreviewText(source.projectId, source.resourceId, file.fileId, signal);
  signal?.throwIfAborted();
  const table = parseDatasetPreviewText(text, file.fileName, Infinity);
  if (!table.columns.length) throw new Error("Dataset source has no readable columns.");
  return { source: { ...source }, resource, file, table };
}
