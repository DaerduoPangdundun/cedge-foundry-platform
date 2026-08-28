import { describe, expect, it } from "vitest";
import type { PipelineEdge, PipelineNode } from "../core/pipelineTypes";
import {
  extendPipelineTransformBoardSelection,
  pipelineSelectedTransformRecords
} from "./pipelineTransformBoardSelection";

function node(id: string, sourceNodeId?: string): PipelineNode {
  return {
    id,
    kind: "sync",
    label: id,
    subtitle: id,
    status: "ready",
    x: 0,
    y: 0,
    payload: {} as PipelineNode["payload"],
    ...(sourceNodeId ? { localTransform: { sourceNodeId, steps: [] } } : {}),
    provenance: { sourceContract: "test", confidence: "derived" }
  };
}

function edge(from: string, to: string): PipelineEdge {
  return {
    id: `${from}->${to}`,
    from,
    to,
    status: "ready",
    relationType: "transform_reads_input",
    provenance: { sourceContract: "test", confidence: "derived" }
  };
}

describe("pipeline transform board selection", () => {
  const nodes = [node("source"), node("transform-1", "source"), node("transform-2", "transform-1")];
  const edges = [edge("source", "transform-1"), edge("transform-1", "transform-2")];

  it("starts from the focused transform and extends downstream in graph order", () => {
    expect(extendPipelineTransformBoardSelection({
      direction: "down",
      edges,
      focusNodeId: "transform-1",
      nodes,
      selectedNodeIds: []
    })).toEqual({
      focusNodeId: "transform-2",
      nodeIds: ["transform-1", "transform-2"]
    });
  });

  it("extends upstream while preserving source-to-target order", () => {
    expect(extendPipelineTransformBoardSelection({
      direction: "up",
      edges,
      focusNodeId: "transform-2",
      nodes,
      selectedNodeIds: ["transform-2"]
    })).toEqual({
      focusNodeId: "transform-1",
      nodeIds: ["transform-1", "transform-2"]
    });
  });

  it("does not cross a branch because the selected boards would not be one reusable path", () => {
    const branchedNodes = [...nodes, node("transform-3", "transform-1")];
    const branchedEdges = [...edges, edge("transform-1", "transform-3")];
    expect(extendPipelineTransformBoardSelection({
      direction: "down",
      edges: branchedEdges,
      focusNodeId: "transform-1",
      nodes: branchedNodes,
      selectedNodeIds: []
    })).toEqual({
      focusNodeId: "transform-1",
      nodeIds: ["transform-1"]
    });
  });

  it("rejects non-transform focus nodes and orders selected records", () => {
    expect(extendPipelineTransformBoardSelection({
      direction: "down",
      edges,
      focusNodeId: "source",
      nodes,
      selectedNodeIds: []
    })).toBeNull();
    expect(pipelineSelectedTransformRecords(
      ["transform-2", "transform-1"],
      [{ id: "transform-1" }, { id: "transform-2" }]
    )).toEqual([{ id: "transform-2" }, { id: "transform-1" }]);
  });
});
