import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyPostgresTempIoQuery,
  normalizePostgresTempIoStatement,
  postgresSettingBytes,
  readPostgresTempIo,
  summarizePostgresTempIo
} from "./check_foundry_platform_db_storage_temp_io.mjs";

test("PostgreSQL memory settings parse binary units and preserve disabled limits", () => {
  assert.equal(postgresSettingBytes("4MB"), 4 * 1024 ** 2);
  assert.equal(postgresSettingBytes("1GB"), 1024 ** 3);
  assert.equal(postgresSettingBytes("-1"), -1);
  assert.equal(postgresSettingBytes("not-a-size"), null);
});

test("temp I/O query classification exposes operation and relation without SQL text", () => {
  assert.deepEqual(classifyPostgresTempIoQuery(
    "with rows as (select 1) insert into public.platform_dataset_kernel_primitives select * from rows"
  ), { operation: "insert_into", relation: "platform_dataset_kernel_primitives" });
  assert.deepEqual(classifyPostgresTempIoQuery(
    "with recursive chain as (select * from platform_object_index_snapshots) select * from chain"
  ), { operation: "select", relation: "platform_object_index_snapshots" });
});

test("temp I/O normalization gates rates and per-call amplification", () => {
  const statement = normalizePostgresTempIoStatement({
    query_id: "42",
    query_role: "runtime",
    calls: 10,
    rows: 100,
    stats_since: "2026-08-10T00:00:00.000Z",
    stats_age_hours: 1,
    temp_blks_read: 10,
    temp_blks_written: 100_000,
    query: "insert into platform_events select 1"
  }, {
    warningQueryWrittenBytesPerHour: 100,
    criticalQueryWrittenBytesPerHour: 2_000_000_000,
    warningWrittenBytesPerCall: 100,
    criticalWrittenBytesPerCall: 2_000_000_000,
    minimumCallsForPerCallGate: 5
  });
  assert.equal(statement.status, "attention");
  assert.equal(statement.tempWrittenBytes, 819_200_000);
  assert.equal(statement.tempWrittenBytesPerCall, 81_920_000);
  assert.equal("query" in statement, false);
  assert.deepEqual(statement.reasons, ["query_temp_bytes_per_hour", "query_temp_bytes_per_call"]);
});

test("temp I/O summary distinguishes historical totals from normalized rates", () => {
  const summary = summarizePostgresTempIo({
    database: {
      temp_files: 12,
      temp_bytes: 10_000,
      work_mem: "4MB",
      temp_file_limit: "1GB",
      log_temp_files: "64MB",
      observation_started_at: "2026-08-09T00:00:00.000Z",
      observation_age_hours: 24
    },
    statements: [{
      query_id: "1",
      calls: 20,
      rows: 20,
      stats_since: "2026-08-09T00:00:00.000Z",
      stats_age_hours: 24,
      temp_blks_read: 0,
      temp_blks_written: 1,
      total_temp_written_bytes: 8192,
      total_stats_started_at: "2026-08-09T00:00:00.000Z",
      total_stats_age_hours: 24,
      query: "insert into platform_events select 1"
    }],
    available: true
  });
  assert.equal(summary.status, "ok");
  assert.equal(summary.summary.databaseTempBytes, 10_000);
  assert.equal(summary.summary.statementTempWrittenBytes, 8192);
  assert.equal(summary.summary.statementAttributionAvailable, true);
  assert.equal(summary.summary.statementAttributedRatio, 0.8192);
  assert.equal(summary.statements.length, 1);
  assert.equal(summary.summary.tempFileLimitBytes, 1024 ** 3);
});

test("temp I/O attribution rejects totals from mismatched statistics epochs", () => {
  const summary = summarizePostgresTempIo({
    database: {
      temp_bytes: 10_000,
      observation_started_at: "2026-08-10T09:00:00.000Z",
      observation_age_hours: 2
    },
    statements: [{
      query_id: "1",
      calls: 10,
      stats_since: "2026-08-07T04:00:00.000Z",
      stats_age_hours: 79,
      temp_blks_written: 1,
      total_temp_written_bytes: 8192,
      total_stats_started_at: "2026-08-07T04:00:00.000Z",
      total_stats_age_hours: 79,
      query: "insert into platform_events select 1"
    }],
    available: true
  });
  assert.equal(summary.status, "ok");
  assert.equal(summary.summary.statementAttributionAvailable, false);
  assert.equal(summary.summary.statementAttributedRatio, null);
  assert.equal(summary.summary.statementAttributionReason, "temp_io_attribution_windows_misaligned");
  assert.equal(summary.summary.statementAttributionWindowSkewMs, 77 * 60 * 60 * 1000);
});

