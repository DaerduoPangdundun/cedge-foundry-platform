import assert from "node:assert/strict";
import test from "node:test";

import {
  defaultCapacityThresholds,
  normalizeCapacityIndexRow,
  normalizeCapacityTableRow,
  normalizeCapacityTables,
  normalizeSlowQueryRow,
  parseCapacityStatusArgs,
  readPostgresCapacityStatus,
  readPostgresCapacityReport,
  summarizeCapacityIndexes,
  summarizeCapacityStatus,
  summarizeCapacityTables,
  summarizeSlowQueryObservation,
  summarizeSlowQueries
} from "./check_foundry_platform_db_capacity.mjs";
import { storageWatchTables } from "./check_foundry_platform_db_storage.mjs";

test("parseCapacityStatusArgs defaults to optional slow-query diagnostics", () => {
  const options = parseCapacityStatusArgs([]);

  assert.equal(options.strict, false);
  assert.equal(options.includeSlowQueries, true);
  assert.equal(options.requirePgStatStatements, false);
  assert.equal(options.limit, 25);
  assert.equal(options.indexLimit, 50);
  assert.equal(options.slowQueryLimit, 20);
  assert.equal(options.slowQueryObservationSeconds, 0);
  assert.deepEqual(options.thresholds, defaultCapacityThresholds);
});

test("parseCapacityStatusArgs accepts strict limits and threshold overrides", () => {
  const options = parseCapacityStatusArgs([
    "--strict",
    "--skip-slow-queries",
    "--require-pg-stat-statements",
    "--limit",
    "10",
    "--index-limit",
    "25",
    "--slow-query-limit",
    "5",
    "--observe-slow-query-seconds",
    "90",
    "--warn-table-bytes",
    "1000",
    "--critical-table-bytes",
    "2000",
    "--warn-unused-index-bytes",
    "3000",
    "--critical-unused-index-bytes",
    "4000",
    "--warn-slow-mean-ms",
    "50",
    "--critical-slow-mean-ms",
    "100"
  ]);

  assert.equal(options.strict, true);
  assert.equal(options.includeSlowQueries, false);
  assert.equal(options.requirePgStatStatements, true);
  assert.equal(options.limit, 10);
  assert.equal(options.indexLimit, 25);
  assert.equal(options.slowQueryLimit, 5);
  assert.equal(options.slowQueryObservationSeconds, 60);
  assert.equal(options.thresholds.warnTableBytes, 1000);
  assert.equal(options.thresholds.criticalTableBytes, 2000);
  assert.equal(options.thresholds.warnUnusedIndexBytes, 3000);
  assert.equal(options.thresholds.criticalUnusedIndexBytes, 4000);
  assert.equal(options.thresholds.warnSlowMeanMs, 50);
  assert.equal(options.thresholds.criticalSlowMeanMs, 100);
  assert.equal(options.thresholds.warnSlowTotalMsPerHour, 60000);
  assert.equal(options.thresholds.criticalSlowTotalMsPerHour, 600000);
});

test("normalizeCapacityTableRow reports large, stale, dead, and sequential-scan pressure", () => {
  const table = normalizeCapacityTableRow({
    table_name: "platform_transactions",
    present: true,
    live_tuples: 1000000,
    dead_tuples: 600000,
    modified_rows_since_analyze: 2000000,
    sequential_scans: 1000,
    index_scans: 10,
    table_bytes: 1500,
    index_bytes: 4500,
    total_bytes: 6500,
    last_analyze: "2026-06-20T00:00:00.000Z"
  }, {
    table: "platform_transactions",
    area: "core",
    purpose: "transactions"
  }, {
    warnTableBytes: 1000,
    criticalTableBytes: 5000,
    warnTotalBytes: 5000,
    criticalTotalBytes: 10000,
    warnDeadTupleRatio: 0.2,
    criticalDeadTupleRatio: 0.5,
    minDeadTuplesForRatio: 1000,
    warnModifiedRowsSinceAnalyze: 100000,
    criticalModifiedRowsSinceAnalyze: 1000000,
    warnSequentialScans: 100,
    warnSeqScanRows: 100000,
    warnSeqScanToIndexScanRatio: 5,
    warnIndexToTableRatio: 3,
    minIndexBytesForRatio: 1000
  });

  assert.equal(table.status, "critical");
  assert.deepEqual(table.reasons, [
    "large_table_bytes",
    "large_total_bytes",
    "high_dead_tuple_ratio",
    "critical_stale_table_statistics",
    "sequential_scan_pressure",
    "high_index_to_table_ratio"
  ]);
  assert.equal(table.deadTupleRatio, 0.375);
  assert.equal(table.modifiedRowsSinceAnalyze, 2000000);
  assert.equal(table.sequentialScanRatio, 100);

  const [missing] = normalizeCapacityTables([], [{
    table: "platform_missing",
    area: "test",
    purpose: "missing"
  }]);
  assert.equal(missing.status, "critical");
  assert.deepEqual(missing.reasons, ["missing_table"]);
});

