import { describe, expect, it } from "vitest";
import type { PipelineNode } from "../core/pipelineTypes";
import { pipelinePreviewDataSelectionGroups } from "./pipelinePreviewDataSelectionModel";

describe("pipelinePreviewDataSelectionModel", () => {
  it("groups sync nodes under their source node", () => {
    const groups = pipelinePreviewDataSelectionGroups([
      sourceNode("source-a", "Source A"),
      syncNode("sync-a-1", "source-a", "Sync A1"),
      syncNode("sync-a-2", "source-a", "Sync A2")
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      sourceId: "source-a",
      sourceLabel: "Source A"
    });
    expect(groups[0]?.sourceNode?.id).toBe("source:source-a");
    expect(groups[0]?.syncNodes.map((node) => node.id)).toEqual(["sync:sync-a-1", "sync:sync-a-2"]);
  });

  it("keeps orphan sync nodes selectable when their source is not visible", () => {
    const groups = pipelinePreviewDataSelectionGroups([
      syncNode("sync-a-1", "source-a", "Sync A1")
    ]);

    expect(groups).toEqual([{
      sourceId: "source-a",
      sourceLabel: "batch",
      sourceNode: null,
      syncNodes: [expect.objectContaining({ id: "sync:sync-a-1" })]
    }]);
  });
});

function sourceNode(sourceId: string, label: string): PipelineNode {
  return {
    id: `source:${sourceId}`,
    kind: "source",
    label,
    sourceId
  } as PipelineNode;
}

function syncNode(syncId: string, sourceId: string, label: string): PipelineNode {
  return {
    id: `sync:${syncId}`,
    kind: "sync",
    label,
    payload: { sourceId },
    subtitle: "batch",
    syncId
  } as PipelineNode;
}