test("temp I/O summary gates authoritative database spill rate independently of statement attribution", () => {
  const summary = summarizePostgresTempIo({
    database: {
      temp_bytes: 6 * 1024 ** 3,
      observation_started_at: "2026-08-10T09:00:00.000Z",
      observation_age_hours: 1,
      temp_file_limit: "1GB",
      log_temp_files: "64MB"
    },
    statements: [],
    available: true
  });
  assert.equal(summary.status, "critical");
  assert.equal(summary.summary.databaseTempBytesPerHour, 6 * 1024 ** 3);
  assert.deepEqual(summary.summary.reasons, ["critical_database_temp_bytes_per_hour"]);
});

test("temp I/O summary flags unbounded and unlogged executor spill", () => {
  const summary = summarizePostgresTempIo({
    database: { temp_file_limit: "-1", log_temp_files: "-1" },
    statements: [],
    available: true
  });
  assert.equal(summary.effectiveStatus, "attention");
  assert.deepEqual(summary.summary.reasons, ["temp_file_limit_unbounded", "temp_file_logging_disabled"]);
});

test("temp I/O reader stays sequential, bounded, and fails open only for optional attribution", async () => {
  const sql = [];
  const client = {
    async query(statement, params) {
      sql.push(statement);
      assert.ok(!params || params[0] <= 100);
      if (statement.includes("from pg_stat_database")) {
        return { rows: [{
          temp_files: 2,
          temp_bytes: 4096,
          observation_age_hours: 2,
          work_mem: "4MB",
          temp_file_limit: "1GB",
          log_temp_files: "64MB"
        }] };
      }
      if (statement.includes("from pg_extension")) {
        return { rows: [{ schema_name: "public", shared_preload_libraries: "auto_explain, pg_stat_statements" }] };
      }
      return { rows: [{
        query_id: "7",
        calls: 2,
        rows: 2,
        stats_age_hours: 2,
        temp_blks_read: 0,
        temp_blks_written: 1,
        total_temp_written_bytes: 8192,
        total_stats_age_hours: 2,
        query: "update platform_events set payload = payload"
      }] };
    }
  };
  const result = await readPostgresTempIo(client, { limit: 1000 });
  assert.equal(result.status, "ok");
  assert.equal(result.statements[0].relation, "platform_events");
  assert.equal(sql.length, 3);
  assert.match(sql[2], /limit \$1/);

  const unavailable = await readPostgresTempIo({
    async query(statement) {
      if (statement.includes("from pg_stat_database")) return { rows: [{ temp_files: 2, temp_bytes: 4096 }] };
      return { rows: [] };
    }
  });
  assert.equal(unavailable.status, "unavailable");
  assert.equal(unavailable.effectiveStatus, "ok");
  assert.equal(unavailable.summary.databaseTempBytes, 4096);
});

test("readPostgresTempIo does not query an installed extension that was not preloaded", async () => {
  const statements = [];
  const result = await readPostgresTempIo({
    async query(statement) {
      statements.push(statement);
      if (statement.includes("from pg_stat_database")) {
        return { rows: [{ temp_files: 0, temp_bytes: 0 }] };
      }
      if (statement.includes("from pg_extension")) {
        return { rows: [{ schema_name: "public", shared_preload_libraries: "" }] };
      }
      throw new Error("pg_stat_statements view must not be queried without preload");
    }
  });
  assert.equal(result.status, "unavailable");
  assert.equal(result.effectiveStatus, "ok");
  assert.equal(statements.length, 2);
  assert.match(result.summary.error, /not preloaded/);
});

test("readPostgresTempIo rolls back an optional statement failure to its savepoint", async () => {
  const statements = [];
  let failedOptionalStatement = false;
  let recovered = false;
  const client = {
    async query(statement) {
      statements.push(statement);
      if (statement.includes("from pg_stat_database")) {
        return { rows: [{ temp_files: 0, temp_bytes: 0 }] };
      }
      if (statement.includes("from pg_extension")) {
        return { rows: [{ schema_name: "public", shared_preload_libraries: "pg_stat_statements" }] };
      }
      if (statement === "savepoint foundry_temp_io_optional_query") return { rows: [] };
      if (statement.includes("from \"public\".\"pg_stat_statements\"")) {
        failedOptionalStatement = true;
        throw new Error("synthetic optional view failure");
      }
      if (statement === "rollback to savepoint foundry_temp_io_optional_query") {
        assert.equal(failedOptionalStatement, true);
        recovered = true;
        return { rows: [] };
      }
      if (statement === "release savepoint foundry_temp_io_optional_query") return { rows: [] };
      if (statement === "select 1") {
        if (!recovered) throw new Error("current transaction is aborted");
        return { rows: [{ value: 1 }] };
      }
      throw new Error(`unexpected SQL: ${statement}`);
    }
  };

  const result = await readPostgresTempIo(client, { transactionSavepoint: true });
  assert.equal(result.status, "unavailable");
  assert.match(result.summary.error, /synthetic optional view failure/);
  assert.equal((await client.query("select 1")).rows[0].value, 1);
  assert.deepEqual(statements.slice(-3), [
    "rollback to savepoint foundry_temp_io_optional_query",
    "release savepoint foundry_temp_io_optional_query",
    "select 1"
  ]);
});
