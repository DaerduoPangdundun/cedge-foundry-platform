const PIPELINE_PREVIEW_ROW_COUNT_STORAGE_KEY = "foundry.pipeline.preview.calculate-row-count";

export function readPipelinePreviewRowCountPreference(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(PIPELINE_PREVIEW_ROW_COUNT_STORAGE_KEY) === "true";
}

export function writePipelinePreviewRowCountPreference(enabled: boolean): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(PIPELINE_PREVIEW_ROW_COUNT_STORAGE_KEY, String(enabled));
}