test("normalizeCapacityTableRow includes TOAST storage in the index-to-table ratio", () => {
  const table = normalizeCapacityTableRow({
    table_name: "platform_dataset_kernel_primitives",
    present: true,
    live_tuples: 500000,
    dead_tuples: 0,
    heap_bytes: 400,
    table_bytes: 2800,
    index_bytes: 1400,
    total_bytes: 4200
  }, {
    table: "platform_dataset_kernel_primitives",
    area: "dataset-kernel",
    purpose: "primitive store"
  }, {
    ...defaultCapacityThresholds,
    warnTableBytes: Number.MAX_SAFE_INTEGER,
    criticalTableBytes: Number.MAX_SAFE_INTEGER,
    warnTotalBytes: Number.MAX_SAFE_INTEGER,
    criticalTotalBytes: Number.MAX_SAFE_INTEGER,
    warnIndexToTableRatio: 3,
    minIndexBytesForRatio: 1000
  });

  assert.equal(table.status, "ok");
  assert.equal(table.heapBytes, 400);
  assert.equal(table.tableBytes, 2800);
  assert.equal(table.toastAndAuxiliaryBytes, 2400);
  assert.equal(table.indexToTableRatio, 0.5);
});

test("summarizeCapacityTables aggregates capacity pressure", () => {
  const summary = summarizeCapacityTables([
    { present: true, status: "ok", rowEstimate: 10, deadTuples: 0, modifiedRowsSinceAnalyze: 0, sequentialScans: 1, indexScans: 2, tableBytes: 100, indexBytes: 50, totalBytes: 150 },
    { present: true, status: "attention", rowEstimate: 20, deadTuples: 4, modifiedRowsSinceAnalyze: 10, sequentialScans: 3, indexScans: 4, tableBytes: 200, indexBytes: 80, totalBytes: 280 },
    { present: false, status: "critical", rowEstimate: 0, deadTuples: 0, modifiedRowsSinceAnalyze: 0, sequentialScans: 0, indexScans: 0, tableBytes: 0, indexBytes: 0, totalBytes: 0 }
  ]);

  assert.equal(summary.status, "critical");
  assert.equal(summary.watchedTables, 3);
  assert.equal(summary.presentTables, 2);
  assert.equal(summary.missingTables, 1);
  assert.equal(summary.attentionTables, 1);
  assert.equal(summary.criticalTables, 1);
  assert.equal(summary.totalBytes, 430);
});

