import { describe, expect, it } from "vitest";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";
import {
  pipelineDeployExpectationFailure,
  pipelineDeployExpectationReportGroups
} from "./pipelineDeployExpectationsReportModel";

describe("pipeline deploy expectations report", () => {
  it("joins persisted results to their configured thresholds and columns", () => {
    const groups = pipelineDeployExpectationReportGroups([artifact()]);

    expect(groups).toEqual([{
      outputId: "output:parts",
      outputLabel: "entityset:ProdMgmt/Parts",
      rowCount: 85,
      items: [
        {
          checkedRowCount: 85,
          columnKeys: [],
          id: "row-count-maximum",
          kind: "rowCountMaximum",
          observedValue: 85,
          status: "passed",
          threshold: 85
        },
        {
          checkedRowCount: 85,
          columnKeys: ["_source_primary_key"],
          id: "primary-key",
          kind: "primaryKey",
          observedValue: 0,
          status: "passed",
          threshold: undefined
        }
      ]
    }]);
  });

  it("extracts a failed expectation without treating unrelated errors as checks", () => {
    expect(pipelineDeployExpectationFailure(
      "pipeline output output:parts expectation row-count-maximum failed: row count 85 exceeds 84"
    )).toEqual({
      expectationId: "row-count-maximum",
      outputLabel: "output:parts",
      reason: "row count 85 exceeds 84"
    });
    expect(pipelineDeployExpectationFailure("connector unavailable")).toBeNull();
  });
});

function artifact(): PipelineDeploymentArtifact {
  return {
    targetId: "output:parts",
    nodeKind: "output",
    datasetName: "entityset:ProdMgmt/Parts",
    materializedAt: "2026-07-31T06:34:35.656Z",
    rowCount: 85,
    columns: [],
    rows: [],
    outputContract: {
      configuredColumnCount: 0,
      droppedColumnCount: 0,
      schemaMode: "inherit",
      writeMode: "default",
      expectationDefinitions: [
        { id: "row-count-maximum", kind: "rowCountMaximum", threshold: 85 },
        { id: "primary-key", kind: "primaryKey", columnKeys: ["_source_primary_key"] }
      ],
      expectations: [
        {
          id: "row-count-maximum",
          kind: "rowCountMaximum",
          status: "passed",
          observedValue: 85,
          checkedRowCount: 85
        },
        {
          id: "primary-key",
          kind: "primaryKey",
          status: "passed",
          observedValue: 0,
          checkedRowCount: 85,
          columnKeys: ["_source_primary_key"]
        }
      ]
    },
    provenance: {
      provider: "windchill",
      sourceIds: ["source"],
      syncIds: ["sync"],
      security: { markings: [] },
      diagnostics: []
    }
  };
}
