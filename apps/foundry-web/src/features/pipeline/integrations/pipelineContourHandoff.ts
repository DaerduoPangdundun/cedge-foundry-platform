import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import type { Selection } from "../../../shared/types";
import { localUploadNodeId } from "../local/pipelineLocalUploads";
import type {
  PipelineLocalFilePreview,
  PipelineLocalUploadRecord
} from "../core/pipelineTypes";
import type { PipelineWorkspaceViewState } from "../workspace/pipelineWorkspaceViewModel";
import { defaultPipelineBuildSettings } from "../workspace/pipelineBuildSettingsModel";

export type ContourPipelineHandoffPayload = {
  source: "contour-analysis";
  createdAt: string;
  datasetName: string;
  projectId: string;
  sourceResourceId: string;
  sourceTitle: string;
  table: DatasetPreviewTable;
};

export type DatasetPreviewPipelineHandoffPayload = {
  source: "dataset-preview";
  createdAt: string;
  dataConnectionSourceId?: string;
  dataConnectionTargetDatasetId?: string;
  dataConnectionTargetObjectTypeId?: string;
  datasetName: string;
  datasetRid?: string;
  sourceFileId?: string;
  sourceFileName?: string;
  sourceFileSha256?: string;
  location?: string;
  projectId: string;
  resourceType?: string;
  sourceResourceId: string;
  sourceTitle: string;
  table: DatasetPreviewTable;
};

type PipelineDatasetHandoffPayload = ContourPipelineHandoffPayload | DatasetPreviewPipelineHandoffPayload;

export function contourPipelineHandoffSelection(payload: ContourPipelineHandoffPayload): NonNullable<Selection> {
  return {
    type: "pipelineContourHandoff",
    id: `contour:${payload.projectId}:${payload.sourceResourceId}:${payload.datasetName}`,
    payload,
    displayId: payload.sourceTitle
  };
}

export function datasetPreviewPipelineHandoffSelection(payload: DatasetPreviewPipelineHandoffPayload): NonNullable<Selection> {
  return {
    type: "pipelineDatasetHandoff",
    id: `dataset:${payload.projectId}:${payload.sourceResourceId}:${payload.datasetName}`,
    payload,
    displayId: payload.sourceTitle
  };
}

export function contourPipelineWorkspaceViewStateFromSelection(selection: Selection): PipelineWorkspaceViewState | null {
  return pipelineDatasetWorkspaceViewStateFromSelection(selection);
}

export function pipelineDatasetWorkspaceViewStateFromSelection(selection: Selection): PipelineWorkspaceViewState | null {
  const payload = pipelineDatasetHandoffPayload(selection);
  if (!payload) return null;

  const record = pipelineDatasetLocalUploadRecord(payload);
  const nodeId = localUploadNodeId(record.resourceId, 0);
  const nodePositions = {
    [nodeId]: { x: 32, y: 42 }
  };

  return {
    activeNodeId: nodeId,
    buildSettings: defaultPipelineBuildSettings,
    dataConnectionInputs: [],
    deployment: null,
    joinTransforms: [],
    unionTransforms: [],
    localDeploymentStatus: "idle",
    localOutputs: [],
    localTransforms: [],
    localUploads: [record],
    nodePositions,
    nodeViewStates: {},
    outputFolderSelected: false,
    outputsCollapsed: false,
    outputsPanelMode: "outputs",
    pipelineCoachVisible: true,
    pipelineStarted: true,
    pipelineStartMode: "uploadLocal",
    previewCollapsed: false,
    previewTab: "selection",
    samplingStrategies: {},
    syncReadModes: {},
    viewport: { x: 0, y: 0, zoom: 1 }
  };
}

function contourPipelineHandoffPayload(selection: Selection): ContourPipelineHandoffPayload | null {
  if (!selection || selection.type !== "pipelineContourHandoff") return null;
  const payload = selection.payload;
  if (!isRecord(payload) || payload.source !== "contour-analysis") return null;
  if (
    typeof payload.createdAt !== "string" ||
    typeof payload.datasetName !== "string" ||
    typeof payload.projectId !== "string" ||
    typeof payload.sourceResourceId !== "string" ||
    typeof payload.sourceTitle !== "string" ||
    !isDatasetPreviewTable(payload.table)
  ) {
    return null;
  }
  return payload as ContourPipelineHandoffPayload;
}

