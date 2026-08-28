import { describe, expect, it } from "vitest";
import { buildLocalUnionPreviewResponse, localUnionNodesFromTransforms } from "./pipelineLocalUnion";
import type { PipelineNode } from "../core/pipelineTypes";

function node(id: string, rows: string[][], type = "String"): PipelineNode {
  return {
    id,
    kind: "sync",
    label: id,
    subtitle: "sync",
    status: "ready",
    x: 20,
    y: 20,
    syncId: id,
    sourceId: "source",
    payload: {} as PipelineNode["payload"],
    localPreview: {
      kind: "tabular",
      fileName: `${id}.csv`,
      sizeBytes: 1,
      columns: [{ key: "id", label: "id", type }],
      rows,
      rowCount: rows.length,
      datasetName: id
    },
    provenance: { sourceContract: "test", confidence: "derived" }
  };
}

describe("pipeline local union", () => {
  it("concatenates matching local tabular previews", () => {
    const preview = buildLocalUnionPreviewResponse("Union", [
      node("left", [["1"]]),
      node("right", [["2"]])
    ]);
    expect(preview?.nodeKind).toBe("union");
    expect(preview?.rowCount).toBe(2);
    expect(preview?.rows).toEqual([["1"], ["2"]]);
  });

  it("fails closed with actionable schema mismatch diagnostics", () => {
    const preview = buildLocalUnionPreviewResponse("Union", [
      node("left", [["1"]]),
      node("right", [["2"]], "Double")
    ]);
    expect(preview?.ok).toBe(false);
    expect(preview?.provenance.diagnostics.some((item) => item.includes("incompatible column types"))).toBe(true);
    expect(localUnionNodesFromTransforms([{
      id: "union",
      label: "Union",
      inputNodeIds: ["left", "right"],
      x: 60,
      y: 20
    }], [node("left", [["1"]]), node("right", [["2"]], "Double")])).toEqual([]);
  });
});
