import { describe, expect, it } from "vitest";
import type { PipelineLocalTransformRecord } from "#shared/pipeline";
import { pipelineParameterUsageCount } from "./pipelineParameterUsageModel";

describe("pipelineParameterUsageCount", () => {
  it("counts parameter bindings without loading the transform execution engine", () => {
    const transforms: PipelineLocalTransformRecord[] = [{
      id: "transform-one",
      label: "Transform one",
      sourceNodeId: "source-one",
      createdAt: "2026-08-13T00:00:00.000Z",
      steps: [{
        id: "step-one",
        kind: "multiplyNumbers",
        columnKey: "amount",
        expressionValues: [
          { kind: "parameter", parameterId: "parameter-one" },
          { kind: "parameter", parameterId: "parameter-two" },
          { kind: "parameter", parameterId: "parameter-one" }
        ],
        outputColumnKey: "total"
      }],
      preview: {
        columns: [],
        datasetName: "Transform one",
        fileName: "transform-one.csv",
        kind: "tabular",
        rowCount: 0,
        sizeBytes: 0,
        rows: []
      }
    }];

    expect(pipelineParameterUsageCount("parameter-one", transforms)).toBe(2);
    expect(pipelineParameterUsageCount("missing", transforms)).toBe(0);
  });
});
