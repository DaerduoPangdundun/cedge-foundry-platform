import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { JoinConfig, JoinTransform } from "../core/pipelineTypes";

function isEmbeddingColumn(column: PipelinePreviewColumn): boolean {
  const type = column.type.toLowerCase();
  const key = column.key.toLowerCase();
  const label = column.label.toLowerCase();
  return type === "embeddedvector"
    || type.includes("embedding")
    || key.includes("embedding")
    || label.includes("embedding");
}

export function suggestedJoinKey(
  leftColumns: PipelinePreviewColumn[],
  rightColumns: PipelinePreviewColumn[]
): string | null {
  const rightKeys = new Set(rightColumns.map((column) => column.key));
  for (const key of ["variation_id", "customer_id", "product_id"]) {
    if (leftColumns.some((column) => column.key === key) && rightKeys.has(key)) return key;
  }
  return leftColumns.find((column) => rightKeys.has(column.key))?.key ?? null;
}

export function suggestedEmbeddingJoinKeys(
  leftColumns: PipelinePreviewColumn[],
  rightColumns: PipelinePreviewColumn[]
): { leftKey: string; rightKey: string } | null {
  const leftEmbeddingColumns = leftColumns.filter(isEmbeddingColumn);
  const rightEmbeddingColumns = rightColumns.filter(isEmbeddingColumn);
  if (!leftEmbeddingColumns.length || !rightEmbeddingColumns.length) return null;
  const rightEmbeddingKeys = new Set(rightEmbeddingColumns.map((column) => column.key));
  const sharedKey = leftEmbeddingColumns.find((column) => rightEmbeddingKeys.has(column.key))?.key;
  return {
    leftKey: sharedKey ?? leftEmbeddingColumns[0].key,
    rightKey: sharedKey ?? rightEmbeddingColumns[0].key
  };
}

export function defaultRightSelectedColumnKeys(
  leftColumns: PipelinePreviewColumn[],
  rightColumns: PipelinePreviewColumn[],
  config: Pick<JoinConfig, "rightKey" | "rightPrefix">
): string[] {
  const leftKeys = new Set(leftColumns.map((column) => column.key));
  return rightColumns.flatMap((column) => {
    if (config.rightKey !== "auto" && column.key === config.rightKey) return [];
    if (!config.rightPrefix && config.rightKey === "auto" && leftKeys.has(column.key)) return [];
    return [column.key];
  });
}

export function selectedRightColumnKeys(
  leftColumns: PipelinePreviewColumn[],
  rightColumns: PipelinePreviewColumn[],
  config: JoinConfig | JoinTransform
): string[] {
  const rightKeys = new Set(rightColumns.map((column) => column.key));
  if (config.rightSelectedColumnKeys) {
    return config.rightSelectedColumnKeys.filter((key) => rightKeys.has(key));
  }
  return defaultRightSelectedColumnKeys(leftColumns, rightColumns, config);
}
