import { describe, expect, it } from "vitest";
import {
  pipelinePreviewRequestWithSamplingStrategy,
  pipelineSamplingPreviewLimit,
  pipelineSamplingStrategyLabelKey,
  percentageSamplingStrategy,
  samplingPercentage,
  setPipelineSamplingStrategy
} from "./pipelineSamplingStrategyModel";

describe("pipelineSamplingStrategyModel", () => {
  it("stores explicit sampling strategies and omits the default none strategy", () => {
    expect(setPipelineSamplingStrategy({}, "sync-1", "firstRows")).toEqual({
      "sync-1": "firstRows"
    });
    expect(setPipelineSamplingStrategy({ "sync-1": "firstRows" }, "sync-1", "none")).toEqual({});
    expect(setPipelineSamplingStrategy({ "sync-1": "firstRows" }, "", "profiledRows")).toEqual({
      "sync-1": "firstRows"
    });
  });

  it("maps strategies to user-facing label keys", () => {
    expect(pipelineSamplingStrategyLabelKey("none")).toBe("pipeline.preview.noInputSampling");
    expect(pipelineSamplingStrategyLabelKey("firstRows")).toBe("pipeline.context.sampling.firstRows");
    expect(pipelineSamplingStrategyLabelKey("profiledRows")).toBe("pipeline.context.sampling.profiledRows");
  });

  it("maps sampling strategies onto preview request limits", () => {
    expect(pipelineSamplingPreviewLimit("none")).toBe(500);
    expect(pipelineSamplingPreviewLimit("none", 8)).toBe(8);
    expect(pipelineSamplingPreviewLimit("firstRows", 8)).toBe(5);
    expect(pipelineSamplingPreviewLimit("profiledRows", 8)).toBe(12);
    expect(pipelinePreviewRequestWithSamplingStrategy({
      nodeKind: "sync",
      syncId: "sync-1",
      limit: 8
    }, "profiledRows")).toEqual({
      nodeKind: "sync",
      syncId: "sync-1",
      limit: 12,
      samplingStrategy: "profiledRows"
    });
  });

  it("accepts governed percentage sampling presets", () => {
    const strategy = percentageSamplingStrategy(25);
    expect(strategy).toBe("percentage:25");
    expect(samplingPercentage(strategy)).toBe(25);
    expect(pipelinePreviewRequestWithSamplingStrategy({
      nodeKind: "sync",
      syncId: "sync-1"
    }, strategy)).toEqual({
      nodeKind: "sync",
      syncId: "sync-1",
      limit: 500,
      samplingStrategy: "percentage:25"
    });
  });
});
