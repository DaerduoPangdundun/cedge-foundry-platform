// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import {
  readPipelinePreviewRowCountPreference,
  writePipelinePreviewRowCountPreference
} from "./pipelinePreviewRowCountPreference";

describe("pipeline preview row count preference", () => {
  beforeEach(() => window.localStorage.clear());

  it("is disabled until the user enables it", () => {
    expect(readPipelinePreviewRowCountPreference()).toBe(false);
  });

  it("persists the user-level choice across preview panels", () => {
    writePipelinePreviewRowCountPreference(true);
    expect(readPipelinePreviewRowCountPreference()).toBe(true);
    writePipelinePreviewRowCountPreference(false);
    expect(readPipelinePreviewRowCountPreference()).toBe(false);
  });
});
