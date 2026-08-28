import type { PipelinePreviewColumn } from "#shared/pipeline";
import { pipelineTransformFileName } from "./pipelineLocalFileNames";
import type {
  NodePosition,
  PipelineLocalTransformRecord,
  PipelineNode,
  PipelineTransformStep
} from "../core/pipelineTypes";

export type PipelineLocalTransformCommitInput = {
  sourceNodeId: string;
  label: string;
  steps: PipelineTransformStep[];
  columns: PipelinePreviewColumn[];
  rows: string[][];
  rowCount: number;
  parameterDigest?: string;
  customFunctionDigest?: string;
};

function estimatedPreviewSizeBytes(columns: PipelinePreviewColumn[], rows: string[][]): number {
  const headerBytes = columns.reduce((total, column) => total + column.label.length + column.type.length + 2, 0);
  const rowBytes = rows.reduce((total, row) => total + row.reduce((rowTotal, value) => rowTotal + value.length + 1, 0), 0);
  return Math.max(128, headerBytes + rowBytes);
}

function fallbackColumnsFromTransformSteps(steps: PipelineTransformStep[]): PipelinePreviewColumn[] {
  const selectStep = steps.find((step) => step.kind === "selectColumns");
  const selectedKeys = selectStep?.dropColumnKeys?.length ? selectStep.dropColumnKeys : selectStep?.columnKey ? [selectStep.columnKey] : [];
  return Array.from(new Set(selectedKeys.filter((key) => key.trim()))).map((key) => ({
    key,
    label: key,
    type: "String"
  }));
}

export function localTransformNodeId(sourceNodeId: string): string {
  return `local-transform:${sourceNodeId}`;
}

export function isLocalTransformNodeId(nodeId: string | undefined): boolean {
  return Boolean(nodeId?.startsWith("local-transform:"));
}

export function modelBatchInferenceStep(steps: readonly PipelineTransformStep[] | undefined): PipelineTransformStep | null {
  return steps?.find((step) => step.kind === "batchInference") ?? null;
}

export function localTransformRecordFromCommit(input: {
  commit: PipelineLocalTransformCommitInput;
  sourceNode: PipelineNode | null;
  existingRecord?: PipelineLocalTransformRecord;
  defaultTransformPathName: string;
  createdAt?: string;
}): PipelineLocalTransformRecord | null {
  const sourcePreview = input.sourceNode?.localPreview;
  const supportsFileTransform = input.commit.steps.some((step) => step.kind === "extractJsonRows" || step.kind === "extractTextFromImage" || step.kind === "imageToEmbeddings");
  if (!input.sourceNode || (sourcePreview?.kind === "unstructured" && !supportsFileTransform)) return null;
  const sourceLabel = input.sourceNode.label.trim();
  const commitColumns = input.commit.columns.length
    ? input.commit.columns
    : fallbackColumnsFromTransformSteps(input.commit.steps);
  const label = input.sourceNode.kind === "join"
    ? input.commit.label.trim() || input.defaultTransformPathName
    : sourceLabel
    ? sourceLabel.toLowerCase().startsWith("clean ") ? sourceLabel : `clean ${sourceLabel}`
    : input.commit.label.trim() || input.defaultTransformPathName;
  return {
    id: localTransformNodeId(input.commit.sourceNodeId),
    sourceNodeId: input.commit.sourceNodeId,
    label,
    createdAt: input.existingRecord?.createdAt ?? input.createdAt ?? new Date().toISOString(),
    steps: input.commit.steps,
    ...(input.commit.parameterDigest ? { parameterDigest: input.commit.parameterDigest } : {}),
    ...(input.commit.customFunctionDigest ? { customFunctionDigest: input.commit.customFunctionDigest } : {}),
    ...(input.existingRecord?.checkpoint ? { checkpoint: input.existingRecord.checkpoint } : {}),
    preview: {
      ...(sourcePreview ?? {
        kind: "tabular" as const,
        fileName: pipelineTransformFileName(sourceLabel || input.defaultTransformPathName),
        sizeBytes: estimatedPreviewSizeBytes(commitColumns, input.commit.rows),
        columns: [],
        rows: [],
        rowCount: 0,
        datasetName: sourceLabel || input.defaultTransformPathName
      }),
      kind: "tabular",
      fileName: pipelineTransformFileName(label),
      columns: commitColumns,
      rows: input.commit.rows,
      rowCount: input.commit.rowCount,
      datasetName: label
    }
  };
}

export function renamedLocalTransformRecord(record: PipelineLocalTransformRecord, name: string): PipelineLocalTransformRecord {
  return {
    ...record,
    label: name,
    preview: {
      ...record.preview,
      fileName: pipelineTransformFileName(name),
      datasetName: name
    }
  };
}

export function siblingOutputPositionAfterLocalTransformCommit(
  sourceNode: PipelineNode,
  siblingOutputPosition: NodePosition | undefined
): NodePosition | null {
  if (!siblingOutputPosition) return null;
  const nextY = Math.min(86, (sourceNode.y ?? siblingOutputPosition.y) + 9);
  if (Math.abs(siblingOutputPosition.y - nextY) < 0.1) return null;
  return {
    ...siblingOutputPosition,
    y: nextY
  };
}
