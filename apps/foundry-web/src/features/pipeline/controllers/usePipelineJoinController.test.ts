import { describe, expect, it } from "vitest";
import {
  pipelineCanConfigureJoinNode,
  pipelineCanConfigureJoinNodes,
  pipelineJoinConfigFromNodes,
  pipelineJoinConfigFromTransform,
  pipelineJoinDefaultLabel,
  pipelineJoinTransformsWithAppliedTransform,
  swappedPipelineJoinConfig
} from "./pipelineJoinControllerModel";
import type {
  JoinConfig,
  JoinTransform,
  PipelineNode
} from "../core/pipelineTypes";

function node(id: string, label = id): PipelineNode {
  return {
    id,
    kind: "source",
    label,
    status: "ready",
    x: 10,
    y: 20,
    payload: {}
  } as PipelineNode;
}

function tabularNode(id: string, label = id): PipelineNode {
  return {
    ...node(id, label),
    localPreview: {
      kind: "tabular",
      fileName: `${id}.csv`,
      sizeBytes: 128,
      columns: [{ key: "id", label: "ID", type: "String" }],
      rows: [["1"]],
      rowCount: 1,
      datasetName: label
    }
  };
}

function remotePreviewNode(id: string, label = id): PipelineNode {
  return {
    ...node(id, label),
    kind: "output",
    previewRequest: {
      nodeKind: "output",
      target: id,
      syncId: `${id}-sync`
    }
  };
}

function emptyTabularNode(id: string, label = id): PipelineNode {
  const base = tabularNode(id, label);
  if (!base.localPreview || base.localPreview.kind !== "tabular") throw new Error("Expected a tabular preview.");
  return {
    ...base,
    localPreview: {
      ...base.localPreview,
      columns: [],
      rows: []
    }
  };
}

function joinTransform(id: string, patch: Partial<JoinTransform> = {}): JoinTransform {
  return {
    id,
    label: `Join ${id}`,
    leftNodeId: "left",
    rightNodeId: "right",
    joinType: "left",
    leftKey: "asset_id",
    rightKey: "asset_id",
    x: 50,
    y: 30,
    ...patch
  };
}

describe("usePipelineJoinController", () => {
  it("accepts local tabular columns or backend-owned preview requests for joins", () => {
    expect(pipelineCanConfigureJoinNode(tabularNode("left"))).toBe(true);
    expect(pipelineCanConfigureJoinNode(node("remote"))).toBe(false);
    expect(pipelineCanConfigureJoinNode(remotePreviewNode("remote"))).toBe(true);
    expect(pipelineCanConfigureJoinNode(emptyTabularNode("empty"))).toBe(false);
    expect(pipelineCanConfigureJoinNodes(tabularNode("left"), tabularNode("right"))).toBe(true);
    expect(pipelineCanConfigureJoinNodes(tabularNode("left"), remotePreviewNode("remote"))).toBe(true);
  });

  it("builds default and node-based join configs", () => {
    expect(pipelineJoinDefaultLabel(0, "Join")).toBe("Join");
    expect(pipelineJoinDefaultLabel(2, "Join")).toBe("Join (2)");
    expect(pipelineJoinConfigFromNodes({
      label: "Asset join",
      leftNode: node("left", "Left"),
      rightNode: node("right", "Right")
    })).toEqual({
      label: "Asset join",
      leftNodeId: "left",
      rightNodeId: "right",
      joinType: "left",
      leftKey: "auto",
      rightKey: "auto",
      rightPrefix: "right_"
    });
  });

  it("restores editable config from an existing join transform", () => {
    expect(pipelineJoinConfigFromTransform(joinTransform("join-1", {
      rightPrefix: "right_",
      rightSelectedColumnKeys: ["name"]
    }))).toEqual({
      transformId: "join-1",
      label: "Join join-1",
      leftNodeId: "left",
      rightNodeId: "right",
      joinType: "left",
      leftKey: "asset_id",
      rightKey: "asset_id",
      rightPrefix: "right_",
      rightSelectedColumnKeys: ["name"]
    });
  });

  it("replaces matching joins and removes stale configured transforms", () => {
    const existing = joinTransform("join-1");
    const next = joinTransform("join-2", { label: "New join" });
    const config: JoinConfig = {
      transformId: "join-1",
      label: "Draft",
      leftNodeId: "left",
      rightNodeId: "right",
      joinType: "left",
      leftKey: "asset_id",
      rightKey: "asset_id"
    };

    expect(pipelineJoinTransformsWithAppliedTransform([existing], config, next)).toEqual([next]);
    expect(pipelineJoinTransformsWithAppliedTransform([next], config, {
      ...next,
      label: "Updated join"
    })).toEqual([{ ...next, label: "Updated join" }]);
  });

  it("swaps left and right join inputs without changing unrelated settings", () => {
    expect(swappedPipelineJoinConfig({
      label: "Asset join",
      leftNodeId: "left",
      rightNodeId: "right",
      joinType: "inner",
      leftKey: "left_id",
      rightKey: "right_id",
      rightPrefix: "r_"
    })).toEqual({
      label: "Asset join",
      leftNodeId: "right",
      rightNodeId: "left",
      joinType: "inner",
      leftKey: "right_id",
      rightKey: "left_id",
      rightPrefix: "r_"
    });
  });
});
