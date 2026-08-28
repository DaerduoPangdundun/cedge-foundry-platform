import { describe, expect, it } from "vitest";
import type { PipelineNode } from "../core/pipelineTypes";
import {
  pipelineNodeCanvasIcon,
  pipelineNodeClassName,
  pipelineNodeHasBatchInferenceSchemaError,
  pipelineNodeMetaText
} from "./pipelineNodeDisplayModel";

const labels = {
  schemaError: "Schema error",
  noSchema: "No schema",
  joinedDataset: "Joined dataset",
  columnsCount: (count: number) => `${count} columns`,
  outputsCount: (count: number) => `${count} outputs`,
  configuredSource: "Configured source",
  connectorTemplate: "Connector template",
  configurationRequired: "Configuration required",
  staleHealth: "Health check expired",
  blockersCount: (count: number) => `${count} blockers`,
  readMode: (mode: "snapshot" | "incremental") => mode
};

function pipelineNode(input: Pick<PipelineNode, "id" | "kind" | "label"> & Partial<PipelineNode>): PipelineNode {
  return {
    subtitle: "",
    status: "ready",
    x: 0,
    y: 0,
    payload: { target: "output", syncs: [] },
    provenance: {
      sourceContract: "test",
      confidence: "declared"
    },
    ...input
  };
}

describe("pipeline node display model", () => {
  it("derives node metadata text from local previews and graph payloads", () => {
    expect(pipelineNodeMetaText(pipelineNode({
      id: "local-tabular",
      kind: "sync",
      label: "Local",
      localPreview: {
        kind: "tabular",
        fileName: "local.csv",
        sizeBytes: 100,
        datasetName: "local",
        columns: [
          { key: "a", label: "A", type: "TEXT" },
          { key: "b", label: "B", type: "TEXT" }
        ],
        rows: [],
        rowCount: 0
      }
    }), labels)).toBe("2 columns");
    expect(pipelineNodeMetaText(pipelineNode({
      id: "source",
      kind: "source",
      label: "Source",
      payload: { ontologyDataSources: ["one", "two", "three"] } as unknown as PipelineNode["payload"]
    }), labels)).toBe("3 columns");
    expect(pipelineNodeMetaText(pipelineNode({
      id: "sync",
      kind: "sync",
      label: "Sync",
      payload: { mode: "manual" } as unknown as PipelineNode["payload"]
    }), labels)).toBe("manual");
    expect(pipelineNodeMetaText(pipelineNode({
      id: "sync-incremental",
      kind: "sync",
      label: "Sync incremental",
      payload: { mode: "batch" } as unknown as PipelineNode["payload"]
    }), labels, { syncReadMode: "incremental" })).toBe("batch · incremental");
    expect(pipelineNodeMetaText(pipelineNode({ id: "join", kind: "join", label: "Join" }), labels)).toBe("Joined dataset");
    expect(pipelineNodeMetaText(pipelineNode({
      id: "output",
      kind: "output",
      label: "Output",
      payload: { target: "output", syncs: [{ id: "sync-1" }, { id: "sync-2" }] } as unknown as PipelineNode["payload"]
    }), labels)).toBe("2 outputs");
  });

  it("derives icon and schema-error state for unstructured and batch inference nodes", () => {
    const unstructuredNode = pipelineNode({
      id: "doc",
      kind: "sync",
      label: "Doc",
      localPreview: {
        kind: "unstructured",
        fileName: "doc.pdf",
        sizeBytes: 10,
        datasetName: "doc",
        columns: [],
        rows: [],
        rowCount: 1
      }
    });
    const batchNode = pipelineNode({
      id: "batch",
      kind: "sync",
      label: "Batch",
      localTransform: {
        sourceNodeId: "source",
        steps: [{ id: "step-1", columnKey: "score", kind: "batchInference", missingParameterIds: ["inputDataset"] }]
      }
    });

    expect(pipelineNodeCanvasIcon(unstructuredNode)).toBe("document");
    expect(pipelineNodeCanvasIcon(batchNode)).toBe("cube");
    expect(pipelineNodeHasBatchInferenceSchemaError(batchNode)).toBe(true);
    expect(pipelineNodeMetaText(batchNode, labels)).toBe("Schema error");
  });

  it("builds stable node class names from active, drag, join, and local states", () => {
    const node = pipelineNode({
      id: "node-a",
      kind: "sync",
      label: "Node A",
      status: "partial",
      localTransform: {
        sourceNodeId: "source",
        steps: [{ id: "step-1", columnKey: "score", kind: "batchInference", missingParameterIds: ["inputDataset"] }]
      }
    });

    expect(pipelineNodeClassName({
      activeNodeId: "node-a",
      draggingNodeId: "node-a",
      joinConfig: null,
      joinDraft: { leftNodeId: "left-node", rightNodeId: "node-a" },
      node,
      nodeViewState: { color: "blue", hidden: true }
    })).toBe("pipeline-node sync partial active local-transform view-color-blue view-hidden model-inference schema-error dragging join-right join-pickable");
  });
});
