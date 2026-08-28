import { describe, expect, it } from "vitest";
import {
  pipelineGraphClipboardFromLocalUploadNode,
  pipelineLocalUploadsWithPastedClipboard,
  pipelineLocalUploadsWithRenamedNode,
  pipelineLocalUploadsWithoutNode,
  pipelineNodeRid,
  pipelineOutputsPanelModeAfterNodeOpen,
  pipelineOutputsPanelModeAfterNodeSelect,
  pipelineSelectedSyncIdsAfterNodeSelect,
  pipelineSelectedSyncIdsForNode,
  pipelineShouldExpandOutputsPanelAfterNodeSelect,
  pipelineSelectionFromNode
} from "./usePipelineNodeInteractionController";
import type {
  PipelineLocalFilePreview,
  PipelineLocalUploadRecord,
  PipelineNode
} from "../core/pipelineTypes";

function preview(datasetName: string): PipelineLocalFilePreview {
  return {
    kind: "tabular",
    fileName: `${datasetName}.csv`,
    sizeBytes: 100,
    columns: [],
    rows: [],
    rowCount: 0,
    datasetName
  };
}

function uploadRecord(): PipelineLocalUploadRecord {
  return {
    resourceId: "resource-one",
    resourceName: "Uploads",
    uploadedAt: "2026-06-03T00:00:00.000Z",
    files: [preview("orders"), preview("customers")]
  };
}

function node(kind: PipelineNode["kind"], patch: Partial<PipelineNode> = {}): PipelineNode {
  return {
    id: `${kind}-node`,
    kind,
    label: `${kind} node`,
    status: "ready",
    payload: { kind },
    ...patch
  } as PipelineNode;
}

