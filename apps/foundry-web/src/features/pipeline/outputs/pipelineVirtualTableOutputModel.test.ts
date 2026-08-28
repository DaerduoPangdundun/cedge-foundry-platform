import { describe, expect, it } from "vitest";
import type { PipelineLocalOutputRecord } from "#shared/pipeline";
import { pipelineInvalidSelectedVirtualTableOutputs, pipelineVirtualTableOutputIssues } from "./pipelineVirtualTableOutputModel";

const output = {
  id: "output-1",
  sourceNodeId: "source-1",
  targetName: "Parts external",
  createdAt: "2026-08-01T00:00:00.000Z",
  preview: { kind: "tabular", fileName: "parts.csv", sizeBytes: 1, columns: [], rows: [], rowCount: 1, datasetName: "Parts" },
  virtualTableOutput: {
    virtualTableId: "PartsExternal",
    title: "Parts external",
    sourceId: "s3-source",
    locator: { kind: "object_storage", path: "virtual-tables/parts", format: "parquet" }
  }
} satisfies PipelineLocalOutputRecord;

describe("Pipeline Virtual Table output model", () => {
  it("accepts a safe Parquet external locator", () => {
    expect(pipelineVirtualTableOutputIssues(output.virtualTableOutput, output)).toEqual([]);
  });

  it("blocks unsafe paths and duplicate selected resource IDs", () => {
    const unsafe = { ...output, id: "output-2", virtualTableOutput: { ...output.virtualTableOutput, locator: { kind: "object_storage" as const, path: "../escape", format: "parquet" as const } } };
    expect(pipelineVirtualTableOutputIssues(unsafe.virtualTableOutput, unsafe)).toContain("path");
    const duplicate = { ...output, id: "output-3" };
    expect(pipelineInvalidSelectedVirtualTableOutputs([output, duplicate], new Set([output.id, duplicate.id]))).toHaveLength(2);
  });
});
