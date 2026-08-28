import type { PipelineTransformCastType } from "../core/pipelineTypes";

export function pipelineCastCell(value: string, castType: PipelineTransformCastType): string {
  const trimmed = value.trim();
  if (castType === "Double" || castType === "Integer" || castType === "Long") {
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) return "";
    if (castType === "Double") return Number.isInteger(numeric) ? String(numeric) : String(numeric);
    return String(Math.trunc(numeric));
  }
  if (castType === "Boolean") {
    const lowered = trimmed.toLowerCase();
    if (["true", "1", "yes", "y"].includes(lowered)) return "true";
    if (["false", "0", "no", "n"].includes(lowered)) return "false";
    return "";
  }
  if (castType === "Date") {
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? "" : new Date(parsed).toISOString().slice(0, 10);
  }
  if (castType === "Timestamp") {
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? "" : new Date(parsed).toISOString();
  }
  return trimmed;
}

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