function datasetPreviewPipelineHandoffPayload(selection: Selection): DatasetPreviewPipelineHandoffPayload | null {
  if (!selection || selection.type !== "pipelineDatasetHandoff") return null;
  const payload = selection.payload;
  if (!isRecord(payload) || payload.source !== "dataset-preview") return null;
  if (
    typeof payload.createdAt !== "string" ||
    typeof payload.datasetName !== "string" ||
    typeof payload.projectId !== "string" ||
    typeof payload.sourceResourceId !== "string" ||
    typeof payload.sourceTitle !== "string" ||
    !isDatasetPreviewTable(payload.table)
  ) {
    return null;
  }
  return payload as DatasetPreviewPipelineHandoffPayload;
}

function pipelineDatasetHandoffPayload(selection: Selection): PipelineDatasetHandoffPayload | null {
  return contourPipelineHandoffPayload(selection) ?? datasetPreviewPipelineHandoffPayload(selection);
}

function pipelineDatasetLocalUploadRecord(payload: PipelineDatasetHandoffPayload): PipelineLocalUploadRecord {
  const preview = pipelineDatasetLocalFilePreview(payload);
  return {
    resourceId: `${payload.source === "dataset-preview" ? "foundry-dataset" : "contour-result"}:${storageSegment(payload.sourceResourceId)}:${storageSegment(payload.datasetName)}`,
    resourceName: payload.sourceTitle,
    uploadedAt: payload.createdAt,
    sourceDataset: preview.datasetReference,
    files: [preview]
  };
}

function pipelineDatasetLocalFilePreview(payload: PipelineDatasetHandoffPayload): PipelineLocalFilePreview {
  const columns = payload.table.columns.map((column) => ({
    key: column.id,
    label: column.label || column.id,
    type: pipelinePreviewColumnType(column.type),
    origin: payload.sourceTitle,
    sourceId: payload.sourceResourceId
  }));
  return {
    kind: "tabular",
    fileName: `${payload.datasetName}.dataset`,
    sizeBytes: Math.max(1024, Math.round((payload.table.totalRows || payload.table.rows.length) * Math.max(1, columns.length) * 96)),
    columns,
    rows: payload.table.rows.slice(0, 100).map((row) =>
      payload.table.columns.map((column) => String(row[column.id] ?? ""))
    ),
    rowCount: payload.table.totalRows || payload.table.rows.length,
    datasetName: payload.datasetName,
    datasetReference: {
      datasetId: payload.source === "dataset-preview" ? payload.datasetRid ?? payload.sourceResourceId : payload.sourceResourceId,
      ...(payload.source === "dataset-preview" && payload.sourceFileId ? { fileId: payload.sourceFileId } : {}),
      ...(payload.source === "dataset-preview" && payload.sourceFileName ? { fileName: payload.sourceFileName } : {}),
      ...(payload.source === "dataset-preview" && payload.sourceFileSha256 ? { fileSha256: payload.sourceFileSha256 } : {}),
      name: payload.sourceTitle,
      path: payload.source === "dataset-preview" ? payload.location ?? `${payload.projectId}/${payload.sourceTitle}` : `${payload.projectId}/${payload.sourceTitle}`,
      projectId: payload.projectId,
      resourceId: payload.sourceResourceId,
      resourceType: payload.source === "dataset-preview" ? payload.resourceType ?? "dataset" : "contour-analysis",
      sourceId: payload.source === "dataset-preview" ? payload.dataConnectionSourceId ?? payload.sourceResourceId : payload.sourceResourceId
    }
  };
}

function pipelinePreviewColumnType(type: DatasetPreviewTable["columns"][number]["type"]): string {
  if (type === "integer") return "Integer";
  if (type === "double") return "Double";
  if (type === "date") return "Date";
  return "String";
}

function storageSegment(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9:_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 96) || "contour";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isDatasetPreviewTable(value: unknown): value is DatasetPreviewTable {
  if (!isRecord(value) || !Array.isArray(value.columns) || !Array.isArray(value.rows)) return false;
  return value.columns.every((column) => isRecord(column) && typeof column.id === "string");
}
