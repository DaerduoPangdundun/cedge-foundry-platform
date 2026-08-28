import { describe, expect, it } from "vitest";
import { ApiError } from "../../../shared/api";
import { pipelineVersionControlErrorNoticeKey } from "./usePipelineVersionControlController";

describe("usePipelineVersionControlController", () => {
  it("localizes only stale branch-head conflicts", () => {
    expect(pipelineVersionControlErrorNoticeKey(new ApiError(
      "pipeline branch feature/orders changed since it was loaded; reload before saving",
      409,
      {
        error: "pipeline branch feature/orders changed since it was loaded; reload before saving"
      }
    ))).toBe("pipeline.versionControl.branchVersionConflict");
    expect(pipelineVersionControlErrorNoticeKey(new ApiError(
      "pipeline branch main requires a proposal",
      409,
      { error: "pipeline branch main requires a proposal" }
    ))).toBeNull();
  });
});
