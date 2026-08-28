import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizeWorkflowLineageGraphState,
  WorkflowLineageSettingsError
} from "./settings.js";

describe("Workflow Lineage custom color settings", () => {
  it("accepts every persisted official color legend mode", () => {
    const officialModes = [
      "usage",
      "outOfDateFunctions",
      "applicationViews",
      "automationExpiration",
      "lastModified",
      "folder",
      "project",
      "portfolio",
      "functionsRepository"
    ] as const;

    for (const colorMode of officialModes) {
      assert.equal(normalizeWorkflowLineageGraphState({
        ...baseGraph(),
        colorMode
      }).colorMode, colorMode);
    }
  });

  it("rejects unregistered color legend modes", () => {
    assert.throws(() => normalizeWorkflowLineageGraphState({
      ...baseGraph(),
      colorMode: "invented"
    }), WorkflowLineageSettingsError);
  });

  it("normalizes authoritative custom color groups", () => {
    const graph = normalizeWorkflowLineageGraphState({
      ...baseGraph(),
      colorMode: "custom",
      customColorGroups: [{
        id: "group-one",
        name: "Operational risk",
        color: "#C23030",
        nodeIds: ["action-one", "object-one"]
      }]
    });

    assert.equal(graph.colorMode, "custom");
    assert.deepEqual(graph.customColorGroups, [{
      id: "group-one",
      name: "Operational risk",
      color: "#c23030",
      nodeIds: ["action-one", "object-one"]
    }]);
  });

  it("rejects assigning one node to multiple groups", () => {
    assert.throws(() => normalizeWorkflowLineageGraphState({
      ...baseGraph(),
      customColorGroups: [
        { id: "one", name: "One", color: "#2d72d2", nodeIds: ["shared"] },
        { id: "two", name: "Two", color: "#238551", nodeIds: ["shared"] }
      ]
    }), WorkflowLineageSettingsError);
  });
});

function baseGraph() {
  return {
    version: 3,
    colorMode: "nodeType",
    dependencyScope: "all",
    filter: "all",
    leftCollapsed: true,
    nodePositions: {},
    previewCollapsed: true,
    rightCollapsed: true,
    selectedNodeIds: [],
    viewport: { x: 0, y: 0, zoom: 1 }
  };
}
