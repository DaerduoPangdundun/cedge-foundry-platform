import assert from "node:assert/strict";
import test from "node:test";
import type {
  PipelineDatasetOutputWriteMode,
  PipelineDeploymentArtifact
} from "#shared/pipeline";
import { planPipelineOutputWrite } from "./output_write_mode.js";

function artifact(
  mode: PipelineDatasetOutputWriteMode,
  rows: string[][],
  options: { postFilteringColumnKey?: string } = {}
): PipelineDeploymentArtifact {
  return {
    targetId: "output-1",
    nodeKind: "output",
    datasetName: "Parts",
    materializedAt: "2026-07-31T00:00:00.000Z",
    rowCount: rows.length,
    columns: [
      { key: "id", label: "ID", type: "String" },
      { key: "value", label: "Value", type: "String" },
      { key: "keep", label: "Keep", type: "Boolean" }
    ],
    rows,
    outputContract: {
      schemaMode: "configured",
      configuredColumnCount: 3,
      droppedColumnCount: 0,
      writeMode: mode,
      primaryKeyColumnKeys: ["id"],
      ...options,
      expectations: []
    },
    provenance: {
      provider: "test",
      sourceIds: [],
      syncIds: [],
      security: { markings: [] },
      diagnostics: []
    }
  };
}

test("first materialization initializes every mode with a snapshot", () => {
  const plan = planPipelineOutputWrite(
    artifact("alwaysAppend", [["A", "new", "true"]]),
    null
  );
  assert.equal(plan.transactionType, "SNAPSHOT");
  assert.equal(plan.artifact.outputContract?.writeResult?.initialized, true);
  assert.deepEqual(plan.artifact.rows, [["A", "new", "true"]]);
});

test("always append and changelog append the current transaction", () => {
  for (const mode of ["alwaysAppend", "changelog"] as const) {
    const plan = planPipelineOutputWrite(
      artifact(mode, [["B", "new", "true"]]),
      [["A", "old", "true"]]
    );
    assert.equal(plan.transactionType, "APPEND");
    assert.deepEqual(plan.fileArtifact.rows, [["B", "new", "true"]]);
    assert.deepEqual(plan.artifact.rows, [["A", "old", "true"], ["B", "new", "true"]]);
  }
});

test("append only new rows drops previous keys and current duplicates", () => {
  const plan = planPipelineOutputWrite(
    artifact("appendOnlyNewRows", [
      ["A", "changed", "true"],
      ["B", "first", "true"],
      ["B", "second", "true"],
      ["C", "new", "true"]
    ]),
    [["A", "old", "true"]]
  );
  assert.deepEqual(plan.fileArtifact.rows, [
    ["B", "first", "true"],
    ["C", "new", "true"]
  ]);
  assert.equal(plan.artifact.outputContract?.writeResult?.existingKeyRowCount, 1);
  assert.equal(plan.artifact.outputContract?.writeResult?.duplicateRowCount, 1);
});

test("snapshot difference keeps all current duplicates for newly seen keys", () => {
  const plan = planPipelineOutputWrite(
    artifact("snapshotDifference", [
      ["A", "changed", "true"],
      ["B", "first", "true"],
      ["B", "second", "true"]
    ]),
    [["A", "old", "true"]]
  );
  assert.equal(plan.transactionType, "SNAPSHOT");
  assert.deepEqual(plan.artifact.rows, [
    ["B", "first", "true"],
    ["B", "second", "true"]
  ]);
});

test("snapshot replace keeps one current row per key and replaces old keys", () => {
  const plan = planPipelineOutputWrite(
    artifact("snapshotReplace", [
      ["A", "first", "true"],
      ["A", "latest", "true"],
      ["C", "new", "true"]
    ]),
    [
      ["A", "old", "true"],
      ["B", "retained", "true"]
    ]
  );
  assert.deepEqual(plan.artifact.rows, [
    ["B", "retained", "true"],
    ["A", "latest", "true"],
    ["C", "new", "true"]
  ]);
  assert.equal(plan.artifact.outputContract?.writeResult?.duplicateRowCount, 1);
  assert.equal(plan.artifact.outputContract?.writeResult?.existingKeyRowCount, 1);
});

test("snapshot replace and remove lets true rows win and false-only keys delete old rows", () => {
  const plan = planPipelineOutputWrite(
    artifact("snapshotReplaceAndRemove", [
      ["A", "delete", "false"],
      ["B", "delete", "false"],
      ["B", "replacement", "true"],
      ["C", "new", "true"]
    ], { postFilteringColumnKey: "keep" }),
    [
      ["A", "old-a", "true"],
      ["B", "old-b", "true"],
      ["D", "retained", "true"]
    ]
  );
  assert.deepEqual(plan.artifact.rows, [
    ["D", "retained", "true"],
    ["B", "replacement", "true"],
    ["C", "new", "true"]
  ]);
  assert.equal(plan.artifact.outputContract?.writeResult?.removedRowCount, 1);
  assert.equal(plan.artifact.outputContract?.writeResult?.existingKeyRowCount, 2);
});

test("keyed modes fail closed on blank primary keys", () => {
  assert.throws(
    () => planPipelineOutputWrite(
      artifact("snapshotReplace", [["", "bad", "true"]]),
      [["A", "old", "true"]]
    ),
    (error: unknown) => (error as { status?: number }).status === 422
  );
});
