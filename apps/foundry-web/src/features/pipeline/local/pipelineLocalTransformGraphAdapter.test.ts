import { describe, expect, it } from "vitest";
import {
  localTransformEdgesFromRecords,
  localTransformNodesFromRecords
} from "./pipelineLocalTransformGraphAdapter";
import type {
  PipelineLocalTransformRecord,
  PipelineNode
} from "../core/pipelineTypes";

function sourceNode(): PipelineNode {
  return {
    id: "source-1",
    kind: "source",
    label: "Orders",
    subtitle: "local",
    status: "ready",
    x: 20,
    y: 30,
    payload: {} as PipelineNode["payload"],
    localResourceId: "resource-1",
    localResourceName: "Orders",
    provenance: {
      sourceContract: "test",
      confidence: "derived"
    }
  };
}

function transformRecord(): PipelineLocalTransformRecord {
  return {
    id: "local-transform:source-1",
    sourceNodeId: "source-1",
    label: "Yield scoring",
    createdAt: "2026-06-03T00:00:00.000Z",
    steps: [{
      id: "batch-inference",
      kind: "batchInference",
      columnKey: "input_df",
      modelId: "yield-model",
      modelName: "Yield model",
      modelVersionId: "v2",
      missingParameterIds: ["soil_nitrogen_ppm"]
    }],
    preview: {
      kind: "tabular",
      fileName: "yield_scoring.transform",
      sizeBytes: 64,
      columns: [{ key: "field_id", label: "field_id", type: "String" }],
      rows: [["FLD-01001"]],
      rowCount: 1,
      datasetName: "Yield scoring"
    }
  };
}

describe("pipelineLocalTransformGraphAdapter", () => {
  it("materializes batch inference transform nodes and edges from records", () => {
    const source = sourceNode();
    const record = transformRecord();
    const nodes = localTransformNodesFromRecords([record], [source]);
    const edges = localTransformEdgesFromRecords([record], [source]);

    expect(nodes[0]).toMatchObject({
      id: "local-transform:source-1",
      kind: "sync",
      label: "Yield scoring",
      status: "partial",
      subtitle: "Yield model",
      sourceId: "source-1",
      syncId: "local-transform:source-1",
      localResourceId: "resource-1",
      provenance: {
        sourceContract: "model_studio_batch_inference"
      }
    });
    expect(nodes[0]?.payload).toMatchObject({
      status: "partial",
      tools: ["model-batch-inference"]
    });
    expect(edges).toEqual([{
      id: "source-1->local-transform:source-1",
      from: "source-1",
      to: "local-transform:source-1",
      status: "ready",
      relationType: "transform_reads_input",
      provenance: {
        sourceContract: "local_pipeline_transform",
        confidence: "derived"
      }
    }]);
  });

  it("materializes a continuous transform chain even when records are not ordered", () => {
    const source = sourceNode();
    const first = transformRecord();
    const second: PipelineLocalTransformRecord = {
      ...transformRecord(),
      id: "local-transform:local-transform:source-1",
      sourceNodeId: first.id,
      label: "Published yield scoring",
      steps: [{
        id: "trim-field-id",
        kind: "trimWhitespace",
        columnKey: "field_id",
        outputColumnKey: "field_id"
      }]
    };

    const nodes = localTransformNodesFromRecords([second, first], [source]);
    const edges = localTransformEdgesFromRecords([second, first], [source]);

    expect(nodes.map((node) => node.id)).toEqual([
      "local-transform:source-1",
      "local-transform:local-transform:source-1"
    ]);
    expect(nodes[1]).toMatchObject({
      sourceId: "local-transform:source-1",
      subtitle: "Yield scoring"
    });
    expect(edges).toEqual([
      expect.objectContaining({
        from: "source-1",
        to: "local-transform:source-1"
      }),
      expect.objectContaining({
        from: "local-transform:source-1",
        to: "local-transform:local-transform:source-1"
      })
    ]);
  });
});
