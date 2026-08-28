import { describe, expect, it } from "vitest";
import type { PipelineNode } from "../core/pipelineTypes";
import { pipelineDeployInvalidObjectOutputNodes } from "./PipelineDeployPanel";

function node(id: string, ontologyOutput?: Record<string, unknown>): PipelineNode {
  return {
    id,
    kind: "output",
    label: id,
    subtitle: "",
    status: "ready",
    target: id,
    payload: { ontologyOutput },
    x: 0,
    y: 0,
    localPreview: {
      kind: "tabular",
      fileName: `${id}.csv`,
      sizeBytes: 1,
      columns: [{ key: "id", label: "ID", type: "String" }],
      rows: [["1"]],
      rowCount: 1,
      datasetName: id
    }
  } as PipelineNode;
}

describe("Pipeline deploy Object output validation", () => {
  it("blocks only selected Object outputs with incomplete contracts", () => {
    const nodes = [
      node("dataset"),
      node("invalid", { objectTypeName: "Part" }),
      node("valid", { objectTypeId: "Part", objectTypeName: "Part", primaryKeyColumnKey: "id" })
    ];
    expect(pipelineDeployInvalidObjectOutputNodes(nodes, new Set(["dataset", "invalid", "valid"]))
      .map((candidate) => candidate.id)).toEqual(["invalid"]);
    expect(pipelineDeployInvalidObjectOutputNodes(nodes, new Set(["valid"]))).toEqual([]);
  });
});
