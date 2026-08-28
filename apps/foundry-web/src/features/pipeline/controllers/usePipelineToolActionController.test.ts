import { describe, expect, it } from "vitest";
import {
  pipelineBatchInferenceTargetNode,
  pipelineCanOpenModelPickerForNode,
  pipelineCanOpenOutputTypeMenu,
  pipelineDownstreamBatchInferenceNode,
  pipelineShouldStartWorkspaceDeployment,
  pipelineOutputTypeMenuTargetNode
} from "./usePipelineToolActionController";
import type {
  PipelineEdge,
  PipelineLocalFilePreview,
  PipelineLocalOutputRecord,
  PipelineNode,
  PipelineTransformStep
} from "../core/pipelineTypes";

function preview(kind: PipelineLocalFilePreview["kind"] = "tabular"): PipelineLocalFilePreview {
  return {
    kind,
    fileName: "orders.csv",
    sizeBytes: 100,
    columns: [],
    rows: [],
    rowCount: 0,
    datasetName: "orders"
  };
}

function previewWithColumn(): PipelineLocalFilePreview {
  return {
    ...preview(),
    columns: [{ key: "name", label: "Name", type: "String" }],
    rows: [["Widget"]],
    rowCount: 1
  };
}

function node(id: string, patch: Partial<PipelineNode> = {}): PipelineNode {
  return {
    id,
    kind: "source",
    label: id,
    status: "ready",
    payload: {},
    ...patch
  } as PipelineNode;
}

function batchStep(): PipelineTransformStep {
  return {
    id: "batch",
    kind: "batchInference",
    columnKey: "name"
  };
}

function edge(id: string, from: string, to: string): PipelineEdge {
  return {
    id,
    from,
    to,
    status: "ready",
    relationType: "transform_reads_input",
    provenance: {
      sourceContract: "test",
      confidence: "derived"
    }
  };
}

describe("usePipelineToolActionController model helpers", () => {
  it("opens output type menu only for tabular local previews", () => {
    expect(pipelineCanOpenOutputTypeMenu(node("tabular", { localPreview: preview() }))).toBe(true);
    expect(pipelineCanOpenOutputTypeMenu(node("doc", { localPreview: preview("unstructured") }))).toBe(false);
    expect(pipelineCanOpenOutputTypeMenu(null)).toBe(false);
  });

  it("opens model picker only for tabular local previews with columns", () => {
    expect(pipelineCanOpenModelPickerForNode(node("tabular", { localPreview: previewWithColumn() }))).toBe(true);
    expect(pipelineCanOpenModelPickerForNode(node("empty", { localPreview: preview() }))).toBe(false);
    expect(pipelineCanOpenModelPickerForNode(node("remote"))).toBe(false);
    expect(pipelineCanOpenModelPickerForNode(node("doc", { localPreview: preview("unstructured") }))).toBe(false);
  });

  it("resolves an output node back to the upstream tabular node for output actions", () => {
    const source = node("source", { localPreview: preview() });
    const output = node("local-output:source", {
      kind: "output",
      localPreview: preview(),
      provenance: {
        sourceContract: "local_pipeline_output",
        confidence: "derived"
      }
    });
    const nodes = new Map([source, output].map((item) => [item.id, item]));
    const outputs: PipelineLocalOutputRecord[] = [{
      id: "local-output:source",
      sourceNodeId: "source",
      targetName: "Output",
      createdAt: "2026-06-03T00:00:00.000Z",
      preview: preview()
    }];

    expect(pipelineOutputTypeMenuTargetNode(output, outputs, nodes)?.id).toBe("source");
    expect(pipelineOutputTypeMenuTargetNode(source, outputs, nodes)?.id).toBe("source");
    expect(pipelineOutputTypeMenuTargetNode(node("plain"), outputs, nodes)).toBeNull();
    expect(pipelineOutputTypeMenuTargetNode(node("output", { kind: "output" }), outputs, nodes)).toBeNull();
  });

  it("finds direct downstream batch inference nodes", () => {
    const source = node("source");
    const transform = node("transform", {
      localTransform: {
        sourceNodeId: "source",
        steps: [batchStep()]
      }
    });
    const other = node("other");
    const nodes = new Map([source, transform, other].map((item) => [item.id, item]));
    const edges: PipelineEdge[] = [
      edge("source-other", "source", "other"),
      edge("source-transform", "source", "transform")
    ];

    expect(pipelineDownstreamBatchInferenceNode("source", edges, nodes)?.id).toBe("transform");
    expect(pipelineDownstreamBatchInferenceNode("other", edges, nodes)).toBeNull();
  });

  it("prefers the selected batch inference node before downstream nodes", () => {
    const selected = node("selected", {
      localTransform: {
        sourceNodeId: "input",
        steps: [batchStep()]
      }
    });
    const downstream = node("downstream", {
      localTransform: {
        sourceNodeId: "selected",
        steps: [batchStep()]
      }
    });
    const nodes = new Map([selected, downstream].map((item) => [item.id, item]));
    const edges: PipelineEdge[] = [
      edge("selected-downstream", "selected", "downstream")
    ];

    expect(pipelineBatchInferenceTargetNode(selected, edges, nodes)?.id).toBe("selected");
    expect(pipelineBatchInferenceTargetNode(node("plain"), edges, nodes)).toBeNull();
  });

  it("starts workspace deployment when official graph output nodes exist without local outputs", () => {
    const officialOutput = node("output:registry", {
      kind: "output",
      provenance: {
        sourceContract: "data_connection_sync_output",
        confidence: "derived"
      }
    });

    expect(pipelineShouldStartWorkspaceDeployment([node("source"), officialOutput])).toBe(true);
    expect(pipelineShouldStartWorkspaceDeployment([node("source")])).toBe(false);
    expect(pipelineShouldStartWorkspaceDeployment([node("source")], {
      mode: "selectedOutputs",
      outputCount: 1,
      outputIds: ["output:parts"],
      syncCount: 1,
      syncIds: ["sync-parts"]
    })).toBe(true);
  });
});
