import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { JoinConfig, JoinDraft, PipelineNode } from "../core/pipelineTypes";
import {
  nextPipelineActiveNodeId,
  nextPipelineJobGroupActiveNodeId,
  nextPipelineJobGroupSelectedSyncIds,
  pipelineJoinConfigForVisibleNodes,
  pipelineJoinDraftForVisibleNodes,
  pipelineTransformEditorNodeForVisibleNodes,
  visiblePipelineNodeIds
} from "./usePipelineGraphSelectionLifecycle";

const nodes = [
  { id: "node-a", label: "A", kind: "source" },
  { id: "node-b", label: "B", kind: "output" }
] as PipelineNode[];

describe("pipeline graph selection lifecycle model", () => {
  it("selects pending reveal before preserving current active node or falling back", () => {
    const nodeIds = visiblePipelineNodeIds(nodes);

    expect(nextPipelineActiveNodeId({ activeNodeId: "node-a", nodeIds, pendingRevealNodeId: "node-b" })).toBe("node-b");
    expect(nextPipelineActiveNodeId({ activeNodeId: "node-a", nodeIds, pendingRevealNodeId: null })).toBe("node-a");
    expect(nextPipelineActiveNodeId({ activeNodeId: "missing", nodeIds, pendingRevealNodeId: null })).toBe("node-a");
    expect(nextPipelineActiveNodeId({ activeNodeId: null, nodeIds, pendingRevealNodeId: null })).toBeNull();
    expect(nextPipelineActiveNodeId({ activeNodeId: null, nodeIds: new Set(), pendingRevealNodeId: null })).toBeNull();
  });

  it("restores the active output selection when reopening a job group panel", () => {
    expect(nextPipelineJobGroupActiveNodeId({
      activeNodeId: null,
      activeNodeKind: null,
      activeOutputNodeId: "output-1",
      outputsPanelMode: "jobGroup"
    })).toBe("output-1");
    expect(nextPipelineJobGroupActiveNodeId({
      activeNodeId: "output-2",
      activeNodeKind: "output",
      activeOutputNodeId: "output-1",
      outputsPanelMode: "jobGroup"
    })).toBe("output-2");
    expect(nextPipelineJobGroupActiveNodeId({
      activeNodeId: "sync-1",
      activeNodeKind: "sync",
      activeOutputNodeId: "output-1",
      outputsPanelMode: "jobGroup"
    })).toBe("output-1");
    expect(nextPipelineJobGroupActiveNodeId({
      activeNodeId: null,
      activeNodeKind: null,
      activeOutputNodeId: "output-1",
      outputsPanelMode: "outputs"
    })).toBeNull();
  });

  it("restores output sync selection when reopening a job group panel", () => {
    const existingSelection = ["sync-a"];

    expect(nextPipelineJobGroupSelectedSyncIds({
      activeOutputSyncIds: ["sync-a", "sync-b"],
      outputsPanelMode: "jobGroup",
      selectedSyncIds: []
    })).toEqual(["sync-a", "sync-b"]);
    expect(nextPipelineJobGroupSelectedSyncIds({
      activeOutputSyncIds: ["sync-a"],
      outputsPanelMode: "jobGroup",
      selectedSyncIds: existingSelection
    })).toBe(existingSelection);
    expect(nextPipelineJobGroupSelectedSyncIds({
      activeOutputSyncIds: ["sync-a", "sync-b"],
      outputsPanelMode: "outputs",
      selectedSyncIds: existingSelection
    })).toBe(existingSelection);
  });

  it("prunes transient graph-scoped UI state when nodes disappear", () => {
    const nodeIds = visiblePipelineNodeIds(nodes);
    const draft = { leftNodeId: "missing" } as JoinDraft;
    const config = { leftNodeId: "node-a", rightNodeId: "missing" } as JoinConfig;

    expect(pipelineJoinDraftForVisibleNodes(draft, nodeIds)).toBeNull();
    expect(pipelineJoinConfigForVisibleNodes(config, nodeIds)).toBeNull();
    expect(pipelineTransformEditorNodeForVisibleNodes("missing", nodeIds)).toBeNull();
    expect(pipelineTransformEditorNodeForVisibleNodes("node-b", nodeIds)).toBe("node-b");
  });

  it("does not prune durable layout positions while the graph is temporarily empty", () => {
    const source = readFileSync(
      new URL("./usePipelineGraphSelectionLifecycle.ts", import.meta.url),
      "utf8"
    );

    expect(source).not.toContain("setNodePositions");
    expect(source).toContain("if (graphLoading) return;");
  });
});
