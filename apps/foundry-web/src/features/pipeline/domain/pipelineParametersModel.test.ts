import { describe, expect, it } from "vitest";
import type {
  PipelineLocalOutputRecord,
  PipelineLocalTransformRecord,
  PipelineParameterDefinition
} from "#shared/pipeline";
import { pipelineParametersFingerprint } from "#shared/pipeline_parameters";
import type { PipelineNode } from "../core/pipelineTypes";
import { recomputePipelineParameterizedRecords } from "./pipelineParametersModel";

const sourceNode = {
  id: "source-1",
  kind: "source",
  label: "Orders",
  status: "ready",
  payload: {},
  provenance: { sourceContract: "test", confidence: "derived" },
  localPreview: {
    kind: "tabular",
    fileName: "orders.csv",
    sizeBytes: 64,
    columns: [
      { key: "amount", label: "Amount", type: "Double" },
      { key: "currency", label: "Currency", type: "String" }
    ],
    rows: [["3", "USD"]],
    rowCount: 1,
    datasetName: "Orders"
  }
} as PipelineNode;

const transform: PipelineLocalTransformRecord = {
  id: "transform-1",
  sourceNodeId: "source-1",
  label: "Converted",
  createdAt: "2026-07-29T00:00:00.000Z",
  steps: [{
    id: "multiply-1",
    kind: "multiplyNumbers",
    columnKey: "amount",
    expressionValues: [
      { kind: "column", columnKey: "amount" },
      { kind: "parameter", parameterId: "rate" }
    ],
    outputColumnKey: "converted"
  }],
  preview: sourceNode.localPreview!
};

const output: PipelineLocalOutputRecord = {
  id: "output-1",
  sourceNodeId: "transform-1",
  targetName: "Converted orders",
  createdAt: "2026-07-29T00:00:00.000Z",
  preview: sourceNode.localPreview!
};

describe("recomputePipelineParameterizedRecords", () => {
  it("recomputes parameterized transforms and downstream outputs with one digest", () => {
    const parameters: PipelineParameterDefinition[] = [{
      id: "rate",
      name: "Rate",
      kind: "constant",
      valueType: "Double",
      value: 2
    }];
    const result = recomputePipelineParameterizedRecords({
      graphNodes: [sourceNode],
      localOutputs: [output],
      localTransforms: [transform],
      parameters
    });
    const digest = pipelineParametersFingerprint(parameters);

    expect(result.localTransforms[0]?.parameterDigest).toBe(digest);
    expect(result.localTransforms[0]?.preview.rows).toEqual([["6", "3", "USD"]]);
    expect(result.localOutputs[0]?.parameterDigest).toBe(digest);
    expect(result.localOutputs[0]?.preview.rows).toEqual([["6", "3", "USD"]]);
    expect(result.staleTransformIds).toEqual([]);
    expect(result.staleOutputIds).toEqual([]);
  });

  it("clears the digest and reports stale nodes when the source preview is unavailable", () => {
    const result = recomputePipelineParameterizedRecords({
      graphNodes: [],
      localOutputs: [{ ...output, parameterDigest: "old" }],
      localTransforms: [{ ...transform, parameterDigest: "old" }],
      parameters: [{
        id: "rate",
        name: "Rate",
        kind: "constant",
        valueType: "Double",
        value: 4
      }]
    });

    expect(result.localTransforms[0]?.parameterDigest).toBeUndefined();
    expect(result.localOutputs[0]?.parameterDigest).toBeUndefined();
    expect(result.staleTransformIds).toEqual(["transform-1"]);
    expect(result.staleOutputIds).toEqual(["output-1"]);
  });
});
