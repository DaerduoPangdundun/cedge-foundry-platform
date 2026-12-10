import type { PipelineGraphJoinTransform, PipelinePreviewColumn } from "../../pipeline.js";

function normalizedJoinKey(value: string): string {
  return value.trim().normalize("NFKC").toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_|_$/gu, "");
}

function joinColumnAliases(column: PipelinePreviewColumn): Set<string> {
  return new Set([column.key, column.label, column.sourceField ?? ""].map(normalizedJoinKey).filter(Boolean));
}

function joinColumnIndex(columns: PipelinePreviewColumn[], requested: string): number {
  const exact = columns.findIndex((column) => column.key === requested);
  if (exact >= 0) return exact;
  const label = columns.findIndex((column) => column.label === requested || column.sourceField === requested);
  if (label >= 0) return label;
  const normalized = normalizedJoinKey(requested);
  return columns.findIndex((column) => joinColumnAliases(column).has(normalized));
}

function configuredJoinKey(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.toLocaleLowerCase() !== "auto" ? trimmed : undefined;
}

export function pipelineRelationalJoinKeyIndexes(
  leftColumns: PipelinePreviewColumn[],
  rightColumns: PipelinePreviewColumn[],
  join: { leftKey?: string; rightKey?: string }
): { left: number; right: number } | null {
  const leftKey = configuredJoinKey(join.leftKey);
  const rightKey = configuredJoinKey(join.rightKey);
  const leftRequested = leftKey || rightKey;
  const rightRequested = rightKey || leftKey;
  if (leftRequested && rightRequested) {
    const left = joinColumnIndex(leftColumns, leftRequested);
    const right = joinColumnIndex(rightColumns, rightRequested);
    return left >= 0 && right >= 0 ? { left, right } : null;
  }
  for (let left = 0; left < leftColumns.length; left += 1) {
    const aliases = joinColumnAliases(leftColumns[left]!);
    const right = rightColumns.findIndex((column) => [...joinColumnAliases(column)].some((alias) => aliases.has(alias)));
    if (right >= 0) return { left, right };
  }
  return null;
}

export function pipelineRelationalJoinRows(
  leftRows: string[][],
  rightRows: string[][],
  keyIndexes: { left: number; right: number },
  joinType: Exclude<PipelineGraphJoinTransform["joinType"], "knn">,
  leftWidth: number,
  rightWidth: number,
  rightProjection?: number[]
): string[][] {
  const matchesByKey = new Map<string, number[]>();
  for (const [index, row] of rightRows.entries()) {
    const key = row[keyIndexes.right];
    if (!key) continue;
    const indexes = matchesByKey.get(key) ?? [];
    indexes.push(index);
    matchesByKey.set(key, indexes);
  }
  const blankLeft = Array<string>(leftWidth).fill("");
  const blankRight = Array<string>(rightProjection?.length ?? rightWidth).fill("");
  const projectRight = (row: string[]) => rightProjection ? rightProjection.map((index) => row[index] ?? "") : row;
  const matchedRight = new Set<number>();
  const rows: string[][] = [];
  for (const leftRow of leftRows) {
    const key = leftRow[keyIndexes.left];
    const matches = key ? matchesByKey.get(key) ?? [] : [];
    if (matches.length) {
      for (const index of matches) {
        matchedRight.add(index);
        rows.push([...leftRow, ...projectRight(rightRows[index]!)]);
      }
    } else if (joinType === "left" || joinType === "full") {
      rows.push([...leftRow, ...blankRight]);
    }
  }
  if (joinType === "right" || joinType === "full") {
    for (const [index, row] of rightRows.entries()) {
      if (!matchedRight.has(index)) rows.push([...blankLeft, ...projectRight(row)]);
    }
  }
  return rows;
}

export function pipelineDefaultRightJoinColumnKeys(
  leftColumns: PipelinePreviewColumn[],
  rightColumns: PipelinePreviewColumn[],
  config: Pick<PipelineGraphJoinTransform, "rightKey" | "rightPrefix">
): string[] {
  const leftKeys = new Set(leftColumns.map((column) => column.key));
  return rightColumns.filter((column) => config.rightKey === "auto"
    ? Boolean(config.rightPrefix) || !leftKeys.has(column.key)
    : column.key !== config.rightKey).map((column) => column.key);
}
