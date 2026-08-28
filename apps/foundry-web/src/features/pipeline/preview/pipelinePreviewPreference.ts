export type PipelinePreviewBehavior = "automatic" | "confirmation";

export const PIPELINE_PREVIEW_BEHAVIOR_STORAGE_KEY = "foundry.pipeline.preview.behavior";

export function readPipelinePreviewBehavior(): PipelinePreviewBehavior {
  if (typeof window === "undefined") return "automatic";
  try {
    return window.localStorage.getItem(PIPELINE_PREVIEW_BEHAVIOR_STORAGE_KEY) === "confirmation"
      ? "confirmation"
      : "automatic";
  } catch {
    return "automatic";
  }
}

export function writePipelinePreviewBehavior(behavior: PipelinePreviewBehavior): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PIPELINE_PREVIEW_BEHAVIOR_STORAGE_KEY, behavior);
  } catch {
    // Browser storage is a convenience preference; preview execution remains usable if it is unavailable.
  }
}
