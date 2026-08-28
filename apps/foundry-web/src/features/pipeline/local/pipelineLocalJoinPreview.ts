import type {
  PipelinePreviewColumn,
  PipelinePreviewResponse
} from "#shared/pipeline";
import { selectedRightColumnKeys } from "../domain/pipelineJoinModel";
import { pipelineTransformFileName } from "./pipelineLocalFileNames";
import type {
  JoinConfig,
  JoinTransform,
  PipelineLocalFilePreview,
  PipelineNode
} from "../core/pipelineTypes";

function previewForLocalJoinNode(node: PipelineNode | null): PipelineLocalFilePreview | null {
  return node?.localPreview?.kind === "tabular" ? node.localPreview : null;
}

function prefixedJoinColumn(column: PipelinePreviewColumn, prefix: string): PipelinePreviewColumn {
  if (!prefix) return column;
  return {
    ...column,
    key: `${prefix}${column.key}`,
    label: `${prefix}${column.label}`
  };
}

function parseVectorCell(value: string | undefined): number[] {
  if (!value) return [];
  const trimmed = value.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => typeof item === "number" ? item : Number(item))
        .filter((item) => Number.isFinite(item));
    }
  } catch {
    // Fall back to a permissive parser for compact preview vectors.
  }
  return trimmed
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .split(/[\s,]+/)
    .map((item) => Number(item))
    .filter((item) => Number.isFinite(item));
}

function cosineSimilarity(left: number[], right: number[]): number | null {
  const length = Math.min(left.length, right.length);
  if (!length) return null;
  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;
  for (let index = 0; index < length; index += 1) {
    const leftValue = left[index];
    const rightValue = right[index];
    dot += leftValue * rightValue;
    leftMagnitude += leftValue * leftValue;
    rightMagnitude += rightValue * rightValue;
  }
  if (!leftMagnitude || !rightMagnitude) return null;
  return dot / (Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude));
}

function formattedSimilarity(value: number | null): string {
  return value === null ? "" : value.toFixed(4);
}

function resolvedKnnKeyIndex(columns: PipelinePreviewColumn[], configuredKey: string): number {
  const explicitIndex = columns.findIndex((column) => column.key === configuredKey);
  if (explicitIndex >= 0) return explicitIndex;
  return columns.findIndex((column) => {
    const type = column.type.toLowerCase();
    const key = column.key.toLowerCase();
    return type === "embeddedvector" || type.includes("embedding") || key.includes("embedding");
  });
}

