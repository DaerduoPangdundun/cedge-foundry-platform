// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import {
  PIPELINE_PREVIEW_BEHAVIOR_STORAGE_KEY,
  readPipelinePreviewBehavior,
  writePipelinePreviewBehavior
} from "./pipelinePreviewPreference";

describe("pipeline preview behavior preference", () => {
  beforeEach(() => window.localStorage.clear());

  it("defaults to automatic and persists an explicit confirmation choice", () => {
    expect(readPipelinePreviewBehavior()).toBe("automatic");

    writePipelinePreviewBehavior("confirmation");

    expect(window.localStorage.getItem(PIPELINE_PREVIEW_BEHAVIOR_STORAGE_KEY)).toBe("confirmation");
    expect(readPipelinePreviewBehavior()).toBe("confirmation");
  });

  it("fails closed to automatic for unknown stored values", () => {
    window.localStorage.setItem(PIPELINE_PREVIEW_BEHAVIOR_STORAGE_KEY, "unsupported");

    expect(readPipelinePreviewBehavior()).toBe("automatic");
  });
});
