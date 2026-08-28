import { describe, expect, it } from "vitest";
import {
  buildLocalJoinPreviewFile,
  buildLocalJoinPreviewResponse,
  graphJoinDraftFromConfig,
  localJoinEdgesFromTransforms,
  localJoinId,
  localJoinNodesFromTransforms,
  localJoinTransformFromConfig
} from "./pipelineLocalJoins";
import type {
  JoinConfig,
  JoinTransform,
  PipelineLocalFilePreview,
  PipelineNode
} from "../core/pipelineTypes";

function preview(datasetName: string, rows: string[][]): PipelineLocalFilePreview {
  return {
    kind: "tabular",
    fileName: `${datasetName}.csv`,
    sizeBytes: 128,
    columns: [
      { key: "customer_id", label: "Customer ID", type: "String" },
      { key: "name", label: "Name", type: "String" },
      { key: "segment", label: "Segment", type: "String" }
    ],
    rows,
    rowCount: rows.length,
    datasetName
  };
}

function node(id: string, localPreview: PipelineLocalFilePreview, x: number): PipelineNode {
  return {
    id,
    kind: "source",
    label: id,
    subtitle: "local",
    status: "ready",
    x,
    y: 20,
    sourceId: id,
    payload: {} as PipelineNode["payload"],
    localPreview,
    provenance: {
      sourceContract: "test",
      confidence: "derived"
    }
  };
}

describe("pipelineLocalJoins", () => {
  const leftNode = node("left", preview("left", [
    ["c-1", "Ava", "enterprise"],
    ["c-2", "Ben", "smb"]
  ]), 10);
  const rightNode = node("right", preview("right", [
    ["c-1", "Acme", "gold"],
    ["c-3", "Cyan", "silver"]
  ]), 40);
  const config: JoinConfig = {
    label: "Customer Join",
    leftNodeId: "left",
    rightNodeId: "right",
    joinType: "left",
    leftKey: "customer_id",
    rightKey: "customer_id",
    rightPrefix: "right_",
    rightSelectedColumnKeys: ["segment"]
  };

  it("builds deterministic local join ids and left-join previews", () => {
    expect(localJoinId(config, leftNode, rightNode)).toBe("local-join:left:right:left:customer_id:customer_id:right_");

    const previewFile = buildLocalJoinPreviewFile("Customer Join", config, leftNode, rightNode);

    expect(previewFile?.fileName).toBe("customer_join.transform");
    expect(previewFile?.columns.map((column) => column.key)).toEqual([
      "customer_id",
      "name",
      "segment",
      "right_segment"
    ]);
    expect(previewFile?.rows).toEqual([
      ["c-1", "Ava", "enterprise", "gold"],
      ["c-2", "Ben", "smb", ""]
    ]);
    expect(previewFile?.rowCount).toBe(2);
  });

  it("returns preview response metadata for local join editors", () => {
    const response = buildLocalJoinPreviewResponse(config, leftNode, rightNode);

    expect(response?.kind).toBe("pipeline_preview");
    expect(response?.inputs?.left?.sourceId).toBe("left");
    expect(response?.inputs?.right?.sourceId).toBe("right");
    expect(response?.provenance.provider).toBe("derived_join_preview");
  });

  it("builds local join transforms and graph drafts from config", () => {
    const transform = localJoinTransformFromConfig({
      config,
      label: "Customer Join",
      leftNode,
      rightNode,
      leftColumns: leftNode.localPreview?.columns ?? [],
      rightColumns: rightNode.localPreview?.columns ?? []
    });
    const existingTransform: JoinTransform = {
      ...transform,
      x: 12,
      y: 34
    };
    const draft = graphJoinDraftFromConfig({
      config: {
        ...config,
        transformId: "join-existing"
      },
      leftNode,
      rightNode,
      existingTransform,
      existingJoinNode: {
        ...leftNode,
        id: "join-existing",
        kind: "join",
        x: 56,
        y: 78
      },
      forcedId: "join-preview"
    });

    expect(transform).toMatchObject({
      id: "local-join:left:right:left:customer_id:customer_id:right_",
      rightSelectedColumnKeys: ["segment"],
      x: 64.5,
      y: 20
    });
    expect(draft).toMatchObject({
      id: "join-preview",
      label: "Customer Join",
      x: 56,
      y: 78
    });
  });

  it("projects local join transforms into graph nodes and input edges", () => {
    const join: JoinTransform = {
      id: "join-1",
      label: "Customer Join",
      leftNodeId: "left",
      rightNodeId: "right",
      joinType: "left",
      leftKey: "customer_id",
      rightKey: "customer_id",
      rightSelectedColumnKeys: ["segment"],
      x: 70,
      y: 30
    };

    const joinNodes = localJoinNodesFromTransforms([join], [leftNode, rightNode]);
    const edges = localJoinEdgesFromTransforms([join], [...joinNodes, leftNode, rightNode]);

    expect(joinNodes).toHaveLength(1);
    expect(joinNodes[0]).toMatchObject({
      id: "join-1",
      kind: "join",
      label: "Customer Join",
      localPreview: {
        rows: [["c-1", "Ava", "enterprise", "gold"], ["c-2", "Ben", "smb", ""]]
      }
    });
    expect(edges.map((edge) => [edge.from, edge.to, edge.id])).toEqual([
      ["left", "join-1", "edge:join-1:left"],
      ["right", "join-1", "edge:join-1:right"]
    ]);
  });
});
