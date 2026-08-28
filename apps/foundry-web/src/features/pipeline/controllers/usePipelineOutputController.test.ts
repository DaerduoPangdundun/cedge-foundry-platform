import { describe, expect, it } from "vitest";
import {
  pipelineOutputControllerCanOpenNode,
  pipelineOutputRecordForNode
} from "./usePipelineOutputController";
import type {
  PipelineLocalFilePreview,
  PipelineLocalOutputRecord,
  PipelineNode
} from "../core/pipelineTypes";

function preview(): PipelineLocalFilePreview {
  return {
    kind: "tabular",
    fileName: "orders.csv",
    sizeBytes: 10,
    columns: [],
    rows: [],
    rowCount: 0,
    datasetName: "orders"
  };
}

function outputNode(id = "output-1"): PipelineNode {
  return {
    id,
    kind: "output",
    label: "Orders output",
    subtitle: "Ready",
    status: "ready",
    x: 10,
    y: 10,
    payload: { target: "orders", syncs: [] },
    localPreview: preview(),
    provenance: {
      sourceContract: "test",
      confidence: "derived"
    }
  };
}

function outputRecord(id = "output-1"): PipelineLocalOutputRecord {
  return {
    id,
    sourceNodeId: "source-1",
    targetName: "Orders",
    createdAt: "2026-06-03T00:00:00.000Z",
    preview: preview()
  };
}

describe("usePipelineOutputController", () => {
  it("opens local outputs only after deployment succeeds", () => {
    expect(pipelineOutputControllerCanOpenNode(outputNode(), "succeeded")).toBe(true);
    expect(pipelineOutputControllerCanOpenNode(outputNode(), "dirty")).toBe(false);
    expect(pipelineOutputControllerCanOpenNode(null, "succeeded")).toBe(false);
  });

  it("finds the tabular output record that belongs to an output node", () => {
    expect(pipelineOutputRecordForNode([outputRecord()], outputNode())?.targetName).toBe("Orders");
    expect(pipelineOutputRecordForNode([outputRecord("other")], outputNode())).toBeNull();
  });
});
