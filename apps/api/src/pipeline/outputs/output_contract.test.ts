import assert from "node:assert/strict";
import test from "node:test";
import type {
  PipelineDatasetOutputSettings,
  PipelineDeploymentArtifact
} from "#shared/pipeline";
import {
  applyPipelineOutputContracts,
  normalizePipelineDatasetOutputSettings
} from "./output_contract.js";

function artifact(overrides: Partial<PipelineDeploymentArtifact> = {}): PipelineDeploymentArtifact {
  return {
    targetId: "output-1",
    nodeKind: "output",
    datasetName: "Parts",
    materializedAt: "2026-07-31T00:00:00.000Z",
    rowCount: 3,
    columns: [
      { key: "part_number", label: "Part number", type: "String" },
      { key: "quantity", label: "Quantity", type: "Integer" },
      { key: "description", label: "Description", type: "String" }
    ],
    rows: [
      ["A-1", "1", "First"],
      ["A-2", "2", "Second"],
      ["A-3", "3", "Third"]
    ],
    provenance: {
      provider: "test",
      sourceIds: ["source-1"],
      syncIds: ["sync-1"],
      security: { markings: [] },
      diagnostics: []
    },
    ...overrides
  };
}

function apply(settings: PipelineDatasetOutputSettings): PipelineDeploymentArtifact {
  return applyPipelineOutputContracts([artifact()], { "output-1": settings })[0]!;
}

test("configured output schema reorders, renames, and drops columns", () => {
  const result = apply({
    schema: {
      mode: "configured",
      columns: [
        {
          key: "qty",
          label: "Required quantity",
          type: "number",
          sourceColumnKey: "quantity",
          required: true
        },
        {
          key: "part_id",
          type: "string",
          sourceColumnKey: "part_number",
          required: true
        },
        {
          key: "optional_missing",
          type: "string",
          sourceColumnKey: "not_available"
        }
      ]
    }
  });

  assert.deepEqual(result.columns.map((column) => column.key), ["qty", "part_id"]);
  assert.deepEqual(result.rows[0], ["1", "A-1"]);
  assert.equal(result.outputContract?.configuredColumnCount, 2);
  assert.equal(result.outputContract?.droppedColumnCount, 1);
});

test("missing required schema source column blocks the build", () => {
  assert.throws(() => apply({
    schema: {
      mode: "configured",
      columns: [{
        key: "required",
        type: "string",
        sourceColumnKey: "not_available",
        required: true
      }]
    }
  }), (error: unknown) => {
    assert.equal((error as { status?: number }).status, 422);
    return /required schema source column not_available/.test((error as Error).message);
  });
});

test("schema type mismatch blocks the build", () => {
  assert.throws(() => apply({
    schema: {
      mode: "configured",
      columns: [{
        key: "quantity",
        type: "timestamp",
        sourceColumnKey: "quantity",
        required: true
      }]
    }
  }), /expects timestamp but source quantity is Integer/);
});

test("output contracts preserve normalized expectation definitions for post-write evaluation", () => {
  const result = apply({
    expectations: [
      { id: "min-rows", kind: "rowCountMinimum", threshold: 3 },
      { id: "max-rows", kind: "rowCountMaximum", threshold: 3 },
      { id: "primary-key", kind: "primaryKey", columnKeys: ["part_number", "quantity"] }
    ]
  });

  assert.equal(result.outputContract?.writeMode, "default");
  assert.equal(result.outputContract?.expectations.length, 0);
  assert.deepEqual(
    result.outputContract?.expectationDefinitions?.map((expectation) => expectation.kind),
    ["rowCountMinimum", "rowCountMaximum", "primaryKey"]
  );
  assert.match(result.provenance.diagnostics.at(-1) ?? "", /configured with 3 expectations/);
});

test("Virtual Table contracts carry expectations without dataset write settings", () => {
  const result = applyPipelineOutputContracts([artifact({
    nodeKind: "localOutput",
    virtualTableOutput: {
      virtualTableId: "parts-external",
      title: "Parts external",
      sourceId: "s3-source",
      locator: { kind: "object_storage", path: "exports/parts", format: "parquet" }
    }
  })], {
    "output-1": {
      expectations: [{ id: "minimum", kind: "rowCountMinimum", threshold: 2 }]
    }
  })[0]!;

  assert.equal(result.outputContract?.schemaMode, "inherit");
  assert.equal(result.outputContract?.writeMode, "default");
  assert.equal(result.outputContract?.writeFormat, undefined);
  assert.deepEqual(result.outputContract?.expectationDefinitions, [
    { id: "minimum", kind: "rowCountMinimum", threshold: 2 }
  ]);
  assert.match(result.provenance.diagnostics.at(-1) ?? "", /Virtual Table snapshot configured/);
});

test("keyed write modes fail closed without primary key columns", () => {
  assert.throws(
    () => apply({ writeMode: { mode: "snapshotReplace", primaryKeyColumnKeys: ["missing"] } }),
    /unavailable primary key column missing/
  );
  assert.throws(
    () => apply({ writeMode: { mode: "snapshotReplace" } }),
    (error: unknown) => {
      assert.equal((error as { status?: number }).status, 422);
      return /requires primary key columns/.test((error as Error).message);
    }
  );
});

test("object outputs inherit their governed Ontology primary key for keyed Dataset writes", () => {
  const result = applyPipelineOutputContracts([artifact({
    ontologyOutput: {
      objectTypeId: "Part",
      objectTypeName: "Part",
      primaryKeyColumnKey: "part_number"
    }
  })], {
    "output-1": { writeMode: { mode: "snapshotReplace" } }
  })[0]!;

  assert.deepEqual(result.outputContract?.primaryKeyColumnKeys, ["part_number"]);
  assert.match(result.provenance.diagnostics.join("\n"), /inherited from Ontology output column part_number/);
});

test("normalizer ignores malformed records and disabled expectations", () => {
  const normalized = normalizePipelineDatasetOutputSettings({
    " output-1 ": {
      schema: {
        mode: "configured",
        columns: [
          { key: "id", type: "String", sourceColumnKey: "part_number", required: true },
          { key: "", type: "String", sourceColumnKey: "bad" }
        ]
      },
      expectations: [
        { id: "enabled", kind: "rowCountMinimum", threshold: 1 },
        { id: "primary-key", kind: "primaryKey", columnKeys: ["part_number", "quantity"] },
        { id: "disabled", kind: "rowCountMinimum", threshold: 1, enabled: false },
        { id: "invalid", kind: "unknown" }
      ],
      writeMode: { mode: "alwaysAppend" }
    },
    invalid: "not-an-object"
  });

  assert.deepEqual(Object.keys(normalized), ["output-1"]);
  assert.equal(normalized["output-1"]?.schema?.columns.length, 1);
  assert.deepEqual(
    normalized["output-1"]?.expectations?.map((candidate) => candidate.id),
    ["enabled", "primary-key"]
  );
  assert.equal(normalized["output-1"]?.writeMode?.mode, "alwaysAppend");
});

test("artifacts without output settings remain byte-for-byte equivalent", () => {
  const source = artifact();
  const result = applyPipelineOutputContracts([source], {});
  assert.equal(result[0], source);
});
