import assert from "node:assert/strict";
import test from "node:test";

import {
  countRepairPlanSqlStatements,
  summarizeReadiness,
  summarizeReadinessRepairPlan
} from "./check_foundry_platform_db_readiness.mjs";

test("summarizeReadiness reports ready when every check exits ok", () => {
  const result = summarizeReadiness([
    {
      id: "schemaBaseline",
      label: "Schema baseline checksum status",
      exitCode: 0,
      parsed: {
        status: "ok",
        summary: { matched: 1, mismatched: 0 }
      }
    },
    {
      id: "criticalIndexes",
      label: "Critical index status",
      exitCode: 0,
      parsed: {
        status: "ok",
        summary: { expected: 24, missing: 0, definitionDrift: 0, invalid: 0 }
      }
    }
  ]);

  assert.equal(result.status, "ready");
  assert.equal(result.checks.every((check) => check.ready), true);
  assert.deepEqual(result.checks.map((check) => check.status), ["ok", "ok"]);
});

test("summarizeReadiness reports not_ready for drifted checks", () => {
  const result = summarizeReadiness([
    {
      id: "schemaBaseline",
      label: "Schema baseline checksum status",
      exitCode: 1,
      parsed: {
        status: "drift",
        summary: { matched: 0, mismatched: 1 }
      }
    },
    {
      id: "criticalIndexes",
      label: "Critical index status",
      exitCode: 1,
      parsed: {
        status: "missing_and_definition_drift",
        summary: { expected: 24, missing: 6, definitionDrift: 1, invalid: 0 }
      }
    }
  ]);

  assert.equal(result.status, "not_ready");
  assert.deepEqual(result.checks.map((check) => check.ready), [false, false]);
  assert.deepEqual(result.checks.map((check) => check.status), ["drift", "missing_and_definition_drift"]);
});

test("summarizeReadiness preserves parser and stderr diagnostics", () => {
  const result = summarizeReadiness([{
    id: "schemaBaseline",
    label: "Schema baseline checksum status",
    exitCode: 1,
    error: "Unable to parse JSON output: boom",
    stderr: "stack trace"
  }]);

  assert.equal(result.status, "not_ready");
  assert.deepEqual(result.checks, [{
    id: "schemaBaseline",
    label: "Schema baseline checksum status",
    status: "error",
    ready: false,
    exitCode: 1,
    summary: undefined,
    error: "Unable to parse JSON output: boom",
    stderr: "stack trace"
  }]);
});

test("summarizeReadinessRepairPlan aggregates child repair plans", () => {
  const result = summarizeReadinessRepairPlan([
    {
      id: "schemaBaseline",
      label: "Schema baseline checksum status",
      exitCode: 1,
      parsed: {
        status: "drift",
        summary: { matched: 0, mismatched: 1 },
        repairPlan: {
          status: "review_required",
          readOnly: true,
          steps: [{
            action: "review_schema_baseline_drift",
            statusCorrectionSql: "update platform_schema_baseline set checksum = 'abc';"
          }]
        }
      }
    },
    {
      id: "criticalIndexes",
      label: "Critical index status",
      exitCode: 1,
      parsed: {
        status: "missing_indexes",
        summary: { expected: 24, missing: 1, definitionDrift: 0, invalid: 0 },
        repairPlan: [{
          action: "create_missing",
          transactionMode: "no_transaction_block",
          steps: [{
            sql: "create index concurrently example_idx on example_table (id);"
          }]
        }]
      }
    }
  ]);

  assert.equal(result.status, "not_ready");
  assert.equal(result.repairPlan.status, "review_required");
  assert.equal(result.repairPlan.readOnly, true);
  assert.equal(result.repairPlan.repairStepCount, 2);
  assert.equal(result.repairPlan.sqlStatementCount, 2);
  assert.deepEqual(
    result.repairPlan.checks.map((check) => [check.id, check.repairStepCount, check.sqlStatementCount]),
    [["schemaBaseline", 1, 1], ["criticalIndexes", 1, 1]]
  );
});

test("summarizeReadinessRepairPlan reports not_needed when ready", () => {
  const result = summarizeReadinessRepairPlan([{
    id: "schemaBaseline",
    label: "Schema baseline checksum status",
    exitCode: 0,
    parsed: {
      status: "ok",
      summary: { matched: 1, mismatched: 0 },
      repairPlan: {
        status: "ok",
        readOnly: true,
        steps: []
      }
    }
  }]);

  assert.equal(result.status, "ready");
  assert.equal(result.repairPlan.status, "not_needed");
  assert.equal(result.repairPlan.repairStepCount, 0);
  assert.equal(result.repairPlan.sqlStatementCount, 0);
});

test("countRepairPlanSqlStatements counts nested SQL steps and review SQL artifacts", () => {
  assert.equal(countRepairPlanSqlStatements({
    steps: [{
      statusCorrectionSql: "update platform_schema_baseline set checksum = 'abc';"
    }]
  }), 1);

  assert.equal(countRepairPlanSqlStatements([{
    action: "recreate_drifted",
    createSql: "create index concurrently example_idx__repair on example_table (id);",
    dropSql: "drop index concurrently example_idx;",
    renameSql: "alter index example_idx__repair rename to example_idx;",
    steps: [
      { sql: "create index concurrently example_idx__repair on example_table (id);" },
      { sql: "drop index concurrently example_idx;" },
      { sql: "alter index example_idx__repair rename to example_idx;" }
    ]
  }]), 3);
});