test("capacity index diagnostics report large unused indexes without flagging primary keys", () => {
  const unused = normalizeCapacityIndexRow({
    table_name: "platform_indexed_objects",
    index_name: "platform_indexed_objects_search_scope_gin_idx",
    index_bytes: 5000,
    index_scans: 0,
    tuples_read: 0,
    tuples_fetched: 0,
    is_primary: false,
    is_unique: false,
    index_def: "create index ..."
  }, {
    warnIndexBytes: 10000,
    criticalIndexBytes: 20000,
    warnUnusedIndexBytes: 1000,
    criticalUnusedIndexBytes: 4000
  });
  const primary = normalizeCapacityIndexRow({
    table_name: "platform_transactions",
    index_name: "platform_transactions_pkey",
    index_bytes: 5000,
    index_scans: 0,
    is_primary: true,
    is_unique: true
  }, {
    warnIndexBytes: 10000,
    criticalIndexBytes: 20000,
    warnUnusedIndexBytes: 1000,
    criticalUnusedIndexBytes: 4000
  });
  const unique = normalizeCapacityIndexRow({
    table_name: "platform_transactions",
    index_name: "platform_transactions_idempotency_uidx",
    index_bytes: 5000,
    index_scans: 0,
    is_primary: false,
    is_unique: true
  }, {
    warnIndexBytes: 10000,
    criticalIndexBytes: 20000,
    warnUnusedIndexBytes: 1000,
    criticalUnusedIndexBytes: 4000
  });
  const onDemand = normalizeCapacityIndexRow({
    table_name: "platform_dataset_kernel_primitives",
    index_name: "platform_dataset_kernel_primitives_updated_idx",
    index_bytes: 5000,
    index_scans: 0,
    is_primary: false,
    is_unique: false
  }, {
    warnIndexBytes: 10000,
    criticalIndexBytes: 20000,
    warnUnusedIndexBytes: 1000,
    criticalUnusedIndexBytes: 4000
  }, {
    purpose: "Dataset Kernel keyset fallback",
    usageClass: "on_demand_query_plan"
  });
  const summary = summarizeCapacityIndexes([unused, primary, unique, onDemand]);

  assert.equal(unused.status, "critical");
  assert.deepEqual(unused.reasons, ["critical_unused_large_index"]);
  assert.equal(primary.status, "ok");
  assert.equal(primary.unusedAssessment, "constraint_enforced");
  assert.equal(unique.status, "ok");
  assert.equal(unique.unusedAssessment, "constraint_enforced");
  assert.equal(onDemand.status, "ok");
  assert.equal(onDemand.unusedAssessment, "on_demand_query_plan");
  assert.equal(summary.status, "critical");
  assert.equal(summary.unusedLargeIndexes, 1);
  assert.equal(summary.onDemandZeroScanIndexes, 1);
});

test("slow query diagnostics are optional unless required", () => {
  const slow = normalizeSlowQueryRow({
    query_id: "42",
    query_role: "foundry_platform_app",
    calls: 10,
    rows: 20,
    total_exec_ms: 2000,
    mean_exec_ms: 200,
    max_exec_ms: 1500,
    query: "select * from platform_transactions"
  }, {
    warnSlowMeanMs: 100,
    criticalSlowMeanMs: 1000,
    warnSlowMaxMs: 1000,
    criticalSlowMaxMs: 10000,
    warnSlowTotalMs: 1000,
    criticalSlowTotalMs: 10000
  });
  const unavailable = summarizeSlowQueries([], { available: false, required: false });
  const required = summarizeSlowQueries([], { available: false, required: true });
  const summary = summarizeSlowQueries([slow]);

  assert.equal(slow.status, "attention");
  assert.equal(slow.queryRole, "foundry_platform_app");
  assert.deepEqual(slow.reasons, ["slow_query_max_ms", "slow_query_mean_ms", "slow_query_total_ms"]);
  assert.equal(unavailable.status, "unavailable");
  assert.equal(unavailable.effectiveStatus, "ok");
  assert.deepEqual(unavailable.reasons, ["pg_stat_statements_unavailable"]);
  assert.equal(required.effectiveStatus, "attention");
  assert.equal(summary.status, "attention");
  assert.equal(summary.cumulativeStatus, "attention");
  assert.equal(summarizeCapacityStatus({ status: "ok" }, { status: "ok" }, required), "attention");
});

test("slow query diagnostics rate-normalize cumulative time and ignore one-call latency", () => {
  const historicalOneOff = normalizeSlowQueryRow({
    query_id: "one-off",
    calls: 1,
    rows: 1,
    total_exec_ms: 700000,
    mean_exec_ms: 700000,
    max_exec_ms: 700000,
    stats_since: "2026-08-01T00:00:00.000Z",
    stats_age_hours: 100,
    query: "select count(*) from platform_dataset_kernel_primitives"
  });
  const sustained = normalizeSlowQueryRow({
    query_id: "sustained",
    calls: 20,
    rows: 20,
    total_exec_ms: 700000,
    mean_exec_ms: 35000,
    max_exec_ms: 40000,
    stats_since: "2026-08-09T00:00:00.000Z",
    stats_age_hours: 0.5,
    query: "select * from platform_resources"
  });

  assert.equal(historicalOneOff.status, "ok");
  assert.equal(historicalOneOff.cumulativeStatus, "critical");
  assert.equal(historicalOneOff.totalExecMsPerHour, 7000);
  assert.equal(sustained.status, "critical");
  assert.ok(sustained.reasons.includes("critical_slow_query_total_ms_per_hour"));
});