describe("usePipelineNodeInteractionController model helpers", () => {
  it("projects pipeline nodes into shell selections", () => {
    expect(pipelineSelectionFromNode(node("source", { sourceId: "source-one" }))).toMatchObject({
      type: "pipelineSource",
      id: "source-one"
    });
    expect(pipelineSelectionFromNode(node("sync", { syncId: "sync-one" }))).toMatchObject({
      type: "pipelineSync",
      id: "sync-one"
    });
    expect(pipelineSelectionFromNode(node("join"))).toMatchObject({
      type: "pipelineJoin",
      id: "join-node"
    });
    expect(pipelineSelectionFromNode(node("trainedModel"))).toMatchObject({
      type: "pipelineTrainedModel",
      id: "trainedModel-node"
    });
    expect(pipelineSelectionFromNode(node("output", { target: "dataset-one" }))).toMatchObject({
      type: "pipelineOutput",
      id: "dataset-one"
    });
  });

  it("chooses the most concrete node RID", () => {
    expect(pipelineNodeRid(node("source", {
      localResourceId: "resource-rid",
      sourceId: "source-rid"
    }))).toBe("resource-rid");
    expect(pipelineNodeRid(node("sync", {
      syncId: "sync-rid"
    }))).toBe("sync-rid");
    expect(pipelineNodeRid(node("output", {
      target: "target-rid"
    }))).toBe("target-rid");
  });

  it("keeps output config scoped to local materialized output nodes only", () => {
    const localOutput = node("output", {
      localPreview: preview("orders"),
      provenance: {
        sourceContract: "local_pipeline_output",
        confidence: "derived"
      }
    });
    expect(pipelineOutputsPanelModeAfterNodeSelect(localOutput, "outputs")).toBe("outputConfig");
    expect(pipelineOutputsPanelModeAfterNodeSelect(localOutput, "deploy")).toBe("deploy");
    expect(pipelineOutputsPanelModeAfterNodeSelect(node("output"), "outputs")).toBe("outputs");
    expect(pipelineOutputsPanelModeAfterNodeSelect(node("output"), "jobGroup")).toBe("jobGroup");
    expect(pipelineOutputsPanelModeAfterNodeSelect(node("sync"), "outputConfig")).toBe("outputs");
    expect(pipelineOutputsPanelModeAfterNodeSelect(node("sync"), "jobGroup")).toBe("outputs");
    expect(pipelineOutputsPanelModeAfterNodeSelect(node("source"), "outputConfig")).toBe("outputs");
    expect(pipelineOutputsPanelModeAfterNodeSelect(node("sync"), "deploy")).toBe("deploy");
  });

  it("opens any output node in output configuration unless deploy mode is active", () => {
    expect(pipelineOutputsPanelModeAfterNodeOpen(node("output"), "outputs")).toBe("outputConfig");
    expect(pipelineOutputsPanelModeAfterNodeOpen(node("output"), "jobGroup")).toBe("outputConfig");
    expect(pipelineOutputsPanelModeAfterNodeOpen(node("output"), "deploy")).toBe("deploy");
    expect(pipelineOutputsPanelModeAfterNodeOpen(node("sync"), "outputConfig")).toBe("outputs");
  });

  it("expands the output panel for selectable runnable nodes", () => {
    expect(pipelineShouldExpandOutputsPanelAfterNodeSelect(node("output"), "outputs")).toBe(true);
    expect(pipelineShouldExpandOutputsPanelAfterNodeSelect(node("sync"), "outputs")).toBe(true);
    expect(pipelineShouldExpandOutputsPanelAfterNodeSelect(node("output"), "jobGroup")).toBe(true);
    expect(pipelineShouldExpandOutputsPanelAfterNodeSelect(node("source"), "outputConfig")).toBe(true);
    expect(pipelineShouldExpandOutputsPanelAfterNodeSelect(node("source"), "deploy")).toBe(true);
    expect(pipelineShouldExpandOutputsPanelAfterNodeSelect(node("source"), "outputs")).toBe(false);
    expect(pipelineShouldExpandOutputsPanelAfterNodeSelect(node("join"), "outputs")).toBe(false);
  });

  it("keeps selected sync ids stable when selecting the same sync node again", () => {
    const syncNode = node("sync", { syncId: "sync-one" });
    const outputNode = node("output", {
      payload: {
        syncs: [
          { id: "sync-one" },
          { id: "sync-two" }
        ]
      } as PipelineNode["payload"]
    });
    const current = ["sync-one"];

    expect(pipelineSelectedSyncIdsForNode(syncNode)).toEqual(["sync-one"]);
    expect(pipelineSelectedSyncIdsForNode(outputNode)).toEqual(["sync-one", "sync-two"]);
    expect(pipelineSelectedSyncIdsAfterNodeSelect(syncNode, current)).toBe(current);
    expect(pipelineSelectedSyncIdsAfterNodeSelect(outputNode, current)).toEqual(["sync-one", "sync-two"]);
  });

  it("copies a local upload node into a graph clipboard payload", () => {
    const clipboard = pipelineGraphClipboardFromLocalUploadNode([
      uploadRecord()
    ], node("source", {
      id: "local-upload:resource-one:1",
      label: "customers",
      localPreview: preview("customers"),
      x: 18,
      y: 32
    }));

    expect(clipboard).toMatchObject({
      kind: "localUploadFile",
      resourceName: "Uploads",
      originPosition: { x: 18, y: 32 },
      file: {
        datasetName: "customers",
        fileName: "customers.csv"
      }
    });
    expect(pipelineGraphClipboardFromLocalUploadNode([uploadRecord()], node("source"))).toBeNull();
  });

  it("pastes a graph clipboard as a new local upload node", () => {
    const clipboard = pipelineGraphClipboardFromLocalUploadNode([
      uploadRecord()
    ], node("source", {
      id: "local-upload:resource-one:1",
      label: "customers",
      localPreview: preview("customers"),
      x: 18,
      y: 32
    }));
    expect(clipboard).not.toBeNull();

    const pasted = pipelineLocalUploadsWithPastedClipboard([
      uploadRecord()
    ], clipboard!, "2026-06-29T00:00:00.000Z");

    expect(pasted.nodeId).toBe("local-upload:clipboard-1782691200000:0");
    expect(pasted.nodePosition).toEqual({ x: 22, y: 36 });
    expect(pasted.uploads).toHaveLength(2);
    expect(pasted.uploads[1]).toMatchObject({
      resourceId: "clipboard-1782691200000",
      resourceName: "Uploads copy",
      files: [{
        datasetName: "customers copy",
        fileName: "customers copy.csv"
      }]
    });
  });

  it("renames and removes local upload file nodes immutably", () => {
    const renamed = pipelineLocalUploadsWithRenamedNode([
      uploadRecord()
    ], "local-upload:resource-one:1", "accounts");
    expect(renamed?.[0]?.files.map((file) => file.datasetName)).toEqual(["orders", "accounts"]);
    expect(renamed?.[0]?.files[1]?.fileName).toBe("customers.csv");

    const removedOne = pipelineLocalUploadsWithoutNode([
      uploadRecord()
    ], "local-upload:resource-one:0");
    expect(removedOne).toHaveLength(1);
    expect(removedOne?.[0]?.files.map((file) => file.datasetName)).toEqual(["customers"]);

    const removedLast = pipelineLocalUploadsWithoutNode([
      { ...uploadRecord(), files: [preview("orders")] }
    ], "local-upload:resource-one:0");
    expect(removedLast).toEqual([]);
    expect(pipelineLocalUploadsWithRenamedNode([uploadRecord()], "remote-node", "x")).toBeNull();
    expect(pipelineLocalUploadsWithoutNode([uploadRecord()], "remote-node")).toBeNull();
  });
});
