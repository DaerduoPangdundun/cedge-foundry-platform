import { describe, expect, it } from "vitest";
import type { PipelineLocalTransformRecord } from "../core/pipelineTypes";
import { pipelineTransformsWithCheckpointStrategy } from "./pipelineCheckpointModel";

const transform = {
  id: "transform",
  sourceNodeId: "source",
  label: "Clean",
  createdAt: "2026-07-30T00:00:00.000Z",
  steps: [],
  preview: {
    kind: "tabular",
    fileName: "clean.csv",
    sizeBytes: 1,
    columns: [],
    rows: [],
    rowCount: 0,
    datasetName: "Clean"
  }
} satisfies PipelineLocalTransformRecord;

describe("pipelineCheckpointModel", () => {
  it("marks, changes, and unmarks a transform checkpoint", () => {
    const marked = pipelineTransformsWithCheckpointStrategy([transform], "transform", "shortTermDisk");
    expect(marked[0]?.checkpoint).toEqual({ strategy: "shortTermDisk" });
    const inMemory = pipelineTransformsWithCheckpointStrategy(marked, "transform", "memory");
    expect(inMemory[0]?.checkpoint).toEqual({ strategy: "memory" });
    expect(pipelineTransformsWithCheckpointStrategy(inMemory, "transform", null)[0]?.checkpoint).toBeUndefined();
  });
});
