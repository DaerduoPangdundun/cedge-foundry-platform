import assert from "node:assert/strict";
import test from "node:test";

import {
  defaultExecutionPayloadBlobGcOptions,
  executionPayloadBlobGcAdvisoryLockSql,
  executionPayloadBlobGcDeleteSql,
  executionPayloadBlobGcPlanSql,
  maintainExecutionPayloadBlobs
} from "./maintain_foundry_platform_execution_payload_blobs.mjs";

test("execution payload blob GC SQL is bounded, age-gated, tenant-keyed, and reference-safe", () => {
  const planSql = executionPayloadBlobGcPlanSql();
  const deleteSql = executionPayloadBlobGcDeleteSql();

  for (const sql of [planSql, deleteSql]) {
    assert.match(sql, /payloads\.created_at < \$1::timestamptz/);
    assert.match(sql, /platform_executions executions/);
    assert.match(sql, /platform_execution_attempts attempts/);
    assert.match(sql, /executions\.organization_id = payloads\.organization_id/);
    assert.match(sql, /attempts\.space_id = payloads\.space_id/);
    assert.match(sql, /body_digest = payloads\.payload_digest/);
    assert.match(sql, /limit \$2/);
    assert.doesNotMatch(sql, /returning payloads\.payload/);
  }
  assert.match(deleteSql, /for update of payloads skip locked/);
  assert.match(deleteSql, /delete from platform_execution_payload_blobs/);
  assert.ok(deleteSql.match(/platform_executions executions/g)?.length >= 2);
  assert.ok(deleteSql.match(/platform_execution_attempts attempts/g)?.length >= 2);
  assert.match(executionPayloadBlobGcAdvisoryLockSql(), /pg_try_advisory_xact_lock/);
});

test("execution payload blob GC defaults to a bounded read-only plan", async () => {
  const queries = [];
  const client = {
    async query(sql, params) {
      queries.push({ sql, params });
      return { rows: [{ candidate_rows: "3", candidate_logical_bytes: "4096" }] };
    }
  };

  const result = await maintainExecutionPayloadBlobs(client, {
    now: new Date("2026-08-21T00:00:00.000Z")
  });

  assert.equal(result.mode, "dry-run");
  assert.equal(result.cutoffAt, "2026-08-20T00:00:00.000Z");
  assert.equal(result.candidateRows, 3);
  assert.equal(result.candidateLogicalBytes, 4096);
  assert.equal(result.deletedRows, 0);
  assert.equal(queries.length, 1);
  assert.equal(
    queries[0].params[1],
    defaultExecutionPayloadBlobGcOptions.batchSize
      * defaultExecutionPayloadBlobGcOptions.maxBatches + 1
  );
});

test("execution payload blob GC applies locked batches and stops after a short batch", async () => {
  const commands = [];
  let deleteCalls = 0;
  const client = {
    async query(sql) {
      commands.push(sql);
      if (sql.includes("pg_try_advisory_xact_lock")) return { rows: [{ acquired: true }] };
      if (sql.includes("delete from platform_execution_payload_blobs")) {
        deleteCalls += 1;
        return deleteCalls === 1
          ? { rows: [{ deleted_rows: "2", deleted_logical_bytes: "200" }] }
          : { rows: [{ deleted_rows: "0", deleted_logical_bytes: "0" }] };
      }
      return { rows: [] };
    }
  };

  const result = await maintainExecutionPayloadBlobs(client, {
    dryRun: false,
    now: new Date("2026-08-21T00:00:00.000Z"),
    batchSize: 2,
    maxBatches: 3
  });

  assert.equal(result.status, "ok");
  assert.equal(result.deletedRows, 2);
  assert.equal(result.deletedLogicalBytes, 200);
  assert.equal(result.batches, 2);
  assert.equal(commands.filter((sql) => sql === "begin").length, 2);
  assert.equal(commands.filter((sql) => sql === "commit").length, 2);
});

test("execution payload blob GC reports a competing maintenance runner without deleting", async () => {
  const commands = [];
  const client = {
    async query(sql) {
      commands.push(sql);
      if (sql.includes("pg_try_advisory_xact_lock")) return { rows: [{ acquired: false }] };
      return { rows: [] };
    }
  };

  const result = await maintainExecutionPayloadBlobs(client, { dryRun: false });

  assert.equal(result.status, "busy");
  assert.equal(result.deletedRows, 0);
  assert.equal(commands.includes("rollback"), true);
  assert.equal(commands.some((sql) => sql.includes("delete from platform_execution_payload_blobs")), false);
});
