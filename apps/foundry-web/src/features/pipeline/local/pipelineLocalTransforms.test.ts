import { describe, expect, it } from "vitest";
import {
  localTransformRecordFromCommit,
  renamedLocalTransformRecord,
  siblingOutputPositionAfterLocalTransformCommit
} from "./pipelineLocalTransforms";
import type {
  PipelineLocalFilePreview,
  PipelineNode,
  PipelineTransformStep
} from "../core/pipelineTypes";

const columns = [
  { key: "name", label: "Name", type: "String" }
];

function preview(kind: PipelineLocalFilePreview["kind"] = "tabular"): PipelineLocalFilePreview {
  return {
    kind,
    fileName: "orders.csv",
    sizeBytes: 128,
    columns,
    rows: [[" Ava "]],
    rowCount: 1,
    datasetName: "Orders"
  };
}

function sourceNode(localPreview: PipelineLocalFilePreview, label = "Orders"): PipelineNode {
  return {
    id: "source-1",
    kind: "source",
    label,
    subtitle: "local",
    status: "ready",
    x: 10,
    y: 20,
    payload: {} as PipelineNode["payload"],
    localPreview,
    provenance: {
      sourceContract: "test",
      confidence: "derived"
    }
  };
}

function remoteSourceNode(label = "Windchill Parts"): PipelineNode {
  return {
    id: "output:windchill-parts",
    kind: "output",
    label,
    subtitle: "1 sync contract",
    status: "ready",
    x: 70,
    y: 20,
    target: label,
    payload: {} as PipelineNode["payload"],
    provenance: {
      sourceContract: "data_connection.sync.target",
      confidence: "derived"
    }
  };
}

describe("pipelineLocalTransforms", () => {
  const trimStep: PipelineTransformStep = {
    id: "trim-name",
    kind: "trimWhitespace",
    columnKey: "name"
  };

  it("builds local transform records from editor commits", () => {
    const record = localTransformRecordFromCommit({
      commit: {
        sourceNodeId: "source-1",
        label: "ignored for source nodes",
        steps: [trimStep],
        columns,
        rows: [["Ava"]],
        rowCount: 1
      },
      sourceNode: sourceNode(preview()),
      defaultTransformPathName: "Transform",
      createdAt: "2026-06-02T00:00:00.000Z"
    });

    expect(record).toMatchObject({
      id: "local-transform:source-1",
      sourceNodeId: "source-1",
      label: "clean Orders",
      createdAt: "2026-06-02T00:00:00.000Z",
      preview: {
        kind: "tabular",
        fileName: "clean_orders.transform",
        rows: [["Ava"]],
        datasetName: "clean Orders"
      }
    });
  });

  it("builds transform records from remote Data Connection preview commits", () => {
    const record = localTransformRecordFromCommit({
      commit: {
        sourceNodeId: "output:windchill-parts",
        label: "Select part number",
        steps: [{ id: "select-number", kind: "selectColumns", columnKey: "number", dropColumnKeys: ["number"] }],
        columns: [{ key: "number", label: "Number", type: "CHAR" }],
        rows: [["WCAI-ROB-OT-ACTUATOR"]],
        rowCount: 25
      },
      sourceNode: remoteSourceNode(),
      defaultTransformPathName: "Transform",
      createdAt: "2026-06-02T00:00:00.000Z"
    });

    expect(record).toMatchObject({
      id: "local-transform:output:windchill-parts",
      sourceNodeId: "output:windchill-parts",
      label: "clean Windchill Parts",
      preview: {
        kind: "tabular",
        columns: [{ key: "number", label: "Number", type: "CHAR" }],
        rows: [["WCAI-ROB-OT-ACTUATOR"]],
        rowCount: 25,
        datasetName: "clean Windchill Parts"
      }
    });
    expect(record?.preview.sizeBytes).toBeGreaterThan(0);
  });

  it("preserves selected-column schema when a remote commit arrives without preview columns", () => {
    const record = localTransformRecordFromCommit({
      commit: {
        sourceNodeId: "output:windchill-parts",
        label: "Select part number",
        steps: [{ id: "select-number", kind: "selectColumns", columnKey: "Number", dropColumnKeys: ["Number"] }],
        columns: [],
        rows: [],
        rowCount: 0
      },
      sourceNode: remoteSourceNode(),
      defaultTransformPathName: "Transform"
    });

    expect(record?.preview.columns).toEqual([{ key: "Number", label: "Number", type: "String" }]);
  });

  it("blocks unstructured previews unless the commit extracts file rows", () => {
    expect(localTransformRecordFromCommit({
      commit: {
        sourceNodeId: "source-1",
        label: "Extract",
        steps: [trimStep],
        columns,
        rows: [["Ava"]],
        rowCount: 1
      },
      sourceNode: sourceNode(preview("unstructured")),
      defaultTransformPathName: "Transform"
    })).toBeNull();

    expect(localTransformRecordFromCommit({
      commit: {
        sourceNodeId: "source-1",
        label: "Extract",
        steps: [{ id: "extract", kind: "extractJsonRows", columnKey: "content" }],
        columns,
        rows: [["Ava"]],
        rowCount: 1
      },
      sourceNode: sourceNode(preview("unstructured")),
      defaultTransformPathName: "Transform"
    })?.label).toBe("clean Orders");

    expect(localTransformRecordFromCommit({
      commit: {
        sourceNodeId: "source-1",
        label: "Extract image text",
        steps: [{ id: "extract-image-text", kind: "extractTextFromImage", columnKey: "media_reference" }],
        columns,
        rows: [["Ava"]],
        rowCount: 1
      },
      sourceNode: sourceNode(preview("unstructured")),
      defaultTransformPathName: "Transform"
    })?.label).toBe("clean Orders");
  });

  it("renames transform records and shifts sibling output positions predictably", () => {
    const record = localTransformRecordFromCommit({
      commit: {
        sourceNodeId: "source-1",
        label: "Transform",
        steps: [trimStep],
        columns,
        rows: [["Ava"]],
        rowCount: 1
      },
      sourceNode: sourceNode(preview()),
      defaultTransformPathName: "Transform"
    });

    expect(record && renamedLocalTransformRecord(record, "Customer Clean")).toMatchObject({
      label: "Customer Clean",
      preview: {
        fileName: "customer_clean.transform",
        datasetName: "Customer Clean"
      }
    });
    expect(siblingOutputPositionAfterLocalTransformCommit(sourceNode(preview()), { x: 70, y: 20 })).toEqual({
      x: 70,
      y: 29
    });
    expect(siblingOutputPositionAfterLocalTransformCommit({
      ...sourceNode(preview()),
      y: 77
    }, { x: 70, y: 86 })).toBeNull();
  });
});