test("slow query observation reports deltas without changing cumulative status", () => {
  const before = summarizeSlowQueries([normalizeSlowQueryRow({
    query_id: "query-one",
    calls: 10,
    rows: 100,
    total_exec_ms: 700000,
    mean_exec_ms: 70000,
    max_exec_ms: 70000,
    query: "select * from platform_records"
  })]);
  const after = summarizeSlowQueries([normalizeSlowQueryRow({
    query_id: "query-one",
    calls: 12,
    rows: 140,
    total_exec_ms: 700025,
    mean_exec_ms: 58000,
    max_exec_ms: 70000,
    query: "select * from platform_records"
  })]);

  const observation = summarizeSlowQueryObservation(before, after, 10);
  assert.equal(before.status, "critical");
  assert.equal(observation.status, "active");
  assert.equal(observation.activeQueries, 1);
  assert.equal(observation.deltaCalls, 2);
  assert.equal(observation.deltaRows, 40);
  assert.equal(observation.deltaExecMs, 25);
  assert.equal(observation.queries[0].deltaMeanMs, 12.5);
  assert.equal(observation.queries[0].observedMeanStatus, "ok");
  assert.equal(observation.queries[0].status, "critical");
});

test("observation separates roles and nested statements without treating rank changes as calls", () => {
  const row = (queryRole, topLevel, calls, totalExecMs) => ({
    queryId: "same", queryRole, topLevel, calls, totalExecMs, rows: calls, status: "ok"
  });
  const before = summarizeSlowQueries([
    row("a", true, 3, 9), row("a", false, 5, 15), row("b", true, 10, 25), row("departed", true, 60, 600)
  ]);
  const after = summarizeSlowQueries([
    row("entered", true, 7000, 500000), row("b", true, 11, 1525), row("a", false, 7, 21), row("a", true, 3, 9)
  ]);
  const result = summarizeSlowQueryObservation(before, after, 60);
  assert.equal(result.status, "partial");
  assert.equal(result.resetDetected, false);
  assert.equal(result.unpairedQueries, 2);
  assert.equal(result.activeQueries, 2);
  assert.equal(result.deltaCalls, 3);
  assert.equal(result.deltaExecMs, 1506);
  assert.equal(result.slowMeanQueries, 1);
  assert.equal(result.queries.find(q => q.queryRole === "b").observedMeanStatus, "attention");
  assert.equal(result.queries.find(q => q.topLevel === false).deltaMeanMs, 3);
  assert.equal(summarizeSlowQueryObservation(before, after, 60, {
    warnSlowMeanMs: 1600, criticalSlowMeanMs: 2000
  }).slowMeanQueries, 0);
});

test("observation drops incomparable deltas when a reset already passed the old count", () => {
  const sample = (statsSince, calls) => summarizeSlowQueries([{
    queryId: "one", calls, statsSince, rows: calls, totalExecMs: calls * 2, status: "ok"
  }]);
  const observation = summarizeSlowQueryObservation(sample("old", 2), sample("new", 20), 60);
  assert.equal(observation.status, "reset");
  assert.equal(observation.deltaCalls, 0);
  assert.equal(observation.deltaRows, 0);
  assert.equal(observation.deltaExecMs, 0);
  assert.equal(observation.queries[0].deltaMeanMs, null);
});

