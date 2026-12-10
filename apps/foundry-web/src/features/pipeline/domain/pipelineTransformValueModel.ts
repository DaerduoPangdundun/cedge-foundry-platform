export { pipelineCastCell } from "#shared/pipeline";

export function pipelineNumericCell(value: string): number | null {
  const numeric = Number(value.trim());
  return Number.isFinite(numeric) ? numeric : null;
}

export function formatPipelineNumericCell(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(6)));
}

export function pipelineGroupKeyForRow(row: string[], indexes: number[]): string {
  return JSON.stringify(indexes.map((index) => row[index] ?? ""));
}
