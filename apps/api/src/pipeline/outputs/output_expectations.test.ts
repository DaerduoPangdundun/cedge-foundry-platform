import assert from "node:assert/strict";
import test from "node:test";
import type {
  PipelineDatasetOutputExpectation,
  PipelineDeploymentArtifact
} from "#shared/pipeline";
import {
  applyPipelineOutputArtifactExpectations,
  applyPipelineOutputExpectations
} from "./output_expectations.js";
import { applyPipelineOutputContracts } from "./output_contract.js";
import { planPipelineOutputWrite } from "./output_write_mode.js";

function artifact(
  rows: string[][],
  definitions: PipelineDatasetOutputExpectation[],
  writeMode: "alwaysAppend" | "default" = "alwaysAppend"
): PipelineDeploymentArtifact {
  return {
    targetId: "output-1",
    nodeKind: "output",
    datasetName: "Parts",
    materializedAt: "2026-07-31T00:00:00.000Z",
    rowCount: rows.length,
    columns: [
      { key: "id", label: "ID", type: "String" },
      { key: "version", label: "Version", type: "String" }
    ],
    rows,
    outputContract: {
      schemaMode: "inherit",
      configuredColumnCount: 0,
      droppedColumnCount: 0,
      writeMode,
      expectationDefinitions: definitions,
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

test("row count expectations evaluate the complete active output", () => {
  const definitions: PipelineDatasetOutputExpectation[] = [
    { id: "minimum", kind: "rowCountMinimum", threshold: 3 },
    { id: "maximum", kind: "rowCountMaximum", threshold: 3 }
  ];
  const plan = planPipelineOutputWrite(
    artifact([["C", "1"]], definitions),
    [["A", "1"], ["B", "1"]]
  );
  const result = applyPipelineOutputExpectations(plan);

  assert.equal(result.artifact.rowCount, 3);
  assert.deepEqual(
    result.artifact.outputContract?.expectations.map((expectation) => expectation.checkedRowCount),
    [3, 3]
  );
});

test("composite primary keys allow repeated individual values", () => {
  const result = applyPipelineOutputExpectations(planPipelineOutputWrite(
    artifact(
      [["A", "1"], ["A", "2"], ["B", "1"]],
      [{ id: "primary-key", kind: "primaryKey", columnKeys: ["id", "version"] }],
      "default"
    ),
    null
  ));

  assert.deepEqual(result.artifact.outputContract?.expectations[0], {
    id: "primary-key",
    kind: "primaryKey",
    status: "passed",
    observedValue: 0,
    checkedRowCount: 3,
    columnKeys: ["id", "version"]
  });
});

test("primary key expectations reject duplicates introduced across append transactions", () => {
  const plan = planPipelineOutputWrite(
    artifact(
      [["B", "2"]],
      [{ id: "primary-key", kind: "primaryKey", columnKeys: ["id"] }]
    ),
    [["A", "1"], ["B", "1"]]
  );

  assert.throws(
    () => applyPipelineOutputExpectations(plan),
    (error: unknown) => {
      assert.equal((error as { status?: number }).status, 422);
      return /1 duplicate primary keys/.test((error as Error).message);
    }
  );
});

test("primary key expectations reject null components and unavailable columns", () => {
  const nullPlan = planPipelineOutputWrite(
    artifact(
      [["A", ""]],
      [{ id: "primary-key", kind: "primaryKey", columnKeys: ["id", "version"] }],
      "default"
    ),
    null
  );
  const missingPlan = planPipelineOutputWrite(
    artifact(
      [["A", "1"]],
      [{ id: "primary-key", kind: "primaryKey", columnKeys: ["missing"] }],
      "default"
    ),
    null
  );

  assert.throws(() => applyPipelineOutputExpectations(nullPlan), /empty primary key value in version/);
  assert.throws(() => applyPipelineOutputExpectations(missingPlan), /unavailable column missing/);
});

test("legacy single-column expectations remain fail-closed", () => {
  const plan = planPipelineOutputWrite(
    artifact(
      [["A", "1"], ["A", ""]],
      [
        { id: "non-null", kind: "columnNonNull", columnKey: "version" },
        { id: "unique", kind: "columnUnique", columnKey: "id" }
      ],
      "default"
    ),
    null
  );

  assert.throws(() => applyPipelineOutputExpectations(plan), /1 null values/);
});

test("Virtual Table expectations are evaluated before external publication", () => {
  const configured = applyPipelineOutputContracts([{
    ...artifact([["A", "1"], ["B", "2"]], [{
      id: "minimum",
      kind: "rowCountMinimum",
      threshold: 2
    }], "default"),
    nodeKind: "localOutput",
    virtualTableOutput: {
      virtualTableId: "external-parts",
      title: "External parts",
      sourceId: "s3-source",
      locator: { kind: "object_storage", path: "exports/parts", format: "parquet" }
    }
  }], {
    "output-1": { expectations: [{ id: "minimum", kind: "rowCountMinimum", threshold: 2 }] }
  })[0]!;
  const validated = applyPipelineOutputArtifactExpectations(configured);

  assert.equal(validated.outputContract?.expectations[0]?.status, "passed");
  assert.equal(validated.outputContract?.expectations[0]?.checkedRowCount, 2);
  assert.match(validated.provenance.diagnostics.at(-1) ?? "", /Validated 1 output expectations/);

  const failing = applyPipelineOutputContracts([{
    ...configured,
    rows: [["A", "1"]],
    rowCount: 1,
    outputContract: undefined
  }], {
    "output-1": { expectations: [{ id: "minimum", kind: "rowCountMinimum", threshold: 2 }] }
  })[0]!;
  assert.throws(
    () => applyPipelineOutputArtifactExpectations(failing),
    (error: unknown) => (error as { status?: number }).status === 422
      && /row count 1/.test((error as Error).message)
  );
});
