import { describe, expect, it } from "vitest";
import {
  localUploadRecordAfterAppend,
  localUploadNodeId,
  localUploadRecordFromResource,
  nodePositionsWithoutLocalUploadNodes,
  pipelineUploadDuplicateFileNames,
  pipelineUploadResourceName,
  reusablePipelineUploadRecord
} from "./pipelineLocalUploads";
import type {
  PendingPipelineUploadFile,
  PipelineNode
} from "../core/pipelineTypes";

function pendingFile(fileName: string): PendingPipelineUploadFile {
  return {
    fileName,
    sizeBytes: 32,
    contentBase64: "Zm9v",
    preview: {
      kind: "tabular",
      fileName,
      sizeBytes: 32,
      columns: [{ key: "id", label: "ID", type: "String" }],
      rows: [["A-1"]],
      rowCount: 1,
      datasetName: fileName.replace(/\.[^.]+$/, "")
    }
  };
}

function uploadNode(id: string): PipelineNode {
  return {
    id,
    kind: "source",
    label: id,
    subtitle: "upload",
    status: "ready",
    x: 20,
    y: 30,
    payload: {} as PipelineNode["payload"],
    provenance: {
      sourceContract: "test",
      confidence: "declared"
    }
  };
}

describe("pipelineLocalUploads", () => {
  it("derives upload resource names from pending files", () => {
    expect(pipelineUploadResourceName([pendingFile("orders.csv")], "Pipeline")).toBe("orders.csv");
    expect(pipelineUploadResourceName([pendingFile("orders.csv"), pendingFile("items.csv")], "Pipeline")).toBe("Pipeline uploads");
  });

  it("builds local upload records from created resources", () => {
    const record = localUploadRecordFromResource({
      resourceId: "resource-1",
      name: "Orders upload",
      createdAt: "2026-06-02T00:00:00.000Z"
    }, [pendingFile("orders.csv")]);

    expect(record).toMatchObject({
      resourceId: "resource-1",
      resourceName: "Orders upload",
      uploadedAt: "2026-06-02T00:00:00.000Z",
      files: [{ fileName: "orders.csv", datasetName: "orders" }]
    });
    expect(localUploadNodeId(record.resourceId, 0)).toBe("local-upload:resource-1:0");
  });

  it("reuses the largest upload resource and appends unique files", () => {
    const smaller = {
      resourceId: "official-snapshot",
      resourceName: "Official snapshot",
      uploadedAt: "2026-07-20T06:10:00.000Z",
      files: [pendingFile("official.csv").preview]
    };
    const canonical = {
      resourceId: "maritime-uploads",
      resourceName: "Maritime uploads",
      uploadedAt: "2026-07-20T06:00:00.000Z",
      files: [pendingFile("vessels.csv").preview, pendingFile("port-calls.csv").preview]
    };

    expect(reusablePipelineUploadRecord([smaller, canonical])?.resourceId).toBe("maritime-uploads");
    expect(pipelineUploadDuplicateFileNames(canonical, [pendingFile("VESSELS.csv")])).toEqual(["VESSELS.csv"]);
    expect(localUploadRecordAfterAppend(canonical, [pendingFile("weather.csv")], "2026-07-20T07:00:00.000Z"))
      .toMatchObject({
        resourceId: "maritime-uploads",
        uploadedAt: "2026-07-20T07:00:00.000Z",
        files: [
          { fileName: "vessels.csv" },
          { fileName: "port-calls.csv" },
          { fileName: "weather.csv" }
        ]
      });
  });

  it("removes stale node positions for previous local upload nodes", () => {
    const current = {
      "local-upload:resource-1:0": { x: 20, y: 30 },
      "local-upload:resource-1:1": { x: 24, y: 36 },
      "local-transform:other": { x: 45, y: 30 }
    };

    expect(nodePositionsWithoutLocalUploadNodes(current, [
      uploadNode("local-upload:resource-1:0"),
      uploadNode("local-upload:resource-1:1")
    ])).toEqual({
      "local-transform:other": { x: 45, y: 30 }
    });
    expect(nodePositionsWithoutLocalUploadNodes(current, [])).toBe(current);
  });
});
