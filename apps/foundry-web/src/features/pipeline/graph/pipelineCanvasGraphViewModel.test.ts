import { describe, expect, it } from "vitest";
import { buildPipelineCanvasGraphView } from "./pipelineCanvasGraphViewModel";
import type { PipelineEdge, PipelineNode } from "../core/pipelineTypes";

describe("pipelineCanvasGraphViewModel", () => {
  it("bridges visible nodes across hidden nodes while preserving restore metadata", () => {
    const source = node("source");
    const sync = node("sync");
    const output = node("output");
    const view = buildPipelineCanvasGraphView({
      displayNodes: [source, sync, output],
      graphEdges: [
        edge("source-sync", source.id, sync.id),
        edge("sync-output", sync.id, output.id)
      ],
      nodeViewStates: {
        [sync.id]: { hidden: true }
      }
    });

    expect(view.visibleNodes.map((item) => item.id)).toEqual(["source", "output"]);
    expect(view.hiddenNodes.map((item) => item.id)).toEqual(["sync"]);
    expect(view.visibleEdges).toEqual([
      expect.objectContaining({
        from: "source",
        hiddenBridge: true,
        hiddenNodeCount: 1,
        to: "output"
      })
    ]);
    expect(view.hiddenNodeIds.has("sync")).toBe(true);
    expect(view.visibleNodeById.get("source")).toBe(source);
  });

  it("bridges chains of hidden nodes once and reports their count", () => {
    const source = node("source");
    const hiddenOne = node("hidden-one");
    const hiddenTwo = node("hidden-two");
    const output = node("output");
    const view = buildPipelineCanvasGraphView({
      displayNodes: [source, hiddenOne, hiddenTwo, output],
      graphEdges: [
        edge("source-hidden-one", source.id, hiddenOne.id),
        edge("hidden-one-hidden-two", hiddenOne.id, hiddenTwo.id),
        edge("hidden-two-output", hiddenTwo.id, output.id)
      ],
      nodeViewStates: {
        [hiddenOne.id]: { hidden: true },
        [hiddenTwo.id]: { hidden: true }
      }
    });

    expect(view.visibleEdges).toEqual([
      expect.objectContaining({
        from: "source",
        hiddenBridge: true,
        hiddenNodeCount: 2,
        to: "output"
      })
    ]);
  });

  it("treats missing view state as an empty graph view state", () => {
    const source = node("source");
    const sync = node("sync");
    const view = buildPipelineCanvasGraphView({
      displayNodes: [source, sync],
      graphEdges: [edge("source-sync", source.id, sync.id)]
    });

    expect(view.visibleNodes.map((item) => item.id)).toEqual(["source", "sync"]);
    expect(view.hiddenNodes).toEqual([]);
    expect(view.visibleEdges.map((item) => item.id)).toEqual(["source-sync"]);
  });

  it("collapses a color group into one graph node and preserves external edges", () => {
    const source = { ...node("source"), x: 10, y: 20 };
    const sync = { ...node("sync"), x: 30, y: 40 };
    const output = { ...node("output"), x: 60, y: 40 };
    const view = buildPipelineCanvasGraphView({
      displayNodes: [source, sync, output],
      graphEdges: [
        edge("source-sync", source.id, sync.id),
        edge("sync-output", sync.id, output.id)
      ],
      nodeViewStates: {
        [source.id]: { color: "blue" },
        [sync.id]: { color: "blue" }
      },
      collapsedColorGroups: ["blue"]
    });

    expect(view.visibleNodes.map((item) => item.id)).toEqual(["output", "color-group:blue"]);
    expect(view.collapsedColorGroups[0]?.memberNodes.map((item) => item.id)).toEqual(["source", "sync"]);
    expect(view.collapsedColorGroups[0]?.node).toMatchObject({ x: 20, y: 30 });
    expect(view.visibleEdges).toEqual([
      expect.objectContaining({ from: "color-group:blue", to: "output" })
    ]);
    expect(view.hiddenNodes).toEqual([]);
  });

  it("inherits hidden state from parent folders without adding nodes to the manual restore tray", () => {
    const source = node("source");
    const sync = node("sync");
    const view = buildPipelineCanvasGraphView({
      displayNodes: [source, sync],
      graphEdges: [edge("source-sync", source.id, sync.id)],
      nodeFolders: [
        { id: "root", name: "Root", nodeIds: [source.id], hidden: true },
        { id: "child", name: "Child", parentId: "root", nodeIds: [sync.id] }
      ]
    });

    expect(view.visibleNodes).toEqual([]);
    expect(view.hiddenNodeIds).toEqual(new Set(["source", "sync"]));
    expect(view.hiddenNodes).toEqual([]);
  });
});

function node(id: string): PipelineNode {
  return {
    id,
    kind: id === "output" ? "output" : id === "source" ? "source" : "sync",
    label: id,
    payload: {} as PipelineNode["payload"],
    provenance: {
      confidence: "declared",
      sourceContract: "test"
    },
    status: "ready",
    subtitle: "",
    x: 0,
    y: 0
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
      confidence: "declared",
      sourceContract: "test"
    }
  };
}
