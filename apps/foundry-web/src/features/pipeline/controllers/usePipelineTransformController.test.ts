import { describe, expect, it } from "vitest";
import {
  pipelineCanOpenTransformEditor,
  pipelineOutputsPanelModeAfterTransformEditorOpen,
  pipelineTransformNextPathName,
  pipelineTransformsWithCommittedRecord,
  pipelineTransformsWithConfiguredBatchInference
} from "./usePipelineTransformController";
import type {
  PipelineLocalFilePreview,
  PipelineLocalTransformRecord,
  PipelineNode,
  PipelineTransformStep
} from "../core/pipelineTypes";

const columns = [
  { key: "name", label: "Name", type: "String" }
];

function preview(): PipelineLocalFilePreview {
  return {
    kind: "tabular",
    fileName: "orders.csv",
    sizeBytes: 128,
    columns,
    rows: [[" Ava "]],
    rowCount: 1,
    datasetName: "Orders"
  };
}

function sourceNode(): PipelineNode {
  return {
    id: "source-1",
    kind: "source",
    label: "Orders",
    subtitle: "local",
    status: "ready",
    x: 10,
    y: 20,
    payload: {} as PipelineNode["payload"],
    localPreview: preview(),
    provenance: {
      sourceContract: "test",
      confidence: "derived"
    }
  };
}

function transformRecord(patch: Partial<PipelineLocalTransformRecord> = {}): PipelineLocalTransformRecord {
  return {
    id: "local-transform:source-1",
    sourceNodeId: "source-1",
    label: "clean Orders",
    createdAt: "2026-06-03T00:00:00.000Z",
    steps: [{
      id: "trim-name",
      kind: "trimWhitespace",
      columnKey: "name"
    }],
    preview: preview(),
    ...patch
  };
}

describe("usePipelineTransformController model helpers", () => {
  it("names new transform paths predictably", () => {
    expect(pipelineTransformNextPathName(0, "Transform")).toBe("Transform");
    expect(pipelineTransformNextPathName(2, "Transform")).toBe("Transform (2)");
  });

  it("returns the outputs panel to list mode while the transform editor is open", () => {
    expect(pipelineOutputsPanelModeAfterTransformEditorOpen()).toBe("outputs");
  });

  it("opens the transform editor only for nodes with tabular previews", () => {
    expect(pipelineCanOpenTransformEditor(sourceNode())).toBe(true);
    expect(pipelineCanOpenTransformEditor({
      ...sourceNode(),
      localPreview: undefined,
      previewRequest: {
        nodeKind: "sync",
        syncId: "sync-orders",
        limit: 8
      }
    })).toBe(true);
    expect(pipelineCanOpenTransformEditor({
      ...sourceNode(),
      localPreview: undefined
    })).toBe(false);
    expect(pipelineCanOpenTransformEditor(null)).toBe(false);
  });

  it("adds and replaces committed transform records", () => {
    const commit = {
      sourceNodeId: "source-1",
      label: "ignored",
      steps: [{
        id: "trim-name",
        kind: "trimWhitespace",
        columnKey: "name"
      } satisfies PipelineTransformStep],
      columns,
      rows: [["Ava"]],
      rowCount: 1
    };

    const added = pipelineTransformsWithCommittedRecord([], {
      commit,
      sourceNode: sourceNode(),
      defaultTransformPathName: "Transform"
    });
    expect(added?.transformId).toBe("local-transform:source-1");
    expect(added?.transforms).toHaveLength(1);
    expect(added?.transforms[0]).toMatchObject({
      label: "clean Orders",
      preview: {
        rows: [["Ava"]]
      }
    });

    const replaced = pipelineTransformsWithCommittedRecord([
      transformRecord({ createdAt: "2026-06-01T00:00:00.000Z" })
    ], {
      commit: {
        ...commit,
        rows: [["Mina"]]
      },
      sourceNode: sourceNode(),
      defaultTransformPathName: "Transform"
    });
    expect(replaced?.transforms).toHaveLength(1);
    expect(replaced?.transforms[0]?.createdAt).toBe("2026-06-01T00:00:00.000Z");
    expect(replaced?.transforms[0]?.preview.rows).toEqual([["Mina"]]);
  });

  it("marks batch inference steps configured without mutating sibling records", () => {
    const batchStep: PipelineTransformStep = {
      id: "batch",
      kind: "batchInference",
      columnKey: "name",
      missingParameterIds: ["model"]
    };
    const result = pipelineTransformsWithConfiguredBatchInference([
      transformRecord({ steps: [batchStep] }),
      transformRecord({ id: "other", steps: [batchStep] })
    ], "local-transform:source-1");

    expect(result[0]?.steps[0]).toEqual({
      id: "batch",
      kind: "batchInference",
      columnKey: "name"
    });
    expect(result[1]?.steps[0]).toEqual(batchStep);
  });
});
