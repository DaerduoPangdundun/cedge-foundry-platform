import { describe, expect, it } from "vitest";
import type { PipelineGraphModel } from "../graph/pipelineGraphModel";
import type { PipelinePreviewResponse } from "#shared/pipeline";
import type {
  JoinConfig,
  JoinDraft,
  PipelineLocalOutputRecord,
  PipelineNode
} from "../core/pipelineTypes";
import {
  pipelineGraphViewControllerModel,
  pipelineTransformEditorPreview
} from "./usePipelineGraphViewController";

function graphModel(nodes: PipelineNode[], outputNodes: PipelineNode[] = []): PipelineGraphModel {
  return {
    localUploadNodes: [],
    localUploadTransformNodes: [],
    localBaseNodes: [],
    localJoinNodes: [],
    localUnionNodes: [],
    localJoinTransformNodes: [],
    localOutputSourceNodes: [],
    localTransformSourceNodeIds: new Set(),
    localTransformEdges: [],
    localJoinTransformEdges: [],
    localJoinEdges: [],
    localUnionEdges: [],
    localOutputDeploymentStatus: "idle",
    localOutputNodes: outputNodes,
    localOutputEdges: [],
    graphNodes: nodes,
    graphEdges: [],
    displayNodes: nodes,
    nodeById: new Map(nodes.map((node) => [node.id, node])),
    outputNodes
  };
}

function pipelineNode(input: Pick<PipelineNode, "id" | "kind" | "label"> & Partial<PipelineNode>): PipelineNode {
  return {
    subtitle: "",
    status: "ready",
    x: 0,
    y: 0,
    payload: {} as PipelineNode["payload"],
    provenance: {
      sourceContract: "test",
      confidence: "declared"
    },
    ...input
  };
}

describe("pipeline graph view controller model", () => {
  it("derives active, join, context menu, and transform source nodes from the graph model", () => {
    const sourceNode = pipelineNode({ id: "source-1", label: "Source", kind: "source" });
    const syncNode = pipelineNode({ id: "sync-1", label: "Sync", kind: "sync", syncId: "sync-1" });
    const outputNode = pipelineNode({ id: "output-1", label: "Output", kind: "output" });
    const transformNode = pipelineNode({
      id: "transform-1",
      label: "Transform",
      kind: "sync",
      localTransform: { sourceNodeId: "source-1", steps: [] }
    });

    const model = pipelineGraphViewControllerModel({
      activeNodeId: "sync-1",
      graphModel: graphModel([sourceNode, syncNode, outputNode, transformNode], [outputNode]),
      joinConfig: { leftNodeId: "source-1", rightNodeId: "output-1" } as JoinConfig,
      joinDraft: { leftNodeId: "source-1", rightNodeId: "sync-1" } as JoinDraft,
      localOutputs: [{ id: "output-1" } as PipelineLocalOutputRecord],
      nodeContextMenu: { nodeId: "output-1", x: 1, y: 2 },
      transformEditorNodeId: "transform-1"
    });

    expect(model.activeNode).toBe(syncNode);
    expect(model.activeSyncId).toBe("sync-1");
    expect(model.activeOutputNode).toBe(outputNode);
    expect(model.contextMenuNode).toBe(outputNode);
    expect(model.joinLeftNode).toBe(sourceNode);
    expect(model.joinRightNode).toBe(syncNode);
    expect(model.joinConfigLeftNode).toBe(sourceNode);
    expect(model.joinConfigRightNode).toBe(outputNode);
    expect(model.transformEditorNode).toBe(transformNode);
    expect(model.transformEditorSourceNode).toBe(sourceNode);
  });

  it("flags batch inference and trained model nodes as preview unavailable", () => {
    const batchNode = pipelineNode({
      id: "batch-1",
      label: "Batch inference",
      kind: "sync",
      localTransform: {
        sourceNodeId: "source-1",
        steps: [{ id: "step-1", columnKey: "score", kind: "batchInference", missingParameterIds: ["inputDataset"] }]
      }
    });

    const model = pipelineGraphViewControllerModel({
      activeNodeId: "batch-1",
      graphModel: graphModel([batchNode]),
      joinConfig: null,
      joinDraft: null,
      localOutputs: [],
      nodeContextMenu: null,
      transformEditorNodeId: "batch-1"
    });

    expect(model.activeNodeIsBatchInference).toBe(true);
    expect(model.activeNodePreviewUnavailable).toBe(true);
    expect(model.transformEditorBatchInferenceStep?.kind).toBe("batchInference");
  });

  it("prefers the active output node over the latest local output fallback", () => {
    const firstOutput = pipelineNode({ id: "output-1", label: "Output 1", kind: "output" });
    const secondOutput = pipelineNode({ id: "output-2", label: "Output 2", kind: "output" });

    const model = pipelineGraphViewControllerModel({
      activeNodeId: "output-2",
      graphModel: graphModel([firstOutput, secondOutput], [firstOutput, secondOutput]),
      joinConfig: null,
      joinDraft: null,
      localOutputs: [{ id: "output-1" } as PipelineLocalOutputRecord],
      nodeContextMenu: null,
      transformEditorNodeId: null
    });

    expect(model.activeNode).toBe(secondOutput);
    expect(model.activeOutputNode).toBe(secondOutput);
  });

  it("wraps transform editor local preview when no fresher active preview is available", () => {
    const transformNode = pipelineNode({
      id: "transform-1",
      label: "Clean source",
      kind: "sync",
      localUploadedAt: "2026-05-24T01:02:03.000Z",
      localPreview: {
        kind: "tabular",
        fileName: "cleaned.csv",
        sizeBytes: 128,
        datasetName: "cleaned",
        columns: [{ key: "name", label: "Name", type: "TEXT" }],
        rows: [["Northwind"]],
        rowCount: 1
      }
    });

    const preview = pipelineTransformEditorPreview({
      activeNode: transformNode,
      pipelinePreview: null,
      transformEditorNode: transformNode
    });

    expect(preview?.kind).toBe("pipeline_preview");
    expect(preview?.datasetName).toBe("cleaned");
    expect(preview?.provenance.actionability).toBe("actionable_snapshot");
  });

  it("prefers the active node preview over stale local preview for the same editor node", () => {
    const sourceNode = pipelineNode({
      id: "output:windchill-parts",
      label: "WTPart snapshots",
      kind: "output",
      localPreview: {
        kind: "tabular",
        fileName: "stale.transform",
        sizeBytes: 128,
        datasetName: "stale clean WTPart",
        columns: [],
        rows: [],
        rowCount: 0
      }
    });
    const freshPreview: PipelinePreviewResponse = {
      kind: "pipeline_preview" as const,
      ok: true,
      datasetName: "WTPart snapshots",
      generatedAt: "2026-06-28T00:00:00.000Z",
      nodeKind: "output",
      title: "WTPart snapshots",
      columns: [{ key: "number", label: "Number", type: "CHAR" }],
      rows: [["PRT-001"]],
      rowCount: 1,
      masked: false,
      provenance: {
        provider: "data_connection_preview",
        actionable: true,
        actionability: "actionable_snapshot",
        sourceIds: [],
        syncIds: [],
        security: { markings: [] },
        diagnostics: []
      }
    };

    const preview = pipelineTransformEditorPreview({
      activeNode: sourceNode,
      pipelinePreview: freshPreview,
      transformEditorNode: sourceNode
    });

    expect(preview).toBe(freshPreview);
    expect(preview?.columns).toHaveLength(1);
  });
});
