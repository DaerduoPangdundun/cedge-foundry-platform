import type { SetStateAction } from "react";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { createWorkflowLineageGraphSelectionActions } from "./WorkflowLineageGraphSelectionActions";

const redisNode = {
  id: "redis",
  kind: "source",
  label: "Redis",
  status: "ready",
  x: 100,
  y: 120
} as WorkflowLineageNode;

const outputNode = {
  id: "redis-output",
  kind: "output",
  label: "Redis keyspace preview",
  status: "ready",
  x: 420,
  y: 120
} as WorkflowLineageNode;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createWorkflowLineageGraphSelectionActions", () => {
  it("opens selection details and closes resource search after adding a governed resource", () => {
    let hiddenNodeIds = ["redis"];
    let selectedNodeIds: string[] = [];
    let selectedNodeId = "";
    let leftCollapsed = true;
    let toolbarSearchOpen = true;
    let localQuery = "Redis";
    let notice: string | null = null;
    const fitGraphToView = vi.fn();
    const recordGraphChange = vi.fn();
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });

    const actions = createWorkflowLineageGraphSelectionActions({
      applyGraphLayout: vi.fn(),
      catalogEdges: [],
      displayNodes: [redisNode, outputNode],
      fitGraphToView,
      graphEdges: [],
      graphLayoutMode: "hierarchy",
      graphNodes: [outputNode],
      hiddenNodeIdSet: new Set(hiddenNodeIds),
      i18n: createI18n("en-US"),
      nodeById: new Map([["redis", redisNode], ["redis-output", outputNode]]),
      nodeCount: 2,
      recordGraphChange,
      selectedNodeIds,
      selectedNodes: [],
      setCanvasInteractionMode: vi.fn(),
      setHiddenNodeIds: (next) => { hiddenNodeIds = resolveState(hiddenNodeIds, next); },
      setLeftCollapsed: (next) => { leftCollapsed = resolveState(leftCollapsed, next); },
      setLocalQuery: (next) => { localQuery = resolveState(localQuery, next); },
      setNodePositions: vi.fn(),
      setNotice: (next) => { notice = resolveState(notice, next); },
      setSelectedNodeId: (next) => { selectedNodeId = resolveState(selectedNodeId, next); },
      setSelectedNodeIds: (next) => { selectedNodeIds = resolveState(selectedNodeIds, next); },
      setToolbarSearchOpen: (next) => { toolbarSearchOpen = resolveState(toolbarSearchOpen, next); }
    });

    actions.restoreNodesToGraph(["redis"]);

    expect(recordGraphChange).toHaveBeenCalledOnce();
    expect(hiddenNodeIds).toEqual([]);
    expect(selectedNodeIds).toEqual(["redis"]);
    expect(selectedNodeId).toBe("redis");
    expect(leftCollapsed).toBe(false);
    expect(toolbarSearchOpen).toBe(false);
    expect(localQuery).toBe("");
    expect(notice).toBe("1 resources added back to the graph. Save the graph to persist the change.");
    expect(fitGraphToView).toHaveBeenCalledWith([redisNode, outputNode]);
  });

  it("adds a Workshop application together with its governed upstream dependencies", () => {
    const objectNode = { ...redisNode, id: "object-port-call", kind: "ontology", label: "Port call" } as WorkflowLineageNode;
    const workshopNode = { ...outputNode, id: "workshop-readiness", kind: "workshop", label: "Readiness" } as WorkflowLineageNode;
    const nodes = [objectNode, workshopNode];
    let hiddenNodeIds = nodes.map((node) => node.id);
    let selectedNodeIds: string[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });

    const actions = createWorkflowLineageGraphSelectionActions({
      applyGraphLayout: vi.fn(),
      catalogEdges: [{
        id: "edge-object-workshop",
        from: objectNode.id,
        to: workshopNode.id,
        label: "used by",
        relationType: "workshop_uses_object",
        branchState: "live",
        provenance: { sourceContract: "test", confidence: "declared" }
      }],
      displayNodes: nodes,
      fitGraphToView: vi.fn(),
      graphEdges: [],
      graphLayoutMode: "hierarchy",
      graphNodes: [],
      hiddenNodeIdSet: new Set(hiddenNodeIds),
      i18n: createI18n("en-US"),
      nodeById: new Map(nodes.map((node) => [node.id, node])),
      nodeCount: nodes.length,
      recordGraphChange: vi.fn(),
      selectedNodeIds,
      selectedNodes: [],
      setCanvasInteractionMode: vi.fn(),
      setHiddenNodeIds: (next) => { hiddenNodeIds = resolveState(hiddenNodeIds, next); },
      setLeftCollapsed: vi.fn(),
      setLocalQuery: vi.fn(),
      setNodePositions: vi.fn(),
      setNotice: vi.fn(),
      setSelectedNodeId: vi.fn(),
      setSelectedNodeIds: (next) => { selectedNodeIds = resolveState(selectedNodeIds, next); },
      setToolbarSearchOpen: vi.fn()
    });

    actions.restoreNodesToGraph([workshopNode.id]);

    expect(hiddenNodeIds).toEqual([]);
    expect(selectedNodeIds).toEqual([objectNode.id, workshopNode.id]);
  });
});

function resolveState<T>(current: T, next: SetStateAction<T>): T {
  return typeof next === "function"
    ? (next as (value: T) => T)(current)
    : next;
}
