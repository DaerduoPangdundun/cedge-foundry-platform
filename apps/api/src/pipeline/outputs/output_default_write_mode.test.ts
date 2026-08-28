import assert from "node:assert/strict";
import test from "node:test";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";
import { planPipelineOutputWrite } from "./output_write_mode.js";

function artifact(input: {
  appendEligible: boolean;
  deltaMaterialized: boolean;
  rows?: string[][];
}): PipelineDeploymentArtifact {
  const rows = input.rows ?? [["B"]];
  return {
    targetId: "output-default",
    nodeKind: "output",
    datasetName: "Parts",
    materializedAt: "2026-08-01T00:00:00.000Z",
    rowCount: rows.length,
    columns: [{ key: "id", label: "ID", type: "String" }],
    rows,
    outputContract: {
      schemaMode: "configured",
      configuredColumnCount: 1,
      droppedColumnCount: 0,
      writeMode: "default",
      expectations: []
    },
    defaultWriteModeEvidence: {
      previousBuildAt: "2026-07-31T00:00:00.000Z",
      incrementalSyncIds: ["sync-parts"],
      runs: [],
      appendEligible: input.appendEligible,
      deltaMaterialized: input.deltaMaterialized,
      reasons: []
    },
    provenance: {
      provider: "test",
      sourceIds: [],
      syncIds: ["sync-parts"],
      security: { markings: [] },
      diagnostics: []
    }
  };
}

test("Default appends only a materialized eligible incremental delta", () => {
  const plan = planPipelineOutputWrite(
    artifact({ appendEligible: true, deltaMaterialized: true }),
    [["A"]]
  );
  assert.equal(plan.transactionType, "APPEND");
  assert.deepEqual(plan.fileArtifact.rows, [["B"]]);
  assert.deepEqual(plan.artifact.rows, [["A"], ["B"]]);
});

test("Default falls back to snapshot when transaction evidence is ineligible", () => {
  const plan = planPipelineOutputWrite(
    artifact({ appendEligible: false, deltaMaterialized: true }),
    [["A"]]
  );
  assert.equal(plan.transactionType, "SNAPSHOT");
  assert.deepEqual(plan.artifact.rows, [["B"]]);
});

test("Default falls back to snapshot when a delta was not materialized", () => {
  const plan = planPipelineOutputWrite(
    artifact({ appendEligible: true, deltaMaterialized: false }),
    [["A"]]
  );
  assert.equal(plan.transactionType, "SNAPSHOT");
});

test("the first Default build always initializes with a snapshot", () => {
  const plan = planPipelineOutputWrite(
    artifact({ appendEligible: true, deltaMaterialized: true }),
    null
  );
  assert.equal(plan.transactionType, "SNAPSHOT");
  assert.equal(plan.artifact.outputContract?.writeResult?.initialized, true);
});