export function buildLocalJoinPreviewFile(
  label: string,
  config: JoinConfig | JoinTransform,
  leftNode: PipelineNode,
  rightNode: PipelineNode
): PipelineLocalFilePreview | null {
  const leftPreview = previewForLocalJoinNode(leftNode);
  const rightPreview = previewForLocalJoinNode(rightNode);
  if (!leftPreview || !rightPreview) return null;
  const rightKeySet = new Set(selectedRightColumnKeys(leftPreview.columns, rightPreview.columns, config));
  const rightColumns = rightPreview.columns
    .filter((column) => rightKeySet.has(column.key))
    .map((column) => prefixedJoinColumn(column, config.rightPrefix ?? ""));
  const columns = [...leftPreview.columns, ...rightColumns];
  const rightColumnIndexes = rightPreview.columns.flatMap((column, index) => rightKeySet.has(column.key) ? [index] : []);
  if (config.joinType === "knn") {
    const leftKeyIndex = resolvedKnnKeyIndex(leftPreview.columns, config.leftKey);
    const rightKeyIndex = resolvedKnnKeyIndex(rightPreview.columns, config.rightKey);
    const neighborCount = Math.max(1, Math.min(20, Math.round(config.neighborCount ?? 1)));
    const scoreColumnKey = config.distanceOutputColumnKey || "similarity_score";
    const scoreColumn: PipelinePreviewColumn = {
      key: scoreColumnKey,
      label: scoreColumnKey,
      type: "Double"
    };
    const knnColumns = [...leftPreview.columns, scoreColumn, ...rightColumns];
    const joinedRows = leftPreview.rows.flatMap((leftRow) => {
      if (leftKeyIndex < 0 || rightKeyIndex < 0) {
        return [[
          ...leftPreview.columns.map((_, index) => leftRow[index] ?? ""),
          "",
          ...rightColumnIndexes.map(() => "")
        ]];
      }
      const leftVector = parseVectorCell(leftRow[leftKeyIndex]);
      const ranked = rightPreview.rows
        .map((rightRow) => ({
          rightRow,
          score: cosineSimilarity(leftVector, parseVectorCell(rightRow[rightKeyIndex]))
        }))
        .filter((item): item is { rightRow: string[]; score: number } => item.score !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, neighborCount);
      if (!ranked.length) {
        return [[
          ...leftPreview.columns.map((_, index) => leftRow[index] ?? ""),
          "",
          ...rightColumnIndexes.map(() => "")
        ]];
      }
      return ranked.map(({ rightRow, score }) => [
        ...leftPreview.columns.map((_, index) => leftRow[index] ?? ""),
        formattedSimilarity(score),
        ...rightColumnIndexes.map((index) => rightRow[index] ?? "")
      ]);
    });
    const rows = joinedRows.slice(0, 50);
    return {
      kind: "tabular",
      fileName: pipelineTransformFileName(label),
      sizeBytes: rows.reduce((total, row) => total + row.join(",").length + 1, 0),
      columns: knnColumns,
      rows,
      rowCount: joinedRows.length,
      datasetName: label
    };
  }
  const leftKeyIndex = leftPreview.columns.findIndex((column) => column.key === config.leftKey);
  const rightKeyIndex = rightPreview.columns.findIndex((column) => column.key === config.rightKey);
  const rightRowsByKey = new Map<string, string[][]>();
  if (leftKeyIndex >= 0 && rightKeyIndex >= 0) {
    for (const rightRow of rightPreview.rows) {
      const key = rightRow[rightKeyIndex] ?? "";
      rightRowsByKey.set(key, [...rightRowsByKey.get(key) ?? [], rightRow]);
    }
  }
  const joinedRows = leftPreview.rows.flatMap((leftRow) => {
    const matchedRightRows = leftKeyIndex >= 0 && rightKeyIndex >= 0
      ? rightRowsByKey.get(leftRow[leftKeyIndex] ?? "") ?? []
      : [];
    if (!matchedRightRows.length) {
      if (config.joinType === "inner") return [];
      return [[
        ...leftPreview.columns.map((_, index) => leftRow[index] ?? ""),
        ...rightColumnIndexes.map(() => "")
      ]];
    }
    return matchedRightRows.map((rightRow) => [
      ...leftPreview.columns.map((_, index) => leftRow[index] ?? ""),
      ...rightColumnIndexes.map((index) => rightRow[index] ?? "")
    ]);
  });
  const rowCount = Math.max(joinedRows.length, leftPreview.rowCount);
  const rows = joinedRows.slice(0, 50);
  return {
    kind: "tabular",
    fileName: pipelineTransformFileName(label),
    sizeBytes: rows.reduce((total, row) => total + row.join(",").length + 1, 0),
    columns,
    rows,
    rowCount,
    datasetName: label
  };
}

export function buildLocalJoinPreviewResponse(
  config: JoinConfig,
  leftNode: PipelineNode,
  rightNode: PipelineNode
): PipelinePreviewResponse | null {
  const label = config.label?.trim() || "Join";
  const preview = buildLocalJoinPreviewFile(label, config, leftNode, rightNode);
  const leftPreview = previewForLocalJoinNode(leftNode);
  const rightPreview = previewForLocalJoinNode(rightNode);
  if (!preview || !leftPreview || !rightPreview) return null;
  return {
    ok: true,
    kind: "pipeline_preview",
    generatedAt: new Date().toISOString(),
    nodeKind: "join",
    title: label,
    datasetName: preview.datasetName,
    columns: preview.columns,
    rows: preview.rows,
    rowCount: preview.rowCount,
    masked: false,
    inputs: {
      left: { sourceId: leftNode.sourceId ?? leftNode.id, columns: leftPreview.columns },
      right: { sourceId: rightNode.sourceId ?? rightNode.id, columns: rightPreview.columns }
    },
    provenance: {
      provider: "derived_join_preview",
      actionable: true,
      actionability: "actionable_snapshot",
      sourceIds: [leftNode.sourceId ?? leftNode.id, rightNode.sourceId ?? rightNode.id],
      syncIds: [leftNode.syncId, rightNode.syncId].filter((value): value is string => Boolean(value)),
      security: { markings: [] },
      diagnostics: [
        config.joinType === "knn"
          ? `Local KNN join keys: ${config.leftKey} ~= ${config.rightKey}`
          : `Local join keys: ${config.leftKey} = ${config.rightKey}`
      ]
    }
  };
}
