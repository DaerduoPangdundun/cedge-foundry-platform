import { describe, expect, it } from "vitest";
import {
  localOutputEdgesFromRecords,
  localOutputNodesFromRecords
} from "./pipelineLocalOutputGraphAdapter";
import type {
  PipelineLocalOutputRecord,
  PipelineNode
} from "../core/pipelineTypes";

const preview: PipelineLocalOutputRecord["preview"] = {
  kind: "tabular",
  fileName: "yield.csv",
  sizeBytes: 64,
  columns: [{ key: "yield", label: "yield", type: "Double" }],
  rows: [["164.2"]],
  rowCount: 1,
  datasetName: "Yield output"
};

function sourceNode(): PipelineNode {
  return {
    id: "local-transform:source-1",
    kind: "sync",
    label: "Yield scoring",
    subtitle: "Yield model",
    status: "ready",
    x: 62,
    y: 40,
    payload: {} as PipelineNode["payload"],
    localPreview: preview,
    localTransform: {
      sourceNodeId: "source-1",
      steps: [{
        id: "batch-inference",
        kind: "batchInference",
        columnKey: "input_df",
        modelId: "yield-model",
        modelName: "Yield model",
        modelVersionId: "v2"
      }]
    },
    provenance: {
      sourceContract: "test",
      confidence: "derived"
    }
  };
}

describe("pipelineLocalOutputGraphAdapter", () => {
  it("materializes model output nodes and edges from local output records", () => {
    const source = sourceNode();
    const output: PipelineLocalOutputRecord = {
      id: "local-output:local-transform:source-1",
      sourceNodeId: source.id,
      targetName: "Yield output",
      createdAt: "2026-06-03T00:00:00.000Z",
      preview,
      ontologyOutput: {
        objectTypeName: "Yield Prediction",
        primaryKeyColumnKey: "yield"
      }
    };
    const nodes = localOutputNodesFromRecords([output], [source], "dirty", new Set([source.id]));
    const edges = localOutputEdgesFromRecords([output], [source, ...nodes]);

    expect(nodes[0]).toMatchObject({
      id: "local-output:local-transform:source-1",
      kind: "output",
      label: "Yield output",
      subtitle: "Changes not deployed",
      status: "partial",
      trainedModelOutput: true,
      provenance: {
        sourceContract: "model_studio_batch_output"
      },
      payload: {
        ontologyOutput: {
          objectTypeName: "Yield Prediction"
        }
      },
      y: 49
    });
    expect(edges).toEqual([{
      id: "local-transform:source-1->local-output:local-transform:source-1:output",
      from: "local-transform:source-1",
      to: "local-output:local-transform:source-1",
      status: "ready",
      relationType: "sync_materializes_output",
      provenance: {
        sourceContract: "local_pipeline_output",
        confidence: "derived"
      }
    }]);
  });

  it("preserves a direct governed sync on a local output for deployment scoping", () => {
    const source: PipelineNode = {
      ...sourceNode(),
      id: "sync:weather",
      syncId: "weather",
      localTransform: undefined,
      payload: { id: "weather", sourceId: "source-weather" } as PipelineNode["payload"]
    };
    const output: PipelineLocalOutputRecord = {
      id: "local-output:weather",
      sourceNodeId: source.id,
      targetName: "Weather output",
      createdAt: "2026-07-21T00:00:00.000Z",
      preview
    };

    const [node] = localOutputNodesFromRecords([output], [source], "dirty");

    expect((node.payload as { syncs: Array<{ id: string }> }).syncs).toEqual([
      expect.objectContaining({ id: "weather", sourceId: "source-weather" })
    ]);
  });

  it("preserves the governed upstream sync through a local transform", () => {
    const governedSync: PipelineNode = {
      ...sourceNode(),
      id: "sync:departures",
      syncId: "departures",
      localTransform: undefined,
      payload: { id: "departures", sourceId: "source-departures" } as PipelineNode["payload"]
    };
    const transform: PipelineNode = {
      ...sourceNode(),
      id: "local-transform:sync:departures",
      localTransform: {
        sourceNodeId: governedSync.id,
        steps: [{ id: "select", kind: "selectColumns", columnKey: "vesselName", dropColumnKeys: [] }]
      }
    };
    const output: PipelineLocalOutputRecord = {
      id: "local-output:departures",
      sourceNodeId: transform.id,
      targetName: "Clean departures",
      createdAt: "2026-07-21T00:00:00.000Z",
      preview
    };

    const [node] = localOutputNodesFromRecords([output], [governedSync, transform], "dirty");

    expect((node.payload as { syncs: Array<{ id: string }> }).syncs).toEqual([
      expect.objectContaining({ id: "departures", sourceId: "source-departures" })
    ]);
  });
});
