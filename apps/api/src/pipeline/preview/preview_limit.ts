import { PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT } from "#shared/pipeline";

export function pipelinePreviewRowLimit(value: number | undefined): number {
  return Math.max(
    1,
    Math.min(
      PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT,
      Number.isFinite(value) ? value as number : PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT
    )
  );
}
