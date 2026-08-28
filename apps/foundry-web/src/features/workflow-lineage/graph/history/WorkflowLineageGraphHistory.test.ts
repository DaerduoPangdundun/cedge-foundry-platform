import { describe, expect, it } from "vitest";
import {
  WORKFLOW_LINEAGE_GRAPH_HISTORY_LIMIT,
  pushWorkflowLineageGraphHistorySnapshot,
  restoredWorkflowLineageGraphEditSnapshot,
  workflowLineageGraphEditSnapshot,
  type WorkflowLineageGraphEditSnapshot
} from "./WorkflowLineageGraphHistory";

describe("WorkflowLineageGraphHistory", () => {
  it("captures an isolated graph edit snapshot", () => {
    const source = snapshot("node-1");
    const captured = workflowLineageGraphEditSnapshot(source);

    source.hiddenNodeIds.push("node-2");
    source.customColorGroups![0]!.nodeIds.push("node-2");
    source.nodePositions["node-1"]!.x = 999;
    source.textNodes[0]!.markdown = "changed";
    source.viewport.zoom = 3;

    expect(captured.hiddenNodeIds).toEqual(["node-1"]);
    expect(captured.customColorGroups![0]!.nodeIds).toEqual(["node-1", "text-1"]);
    expect(captured.nodePositions["node-1"]!.x).toBe(10);
    expect(captured.textNodes[0]!.markdown).toBe("note");
    expect(captured.viewport.zoom).toBe(1);
  });

  it("filters stale and hidden node state while restoring history", () => {
    const source = snapshot("node-1");
    source.hiddenNodeIds = ["node-1", "deleted-node"];
    source.selectedNodeIds = ["node-1", "node-2", "deleted-node"];
    source.nodePositions["deleted-node"] = { x: 50, y: 60 };
    source.customColorGroups![0]!.nodeIds.push("deleted-node");

    const restored = restoredWorkflowLineageGraphEditSnapshot(source, new Set(["node-1", "node-2"]));

    expect(restored.hiddenNodeIds).toEqual(["node-1"]);
    expect(restored.selectedNodeIds).toEqual(["node-2"]);
    expect(Object.keys(restored.nodePositions)).toEqual(["node-1"]);
    expect(restored.customColorGroups![0]!.nodeIds).toEqual(["node-1", "text-1"]);
  });

  it("keeps only the newest one hundred isolated snapshots", () => {
    const stack: WorkflowLineageGraphEditSnapshot[] = [];
    for (let index = 0; index <= WORKFLOW_LINEAGE_GRAPH_HISTORY_LIMIT; index += 1) {
      pushWorkflowLineageGraphHistorySnapshot(stack, snapshot(`node-${index}`));
    }

    expect(stack).toHaveLength(WORKFLOW_LINEAGE_GRAPH_HISTORY_LIMIT);
    expect(stack[0]!.hiddenNodeIds).toEqual(["node-1"]);
    expect(stack.at(-1)?.hiddenNodeIds).toEqual([`node-${WORKFLOW_LINEAGE_GRAPH_HISTORY_LIMIT}`]);
  });
});

function snapshot(nodeId: string): WorkflowLineageGraphEditSnapshot {
  return {
    colorMode: "nodeType",
    customColorGroups: [{
      id: "color-1",
      name: "Color group 1",
      color: "#2d72d2",
      nodeIds: [nodeId, "text-1"]
    }],
    hiddenNodeIds: [nodeId],
    layoutMode: "hierarchy",
    nodePositions: { [nodeId]: { x: 10, y: 20 } },
    selectedNodeIds: [nodeId],
    textNodes: [{
      id: "text-1",
      markdown: "note",
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      color: "#ffffff"
    }],
    viewport: { x: 0, y: 0, zoom: 1 }
  };
}
