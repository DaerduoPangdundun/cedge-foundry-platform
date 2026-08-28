import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";
import {
  applyPipelineOutputContracts,
  normalizePipelineDatasetOutputSettings
} from "./output_contract.js";

const artifact: PipelineDeploymentArtifact = {
  targetId: "output-1",
  nodeKind: "output",
  datasetName: "Parts",
  materializedAt: "2026-08-01T00:00:00.000Z",
  rowCount: 1,
  columns: [{ key: "id", label: "ID", type: "String" }],
  rows: [["P-1"]],
  provenance: { provider: "test", sourceIds: [], syncIds: [], security: { markings: [] }, diagnostics: [] }
};

test("normalization preserves an unmapped required schema column for fail-closed deployment", () => {
  const normalized = normalizePipelineDatasetOutputSettings({
    "output-1": {
      schema: {
        mode: "configured",
        columns: [{ key: "missing", type: "String", sourceColumnKey: "", required: true }]
      }
    }
  });
  assert.equal(normalized["output-1"]?.schema?.columns[0]?.sourceColumnKey, "");
  assert.throws(
    () => applyPipelineOutputContracts([artifact], normalized),
    /required schema source column .* is unavailable/
  );
});

test("configured schema rejects an empty output column name", () => {
  assert.throws(() => applyPipelineOutputContracts([artifact], {
    "output-1": {
      schema: {
        mode: "configured",
        columns: [{ key: "", type: "String", sourceColumnKey: "id", required: true }]
      }
    }
  }), /requires every column to have an output name/);
});
