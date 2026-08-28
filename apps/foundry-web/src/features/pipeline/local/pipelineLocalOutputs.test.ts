import { describe, expect, it } from "vitest";
import {
  localOutputDefaultTargetName,
  localOutputLayoutPlanForNode,
  localOutputRecordFromNode,
  nodePositionsWithLocalOutput,
  renamedLocalOutputRecord
} from "./pipelineLocalOutputs";
import type {
  PipelineLocalFilePreview,
  PipelineLocalOutputRecord,
  PipelineNode
} from "../core/pipelineTypes";

const preview: PipelineLocalFilePreview = {
  kind: "tabular",
  fileName: "orders.csv",
  sizeBytes: 128,
  columns: [{ key: "id", label: "ID", type: "String" }],
  rows: [["A-1"]],
  rowCount: 1,
  datasetName: "Orders"
};

function node(id: string, x = 20): PipelineNode {
  return {
    id,
    kind: "sync",
    label: "Orders",
    subtitle: "ready",
    status: "ready",
    x,
    y: 30,
    payload: {} as PipelineNode["payload"],
    localPreview: preview,
    provenance: {
      sourceContract: "test",
      confidence: "derived"
    }
  };
}

describe("pipelineLocalOutputs", () => {
  it("builds local output records while preserving existing names unless reset", () => {
    const sourceNode = node("source-1");
    const existingRecord: PipelineLocalOutputRecord = {
      id: "local-output:source-1",
      sourceNodeId: "source-1",
      targetName: "Existing Name",
      createdAt: "2026-06-02T00:00:00.000Z",
      preview
    };

    expect(localOutputDefaultTargetName(sourceNode, "New Dataset")).toBe("Orders");
    expect(localOutputRecordFromNode({
      node: sourceNode,
      defaultTargetName: "Orders",
      existingRecord,
      createdAt: "ignored"
    })).toMatchObject({
      id: "local-output:source-1",
      targetName: "Existing Name",
      createdAt: "2026-06-02T00:00:00.000Z"
    });
    expect(localOutputRecordFromNode({
      node: sourceNode,
      defaultTargetName: "Orders",
      existingRecord,
      resetName: true
    })?.targetName).toBe("Orders");
  });

  it("derives transformed output names from the upstream node and aligns preview metadata", () => {
    const transformNode = {
      ...node("local-transform:source-1"),
      label: "clean Orders",
      localTransform: {
        sourceNodeId: "source-1",
        steps: [{ id: "select-id", kind: "selectColumns", columnKey: "id", dropColumnKeys: [] }]
      }
    } satisfies PipelineNode;

    const targetName = localOutputDefaultTargetName(transformNode, "New dataset");
    const record = localOutputRecordFromNode({
      node: transformNode,
      defaultTargetName: targetName,
      createdAt: "2026-06-02T00:00:00.000Z"
    });

    expect(targetName).toBe("clean Orders output");
    expect(record).toMatchObject({
      targetName: "clean Orders output",
      preview: {
        datasetName: "clean Orders output",
        fileName: "clean Orders output.csv"
      }
    });
  });

  it("places outputs relative to sources without shifting existing infinite-canvas positions", () => {
    const sourceNode = { ...node("source-1", 120), y: -90 };
    const otherNode = { ...node("source-2", -40), y: 170 };
    const plan = localOutputLayoutPlanForNode(sourceNode);

    expect(plan).toMatchObject({
      outputId: "local-output:source-1",
      outputPosition: {
        x: 141.5,
        y: -90
      }
    });
    expect(plan && nodePositionsWithLocalOutput({
      "source-1": { x: 120, y: -90 },
      "source-2": { x: -40, y: 170 }
    }, [sourceNode, otherNode], plan)).toEqual({
      "source-1": { x: 120, y: -90 },
      "source-2": { x: -40, y: 170 },
      "local-output:source-1": { x: 141.5, y: -90 }
    });
    expect(localOutputLayoutPlanForNode({ ...node("source-3", -120), y: -70 })?.outputPosition).toEqual({ x: -98.5, y: -70 });
  });

  it("renames output records and keeps preview metadata aligned", () => {
    const record = localOutputRecordFromNode({
      node: node("source-1"),
      defaultTargetName: "Orders",
      createdAt: "2026-06-02T00:00:00.000Z"
    });

    expect(record && renamedLocalOutputRecord(record, "Clean Orders")).toMatchObject({
      targetName: "Clean Orders",
      preview: {
        datasetName: "Clean Orders",
        fileName: "Clean Orders.csv"
      }
    });
  });
});
