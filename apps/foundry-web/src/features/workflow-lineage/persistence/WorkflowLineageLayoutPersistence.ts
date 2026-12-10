import { readStorageItem, WORKFLOW_LINEAGE_LAYOUT_STORAGE_KEY, writeStorageItem } from "../../../shared/constants";
import {
  clamp,
  maxZoom,
  minZoom,
  type WorkflowLineageLayoutStorage
} from "../graph/canvas/WorkflowLineageCanvasModel";

export function workflowLineageLayoutStorageKey(projectId: string | null | undefined): string {
  return projectId ? `${WORKFLOW_LINEAGE_LAYOUT_STORAGE_KEY}:project:${projectId}` : WORKFLOW_LINEAGE_LAYOUT_STORAGE_KEY;
}

export function readWorkflowLineageLayout(storageKey = WORKFLOW_LINEAGE_LAYOUT_STORAGE_KEY): WorkflowLineageLayoutStorage {
  if (typeof window === "undefined") return {};
  try {
    const raw = readStorageItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object") return {};
    const storage = parsed as WorkflowLineageLayoutStorage;
    const viewport = storage.viewport;
    const currentVersion = storage.version === 2;
    return {
      version: currentVersion ? 2 : undefined,
      nodePositions: storage.nodePositions && typeof storage.nodePositions === "object" ? storage.nodePositions : undefined,
      viewport: viewport && Number.isFinite(viewport.x) && Number.isFinite(viewport.y) && Number.isFinite(viewport.zoom)
        ? { x: viewport.x, y: viewport.y, zoom: clamp(viewport.zoom, minZoom, maxZoom) }
        : undefined,
      leftCollapsed: currentVersion && typeof storage.leftCollapsed === "boolean" ? storage.leftCollapsed : undefined,
      rightCollapsed: currentVersion && typeof storage.rightCollapsed === "boolean" ? storage.rightCollapsed : undefined,
      previewCollapsed: typeof storage.previewCollapsed === "boolean" ? storage.previewCollapsed : undefined
    };
  } catch {
    return {};
  }
}

export function writeWorkflowLineageLayout(storage: WorkflowLineageLayoutStorage, storageKey = WORKFLOW_LINEAGE_LAYOUT_STORAGE_KEY) {
  if (typeof window === "undefined") return;
  const { version, nodePositions, viewport, leftCollapsed, rightCollapsed, previewCollapsed } = storage;
  writeStorageItem(storageKey, JSON.stringify({ version, nodePositions, viewport, leftCollapsed, rightCollapsed, previewCollapsed }));
}