test("slow query observation distinguishes an idle window and counter reset", () => {
  const query = normalizeSlowQueryRow({
    query_id: "query-one",
    calls: 10,
    rows: 100,
    total_exec_ms: 700000,
    mean_exec_ms: 70000,
    max_exec_ms: 70000,
    query: "select * from platform_records"
  });
  const cumulative = summarizeSlowQueries([query]);
  assert.equal(summarizeSlowQueryObservation(cumulative, cumulative, 10).status, "idle");

  const reset = summarizeSlowQueries([{ ...query, calls: 1, rows: 2, totalExecMs: 3 }]);
  const observation = summarizeSlowQueryObservation(cumulative, reset, 10);
  assert.equal(observation.status, "reset");
  assert.equal(observation.resetDetected, true);
});

test("readPostgresCapacityStatus reads table, index, and optional slow-query stats", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("pg_stat_user_tables")) {
        return {
          rows: [{
            table_name: "platform_transactions",
            present: true,
            live_tuples: 10,
            dead_tuples: 0,
            modified_rows_since_analyze: 0,
            sequential_scans: 0,
            index_scans: 1,
            heap_bytes: 80,
            table_bytes: 100,
            index_bytes: 50,
            total_bytes: 150
          }]
        };
      }
      if (sql.includes("pg_stat_user_indexes")) {
        assert.equal(params[1], 3);
        return {
          rows: [{
            table_name: "platform_transactions",
            index_name: "platform_transactions_pkey",
            index_bytes: 50,
            index_scans: 1,
            tuples_read: 10,
            tuples_fetched: 10,
            is_primary: true,
            is_unique: true,
            index_def: "create unique index platform_transactions_pkey"
          }]
        };
      }
      if (sql.includes("from pg_extension")) {
        return { rows: [] };
      }
      throw new Error(`unexpected SQL: ${sql}`);
    }
  };

  const status = await readPostgresCapacityStatus(client, {
    indexLimit: 3,
    includeSlowQueries: true
  });

  assert.equal(status.status, "critical");
  assert.equal(status.summary.watchedTables, storageWatchTables.length);
  assert.equal(status.summary.presentTables, 1);
  assert.equal(status.summary.missingTables, storageWatchTables.length - 1);
  assert.equal(status.slowQueries.status, "unavailable");
  assert.equal(status.slowQueries.effectiveStatus, "ok");
  assert.ok(queries.some((query) => query.sql.includes("pg_relation_size")));
  assert.ok(queries.some((query) => query.sql.includes("pg_table_size")));
  assert.ok(queries.some((query) => query.sql.includes("pg_partitioned_table")));
  assert.ok(queries.some((query) => query.sql.includes("child_stats.n_live_tup")));
  assert.ok(queries.some((query) => query.sql.includes("child_stats.n_mod_since_analyze")));
  assert.ok(queries.some((query) => query.sql.includes("child_stats.seq_scan")));
  assert.ok(queries.some((query) => query.sql.includes("pg_stat_user_indexes")));
  assert.ok(queries.some((query) => query.sql.includes("pg_stat_statements")));
});

test("slow-query SLOs exclude privileged maintenance roles", async () => {
  const queries = [];
  const client = {
    async query(sql) {
      queries.push(sql);
      if (sql.includes("pg_stat_user_tables")) return { rows: [] };
      if (sql.includes("pg_stat_user_indexes")) return { rows: [] };
      if (sql.includes("from pg_extension")) return { rows: [{ schema_name: "public" }] };
      if (sql.includes("pg_stat_statements") && sql.includes("pg_roles")) {
        return {
          rows: [{
            query_id: "runtime-query",
            query_role: "foundry_platform_app",
            calls: 61,
            rows: 2,
            total_exec_ms: 61000,
            mean_exec_ms: 1000,
            max_exec_ms: 1000,
            query: "select * from platform_resources"
          }]
        };
      }
      throw new Error(`unexpected SQL: ${sql}`);
    }
  };

  const status = await readPostgresCapacityStatus(client, {
    indexLimit: 3,
    slowQueryLimit: 3,
    includeSlowQueries: true
  });

  const slowQuerySql = queries.find((sql) => sql.includes("pg_stat_statements") && sql.includes("pg_roles"));
  assert.ok(slowQuerySql);
  assert.match(slowQuerySql, /not query_role\.rolsuper/);
  assert.match(slowQuerySql, /lower\(ltrim\(statements\.query\)\) not like 'explain %'/);
  assert.match(slowQuerySql, /lower\(ltrim\(statements\.query\)\) not like '\/\* foundry-db-diagnostic:%'/);
  assert.match(slowQuerySql, /statements\.query ilike '%generate_series%'/);
  assert.match(slowQuerySql, /statements\.query ~\* '\\m\(insert\|update\|delete\)\\M'/);
  assert.equal(status.slowQueries.slowQueries[0]?.queryRole, "foundry_platform_app");
});

function capacitySamplingPool(events, failAt = 0, sampleRows) {
  let sample = 0;
  return {
    async connect() {
      const id = ++sample;
      events.push("connect" + id);
      return {
        async query(sql) {
          if (["begin transaction read only", "commit", "rollback"].includes(sql)) {
            events.push(sql + id);
            return;
          }
          if (id === failAt) throw new Error("sample failed");
          if (sql.includes("from pg_extension")) return { rows: [{ schema_name: "public" }] };
          if (sql.includes("statements.queryid")) {
            if (sampleRows) return { rows: sampleRows(id) };
            return { rows: [{ query_id: "11", calls: id * 2, rows: id * 4, total_exec_ms: id * 120000, mean_exec_ms: 60000, max_exec_ms: 60000 }] };
          }
          return { rows: [] };
        },
        release() { events.push("release" + id); }
      };
    }
  };
}

test("capacity observation releases the first client before the full 60 second interval", async () => {
  const events = [];
  const report = await readPostgresCapacityReport(capacitySamplingPool(events),
    parseCapacityStatusArgs(["--observe-slow-query-seconds", "60"]), async ms => events.push("wait" + ms));
  assert.deepEqual(events, [
    "connect1", "begin transaction read only1", "commit1", "release1", "wait60000",
    "connect2", "begin transaction read only2", "commit2", "release2"
  ]);
  assert.equal(report.slowQueryObservation.deltaCalls, 2);
  assert.equal(report.slowQueryObservation.deltaExecMs, 120000);
});

test("observation catches recent slowness outside the historical alert list", async () => {
  const pool = capacitySamplingPool([], 0, id => [
    { query_id: "a", query_role: "app", top_level: true, calls: 100 + id, rows: id,
      total_exec_ms: 1500 * id, mean_exec_ms: 30, max_exec_ms: 1500, query: "select slow" },
    { query_id: "b", query_role: "app", top_level: true, calls: 50 + id, rows: id,
      total_exec_ms: 2 * id, mean_exec_ms: 2, max_exec_ms: 2, query: "select fast" }
  ]);
  const options = parseCapacityStatusArgs(["--observe-slow-query-seconds", "60"]);
  const report = await readPostgresCapacityReport(pool, options, async () => {});
  assert.deepEqual(report.slowQueries.slowQueries, []);
  assert.equal(report.slowQueries.status, "ok");
  assert.equal(report.slowQueries.sample, undefined);
  assert.equal(report.slowQueryObservation.activeQueries, 2);
  assert.equal(report.slowQueryObservation.deltaCalls, 2);
  assert.equal(report.slowQueryObservation.slowMeanQueries, 1);
  assert.equal(report.slowQueryObservation.queries[0].observedMeanStatus, "attention");
  assert.equal(report.slowQueryObservation.queries[0].query, "select slow");
  assert.ok(!JSON.stringify(report).includes("select fast"));
});

test("capacity observations roll back and release only the failed sample", async () => {
  for (const index of [1, 2]) {
    const events = [];
    await assert.rejects(readPostgresCapacityReport(capacitySamplingPool(events, index),
      parseCapacityStatusArgs(["--observe-slow-query-seconds", "60"]), async () => {}), /sample failed/);
    assert.deepEqual(events.slice(-2), ["rollback" + index, "release" + index]);
    assert.equal(events.filter(event => event.startsWith("commit")).length, index - 1);
  }
});

test("single capacity checks skip the observation wait and never reconnect", async () => {
  const events = [];
  const report = await readPostgresCapacityReport(capacitySamplingPool(events),
    parseCapacityStatusArgs([]), () => assert.fail("unexpected wait"));
  assert.equal(report.slowQueryObservation, undefined);
  assert.deepEqual(events, ["connect1", "begin transaction read only1", "commit1", "release1"]);
});
