import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { criticalPostgresIndexes } from "./check_foundry_platform_db_indexes.mjs";
import { storageWatchTables } from "./check_foundry_platform_db_storage.mjs";

const { Pool } = pg;

export const defaultCapacityThresholds = {
  warnTableBytes: 5 * 1024 * 1024 * 1024,
  criticalTableBytes: 50 * 1024 * 1024 * 1024,
  warnTotalBytes: 10 * 1024 * 1024 * 1024,
  criticalTotalBytes: 100 * 1024 * 1024 * 1024,
  warnDeadTupleRatio: 0.2,
  criticalDeadTupleRatio: 0.5,
  minDeadTuplesForRatio: 10000,
  warnModifiedRowsSinceAnalyze: 100000,
  criticalModifiedRowsSinceAnalyze: 1000000,
  warnSequentialScans: 100,
  warnSeqScanRows: 100000,
  warnSeqScanToIndexScanRatio: 5,
  warnIndexBytes: 5 * 1024 * 1024 * 1024,
  criticalIndexBytes: 50 * 1024 * 1024 * 1024,
  warnIndexToTableRatio: 3,
  minIndexBytesForRatio: 1024 * 1024 * 1024,
  warnUnusedIndexBytes: 256 * 1024 * 1024,
  criticalUnusedIndexBytes: 4 * 1024 * 1024 * 1024,
  warnSlowMeanMs: 1000,
  criticalSlowMeanMs: 5000,
  warnSlowMaxMs: 10000,
  criticalSlowMaxMs: 60000,
  warnSlowTotalMs: 60000,
  criticalSlowTotalMs: 600000,
  warnSlowTotalMsPerHour: 60000,
  criticalSlowTotalMsPerHour: 600000,
  minSlowCallsForLatency: 5
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL capacity status check",
    "",
    "Usage:",
    "  npm run db:capacity:status",
    "  npm run db:capacity:status -- --strict",
    "  npm run db:capacity:status -- --limit 50 --slow-query-limit 20",
    "  npm run db:capacity:status -- --observe-slow-query-seconds 10",
    "  npm run db:capacity:status -- --require-pg-stat-statements",
    "  npm run db:capacity:status:help",
    "  npm run db:capacity:status:test",
    "",
    "Behavior:",
    "  Runs read-only capacity, bloat-pressure, stale-statistics, index-usage, and slow-query diagnostics.",
    "  Reads pg_stat_user_tables, pg_stat_user_indexes, relation sizes, and optional pg_stat_statements.",
    "  Slow-query SLOs cover non-superuser runtime roles; privileged migration, maintenance, and forensic SQL is excluded.",
    "  Cumulative execution time is normalized by each statement's stats_since age; raw cumulative findings remain historical evidence.",
    "  Mean and max latency require at least five calls so one-time diagnostics do not permanently poison the live capacity status.",
    "  Reports large tables, dead tuple pressure, stale analyze statistics, sequential-scan pressure, and large unused indexes.",
    "  Does not modify schema, reset statistics, vacuum tables, analyze tables, drop indexes, or kill sessions.",
    "  pg_stat_statements is optional unless --require-pg-stat-statements is supplied.",
    "  --observe-slow-query-seconds samples cumulative counters twice (1-60 seconds) without resetting statistics.",
    "  Observation evidence never downgrades the cumulative strict status.",
    "  Without --strict, attention findings are reported as JSON but do not fail the command.",
    "",
    "Exit codes:",
    "  0  Diagnostics completed. With --strict, capacity status is ok.",
    "  1  With --strict, one or more capacity diagnostics need attention.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL."
  ].join("\n"));
}

async function loadDotEnv(path) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  } catch {
    return;
  }
}

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function nullableIso(value) {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function positiveIntegerArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function positiveNumberArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function boundedPositiveIntegerArg(args, name, fallback, maximum) {
  const value = positiveIntegerArg(args, name, fallback);
  return Math.min(value, maximum);
}

function ratio(numerator, denominator) {
  return denominator > 0 ? numerator / denominator : null;
}

function statusFromReasons(reasons) {
  if (reasons.some((reason) => reason.startsWith("critical_"))) return "critical";
  return reasons.length ? "attention" : "ok";
}

export function parseCapacityStatusArgs(args) {
  return {
    strict: args.includes("--strict"),
    includeSlowQueries: !args.includes("--skip-slow-queries"),
    requirePgStatStatements: args.includes("--require-pg-stat-statements"),
    limit: positiveIntegerArg(args, "--limit", 25),
    indexLimit: positiveIntegerArg(args, "--index-limit", 50),
    slowQueryLimit: positiveIntegerArg(args, "--slow-query-limit", 20),
    slowQueryObservationSeconds: args.includes("--observe-slow-query-seconds")
      ? boundedPositiveIntegerArg(args, "--observe-slow-query-seconds", 10, 60)
      : 0,
    thresholds: {
      ...defaultCapacityThresholds,
      warnTableBytes: positiveNumberArg(args, "--warn-table-bytes", defaultCapacityThresholds.warnTableBytes),
      criticalTableBytes: positiveNumberArg(args, "--critical-table-bytes", defaultCapacityThresholds.criticalTableBytes),
      warnTotalBytes: positiveNumberArg(args, "--warn-total-bytes", defaultCapacityThresholds.warnTotalBytes),
      criticalTotalBytes: positiveNumberArg(args, "--critical-total-bytes", defaultCapacityThresholds.criticalTotalBytes),
      warnModifiedRowsSinceAnalyze: positiveNumberArg(args, "--warn-modified-rows-since-analyze", defaultCapacityThresholds.warnModifiedRowsSinceAnalyze),
      criticalModifiedRowsSinceAnalyze: positiveNumberArg(args, "--critical-modified-rows-since-analyze", defaultCapacityThresholds.criticalModifiedRowsSinceAnalyze),
      warnUnusedIndexBytes: positiveNumberArg(args, "--warn-unused-index-bytes", defaultCapacityThresholds.warnUnusedIndexBytes),
      criticalUnusedIndexBytes: positiveNumberArg(args, "--critical-unused-index-bytes", defaultCapacityThresholds.criticalUnusedIndexBytes),
      warnSlowMeanMs: positiveNumberArg(args, "--warn-slow-mean-ms", defaultCapacityThresholds.warnSlowMeanMs),
      criticalSlowMeanMs: positiveNumberArg(args, "--critical-slow-mean-ms", defaultCapacityThresholds.criticalSlowMeanMs),
      warnSlowTotalMsPerHour: positiveNumberArg(args, "--warn-slow-total-ms-per-hour", defaultCapacityThresholds.warnSlowTotalMsPerHour),
      criticalSlowTotalMsPerHour: positiveNumberArg(args, "--critical-slow-total-ms-per-hour", defaultCapacityThresholds.criticalSlowTotalMsPerHour)
    }
  };
}

export function normalizeCapacityTableRow(row, definition, thresholds = defaultCapacityThresholds) {
  const present = row.present !== false && Boolean(row.table_name);
  const tableBytes = numberValue(row.table_bytes);
  const heapBytes = numberValue(row.heap_bytes, tableBytes);
  const indexBytes = numberValue(row.index_bytes);
  const totalBytes = numberValue(row.total_bytes);
  const rowEstimate = numberValue(row.live_tuples);
  const deadTuples = numberValue(row.dead_tuples);
  const modifiedRowsSinceAnalyze = numberValue(row.modified_rows_since_analyze);
  const sequentialScans = numberValue(row.sequential_scans);
  const indexScans = numberValue(row.index_scans);
  const deadTupleRatio = rowEstimate + deadTuples > 0 ? deadTuples / (rowEstimate + deadTuples) : 0;
  const indexToTableRatio = ratio(indexBytes, tableBytes);
  const sequentialScanRatio = ratio(sequentialScans, indexScans);
  const reasons = [];

  if (!present) {
    return {
      table: definition.table,
      area: definition.area,
      purpose: definition.purpose,
      present: false,
      status: "critical",
      reasons: ["missing_table"],
      rowEstimate: 0,
      deadTuples: 0,
      deadTupleRatio: 0,
      modifiedRowsSinceAnalyze: 0,
      sequentialScans: 0,
      indexScans: 0,
      sequentialScanRatio: null,
      heapBytes: 0,
      tableBytes: 0,
      indexBytes: 0,
      totalBytes: 0,
      indexToTableRatio: null
    };
  }

  if (tableBytes >= thresholds.criticalTableBytes) reasons.push("critical_table_bytes");
  else if (tableBytes >= thresholds.warnTableBytes) reasons.push("large_table_bytes");

  if (totalBytes >= thresholds.criticalTotalBytes) reasons.push("critical_total_bytes");
  else if (totalBytes >= thresholds.warnTotalBytes) reasons.push("large_total_bytes");

  if (deadTuples >= thresholds.minDeadTuplesForRatio && deadTupleRatio >= thresholds.criticalDeadTupleRatio) {
    reasons.push("critical_dead_tuple_ratio");
  } else if (deadTuples >= thresholds.minDeadTuplesForRatio && deadTupleRatio >= thresholds.warnDeadTupleRatio) {
    reasons.push("high_dead_tuple_ratio");
  }

  if (modifiedRowsSinceAnalyze >= thresholds.criticalModifiedRowsSinceAnalyze) {
    reasons.push("critical_stale_table_statistics");
  } else if (modifiedRowsSinceAnalyze >= thresholds.warnModifiedRowsSinceAnalyze) {
    reasons.push("stale_table_statistics");
  }

  if (
    rowEstimate >= thresholds.warnSeqScanRows &&
    sequentialScans >= thresholds.warnSequentialScans &&
    sequentialScans >= Math.max(1, indexScans) * thresholds.warnSeqScanToIndexScanRatio
  ) {
    reasons.push("sequential_scan_pressure");
  }

  if (
    indexToTableRatio !== null &&
    indexBytes >= thresholds.minIndexBytesForRatio &&
    indexToTableRatio >= thresholds.warnIndexToTableRatio
  ) {
    reasons.push("high_index_to_table_ratio");
  }

  return {
    table: definition.table,
    area: definition.area,
    purpose: definition.purpose,
    present,
    status: statusFromReasons(reasons),
    reasons,
    rowEstimate,
    deadTuples,
    deadTupleRatio,
    modifiedRowsSinceAnalyze,
    sequentialScans,
    indexScans,
    sequentialScanRatio,
    heapBytes,
    tableBytes,
    indexBytes,
    totalBytes,
    toastAndAuxiliaryBytes: Math.max(0, tableBytes - heapBytes),
    indexToTableRatio,
    lastVacuum: nullableIso(row.last_vacuum),
    lastAutovacuum: nullableIso(row.last_autovacuum),
    lastAnalyze: nullableIso(row.last_analyze),
    lastAutoanalyze: nullableIso(row.last_autoanalyze)
  };
}

export function normalizeCapacityTables(rows, definitions = storageWatchTables, thresholds = defaultCapacityThresholds) {
  const rowsByTable = new Map(rows.map((row) => [row.table_name, row]));
  return definitions.map((definition) => normalizeCapacityTableRow(
    rowsByTable.get(definition.table) ?? { table_name: definition.table, present: false },
    definition,
    thresholds
  ));
}

export function summarizeCapacityTables(tables) {
  const presentTables = tables.filter((table) => table.present);
  const attentionTables = tables.filter((table) => table.status === "attention");
  const criticalTables = tables.filter((table) => table.status === "critical");
  return {
    status: criticalTables.length ? "critical" : attentionTables.length ? "attention" : "ok",
    watchedTables: tables.length,
    presentTables: presentTables.length,
    missingTables: tables.filter((table) => !table.present).length,
    attentionTables: attentionTables.length,
    criticalTables: criticalTables.length,
    rowEstimate: tables.reduce((total, table) => total + table.rowEstimate, 0),
    deadTuples: tables.reduce((total, table) => total + table.deadTuples, 0),
    modifiedRowsSinceAnalyze: tables.reduce((total, table) => total + table.modifiedRowsSinceAnalyze, 0),
    sequentialScans: tables.reduce((total, table) => total + table.sequentialScans, 0),
    indexScans: tables.reduce((total, table) => total + table.indexScans, 0),
    tableBytes: tables.reduce((total, table) => total + table.tableBytes, 0),
    indexBytes: tables.reduce((total, table) => total + table.indexBytes, 0),
    totalBytes: tables.reduce((total, table) => total + table.totalBytes, 0)
  };
}

export function normalizeCapacityIndexRow(row, thresholds = defaultCapacityThresholds, contract = undefined) {
  const indexBytes = numberValue(row.index_bytes);
  const indexScans = numberValue(row.index_scans);
  const reasons = [];
  const primary = Boolean(row.is_primary);
  const unique = Boolean(row.is_unique);
  const usageClass = contract?.usageClass ?? "routine";
  const onDemand = usageClass === "on_demand_query_plan";

  if (indexBytes >= thresholds.criticalIndexBytes) reasons.push("critical_index_bytes");
  else if (indexBytes >= thresholds.warnIndexBytes) reasons.push("large_index_bytes");

  if (!primary && !unique && !onDemand && indexScans === 0 && indexBytes >= thresholds.criticalUnusedIndexBytes) {
    reasons.push("critical_unused_large_index");
  } else if (!primary && !unique && !onDemand && indexScans === 0 && indexBytes >= thresholds.warnUnusedIndexBytes) {
    reasons.push("unused_large_index");
  }

  return {
    table: row.table_name,
    index: row.index_name,
    ...(contract?.purpose ? { purpose: contract.purpose } : {}),
    usageClass,
    unusedAssessment: indexScans > 0
      ? "observed"
      : primary || unique
        ? "constraint_enforced"
        : onDemand
          ? "on_demand_query_plan"
          : "unobserved",
    status: statusFromReasons(reasons),
    reasons,
    indexBytes,
    indexScans,
    tuplesRead: numberValue(row.tuples_read),
    tuplesFetched: numberValue(row.tuples_fetched),
    primary,
    unique,
    definition: row.index_def
  };
}

export function summarizeCapacityIndexes(indexes) {
  const attentionIndexes = indexes.filter((index) => index.status === "attention");
  const criticalIndexes = indexes.filter((index) => index.status === "critical");
  return {
    status: criticalIndexes.length ? "critical" : attentionIndexes.length ? "attention" : "ok",
    watchedIndexes: indexes.length,
    attentionIndexes: attentionIndexes.length,
    criticalIndexes: criticalIndexes.length,
    totalIndexBytes: indexes.reduce((total, index) => total + index.indexBytes, 0),
    unusedLargeIndexes: indexes.filter((index) => index.reasons.includes("unused_large_index") || index.reasons.includes("critical_unused_large_index")).length,
    onDemandZeroScanIndexes: indexes.filter((index) => index.indexScans === 0 && index.unusedAssessment === "on_demand_query_plan").length,
    largestIndexes: indexes.slice(0, 10)
  };
}

export function normalizeSlowQueryRow(row, thresholds = defaultCapacityThresholds) {
  const totalExecMs = numberValue(row.total_exec_ms);
  const meanExecMs = numberValue(row.mean_exec_ms);
  const maxExecMs = numberValue(row.max_exec_ms);
  const calls = numberValue(row.calls);
  const statsAgeHours = numberValue(row.stats_age_hours, -1);
  const rateAvailable = statsAgeHours > 0;
  const totalExecMsPerHour = rateAvailable ? totalExecMs / statsAgeHours : undefined;
  const minCalls = numberValue(thresholds.minSlowCallsForLatency, 5);
  const reasons = [];
  const cumulativeReasons = [];

  if (maxExecMs >= thresholds.criticalSlowMaxMs) cumulativeReasons.push("critical_slow_query_max_ms");
  else if (maxExecMs >= thresholds.warnSlowMaxMs) cumulativeReasons.push("slow_query_max_ms");

  if (meanExecMs >= thresholds.criticalSlowMeanMs) cumulativeReasons.push("critical_slow_query_mean_ms");
  else if (meanExecMs >= thresholds.warnSlowMeanMs) cumulativeReasons.push("slow_query_mean_ms");

  if (totalExecMs >= thresholds.criticalSlowTotalMs) cumulativeReasons.push("critical_slow_query_total_ms");
  else if (totalExecMs >= thresholds.warnSlowTotalMs) cumulativeReasons.push("slow_query_total_ms");

  if (!rateAvailable || calls >= minCalls) {
    if (maxExecMs >= thresholds.criticalSlowMaxMs) reasons.push("critical_slow_query_max_ms");
    else if (maxExecMs >= thresholds.warnSlowMaxMs) reasons.push("slow_query_max_ms");

    if (meanExecMs >= thresholds.criticalSlowMeanMs) reasons.push("critical_slow_query_mean_ms");
    else if (meanExecMs >= thresholds.warnSlowMeanMs) reasons.push("slow_query_mean_ms");
  }

  if (rateAvailable) {
    if (totalExecMsPerHour >= thresholds.criticalSlowTotalMsPerHour) {
      reasons.push("critical_slow_query_total_ms_per_hour");
    } else if (totalExecMsPerHour >= thresholds.warnSlowTotalMsPerHour) {
      reasons.push("slow_query_total_ms_per_hour");
    }
  } else if (totalExecMs >= thresholds.criticalSlowTotalMs) {
    reasons.push("critical_slow_query_total_ms");
  } else if (totalExecMs >= thresholds.warnSlowTotalMs) {
    reasons.push("slow_query_total_ms");
  }

  return {
    queryId: row.query_id === null || row.query_id === undefined ? undefined : String(row.query_id),
    queryRole: row.query_role === null || row.query_role === undefined ? undefined : String(row.query_role),
    topLevel: row.top_level ?? undefined,
    status: statusFromReasons(reasons),
    reasons,
    calls,
    rows: numberValue(row.rows),
    totalExecMs,
    meanExecMs,
    maxExecMs,
    ...(rateAvailable ? {
      statsSince: nullableIso(row.stats_since),
      statsAgeHours,
      totalExecMsPerHour
    } : {}),
    cumulativeStatus: statusFromReasons(cumulativeReasons),
    cumulativeReasons,
    query: row.query
  };
}

export function summarizeSlowQueries(queries, options = {}) {
  if (options.available === false) {
    const required = Boolean(options.required);
    return {
      status: "unavailable",
      effectiveStatus: required ? "attention" : "ok",
      reasons: required ? ["pg_stat_statements_required"] : ["pg_stat_statements_unavailable"],
      available: false,
      queryCount: 0,
      attentionQueries: 0,
      criticalQueries: 0,
      cumulativeStatus: "unavailable",
      cumulativeAttentionQueries: 0,
      cumulativeCriticalQueries: 0,
      slowQueries: []
    };
  }
  const attentionQueries = queries.filter((query) => query.status === "attention");
  const criticalQueries = queries.filter((query) => query.status === "critical");
  const cumulativeAttentionQueries = queries.filter((query) => query.cumulativeStatus === "attention");
  const cumulativeCriticalQueries = queries.filter((query) => query.cumulativeStatus === "critical");
  const status = criticalQueries.length ? "critical" : attentionQueries.length ? "attention" : "ok";
  return {
    status,
    effectiveStatus: status,
    reasons: [],
    available: true,
    queryCount: queries.length,
    attentionQueries: attentionQueries.length,
    criticalQueries: criticalQueries.length,
    cumulativeStatus: cumulativeCriticalQueries.length
      ? "critical"
      : cumulativeAttentionQueries.length
        ? "attention"
        : "ok",
    cumulativeAttentionQueries: cumulativeAttentionQueries.length,
    cumulativeCriticalQueries: cumulativeCriticalQueries.length,
    ...(options.captureSample ? { sample: queries } : {}),
    slowQueries: queries.filter((query) => query.status !== "ok" || query.cumulativeStatus !== "ok")
  };
}

export function summarizeSlowQueryObservation(before, after, durationSeconds, thresholds = defaultCapacityThresholds) {
  if (!before?.available || !after?.available) {
    return {
      status: "unavailable",
      durationSeconds,
      resetDetected: false,
      trackedQueries: 0,
      unpairedQueries: 0,
      slowMeanQueries: 0,
      activeQueries: 0,
      deltaCalls: 0,
      deltaRows: 0,
      deltaExecMs: 0,
      queries: []
    };
  }
  // pg_stat_statements tracks top-level and nested entries separately per role.
  // The database is fixed by the sample SQL. The top-N ranking can change.
  const byKey = (sample) => new Map((sample.sample ?? sample.slowQueries ?? []).filter(q => q.queryId)
    .map(q => [JSON.stringify([q.queryId, q.queryRole, q.topLevel]), q]));
  const beforeById = byKey(before);
  const afterById = byKey(after);
  const keys = [...new Set([...beforeById.keys(), ...afterById.keys()])].sort();
  let resetDetected = false;
  const queries = keys.map(key => {
    const previous = beforeById.get(key);
    const current = afterById.get(key);
    const source = current ?? previous;
    const paired = Boolean(previous && current);
    const calls = paired ? numberValue(current.calls) - numberValue(previous.calls) : 0;
    const rows = paired ? numberValue(current.rows) - numberValue(previous.rows) : 0;
    const ms = paired ? numberValue(current.totalExecMs) - numberValue(previous.totalExecMs) : 0;
    const reset = paired && (previous.statsSince !== current.statsSince || calls < 0 || rows < 0 || ms < -0.001);
    if (reset) resetDetected = true;
    const mean = !reset && calls > 0 ? Math.max(ms, 0) / calls : null;
    return {
      queryId: source.queryId,
      queryRole: source.queryRole,
      topLevel: source.topLevel,
      status: source.status,
      comparison: !paired ? "unpaired" : reset ? "reset" : "matched",
      deltaCalls: reset ? 0 : calls,
      deltaRows: reset ? 0 : rows,
      deltaExecMs: reset ? 0 : Math.max(0, ms),
      deltaMeanMs: mean,
      observedMeanStatus: mean === null ? undefined
        : mean >= thresholds.criticalSlowMeanMs ? "critical" : mean >= thresholds.warnSlowMeanMs ? "attention" : "ok",
      query: source.status !== "ok" || source.cumulativeStatus !== "ok" ||
        (mean !== null && mean >= thresholds.warnSlowMeanMs) ? source.query : undefined
    };
  });
  const active = queries.filter((query) => query.deltaCalls > 0 || query.deltaRows > 0 || query.deltaExecMs > 0.001);
  const unpairedQueries = queries.filter(q => q.comparison === "unpaired").length;
  return {
    status: resetDetected ? "reset" : unpairedQueries ? "partial" : active.length ? "active" : "idle",
    durationSeconds,
    resetDetected,
    trackedQueries: queries.length,
    unpairedQueries,
    slowMeanQueries: active.filter(q => ["attention", "critical"].includes(q.observedMeanStatus)).length,
    activeQueries: active.length,
    deltaCalls: queries.reduce((total, query) => total + query.deltaCalls, 0),
    deltaRows: queries.reduce((total, query) => total + query.deltaRows, 0),
    deltaExecMs: queries.reduce((total, query) => total + query.deltaExecMs, 0),
    queries
  };
}

export function summarizeCapacityStatus(tableSummary, indexSummary, slowQuerySummary) {
  const statuses = [tableSummary.status, indexSummary.status, slowQuerySummary.effectiveStatus ?? slowQuerySummary.status];
  if (statuses.includes("critical")) return "critical";
  if (statuses.includes("attention")) return "attention";
  return "ok";
}

async function loadCapacityTableRows(client) {
  const result = await client.query(
    `with watched(table_name) as (
       select unnest($1::text[])
     )
     select watched.table_name,
            cls.oid is not null as present,
            case when partitioned.partrelid is not null
              then coalesce(children.child_live_tuples, 0)::bigint
              else greatest(coalesce(stats.n_live_tup, 0)::numeric, greatest(coalesce(cls.reltuples, 0), 0))::bigint
            end as live_tuples,
            case when partitioned.partrelid is not null
              then coalesce(children.child_dead_tuples, 0)::bigint
              else coalesce(stats.n_dead_tup, 0)::bigint
            end as dead_tuples,
            case when partitioned.partrelid is not null
              then coalesce(children.child_modified_rows_since_analyze, 0)::bigint
              else coalesce(stats.n_mod_since_analyze, 0)::bigint
            end as modified_rows_since_analyze,
            case when partitioned.partrelid is not null
              then coalesce(children.child_sequential_scans, 0)::bigint
              else coalesce(stats.seq_scan, 0)::bigint
            end as sequential_scans,
            case when partitioned.partrelid is not null
              then coalesce(children.child_index_scans, 0)::bigint
              else coalesce(stats.idx_scan, 0)::bigint
            end as index_scans,
            case when partitioned.partrelid is not null then children.last_vacuum else stats.last_vacuum end as last_vacuum,
            case when partitioned.partrelid is not null then children.last_autovacuum else stats.last_autovacuum end as last_autovacuum,
            case when partitioned.partrelid is not null then children.last_analyze else stats.last_analyze end as last_analyze,
            case when partitioned.partrelid is not null then children.last_autoanalyze else stats.last_autoanalyze end as last_autoanalyze,
            case when partitioned.partrelid is null
              then case when cls.oid is null then 0 else pg_relation_size(cls.oid) end
              else coalesce(children.heap_bytes, 0)
            end::bigint as heap_bytes,
            case when partitioned.partrelid is null
              then case when cls.oid is null then 0 else pg_table_size(cls.oid) end
              else coalesce(children.table_bytes, 0)
            end::bigint as table_bytes,
            case when partitioned.partrelid is null
              then case when cls.oid is null then 0 else pg_indexes_size(cls.oid) end
              else coalesce(children.index_bytes, 0)
            end::bigint as index_bytes,
            case when partitioned.partrelid is null
              then case when cls.oid is null then 0 else pg_total_relation_size(cls.oid) end
              else coalesce(children.total_bytes, 0)
            end::bigint as total_bytes
     from watched
     left join pg_namespace namespace
       on namespace.nspname = current_schema()
     left join pg_class cls
       on cls.relname = watched.table_name
      and cls.relnamespace = namespace.oid
      and cls.relkind in ('r', 'p')
     left join pg_partitioned_table partitioned
       on partitioned.partrelid = cls.oid
     left join pg_stat_user_tables stats
       on stats.relid = cls.oid
     left join lateral (
       select coalesce(sum(
                greatest(coalesce(child_stats.n_live_tup, 0)::numeric, greatest(coalesce(child.reltuples, 0), 0))
              ), 0)::bigint as child_live_tuples,
              coalesce(sum(coalesce(child_stats.n_dead_tup, 0)), 0)::bigint as child_dead_tuples,
              coalesce(sum(coalesce(child_stats.n_mod_since_analyze, 0)), 0)::bigint as child_modified_rows_since_analyze,
              coalesce(sum(coalesce(child_stats.seq_scan, 0)), 0)::bigint as child_sequential_scans,
              coalesce(sum(coalesce(child_stats.idx_scan, 0)), 0)::bigint as child_index_scans,
              max(child_stats.last_vacuum) as last_vacuum,
              max(child_stats.last_autovacuum) as last_autovacuum,
              max(child_stats.last_analyze) as last_analyze,
              max(child_stats.last_autoanalyze) as last_autoanalyze,
              coalesce(sum(pg_relation_size(child.oid)), 0)::bigint as heap_bytes,
              coalesce(sum(pg_table_size(child.oid)), 0)::bigint as table_bytes,
              coalesce(sum(pg_indexes_size(child.oid)), 0)::bigint as index_bytes,
              coalesce(sum(pg_total_relation_size(child.oid)), 0)::bigint as total_bytes
       from pg_inherits
       join pg_class child
         on child.oid = pg_inherits.inhrelid
       left join pg_stat_user_tables child_stats
         on child_stats.relid = child.oid
       where pg_inherits.inhparent = cls.oid
     ) children on true
     order by total_bytes desc, watched.table_name asc`,
    [storageWatchTables.map((table) => table.table)]
  );
  return result.rows;
}

async function loadCapacityIndexRows(client, limit) {
  const result = await client.query(
    `select table_cls.relname as table_name,
            index_cls.relname as index_name,
            pg_relation_size(index_cls.oid)::bigint as index_bytes,
            coalesce(stats.idx_scan, 0)::bigint as index_scans,
            coalesce(stats.idx_tup_read, 0)::bigint as tuples_read,
            coalesce(stats.idx_tup_fetch, 0)::bigint as tuples_fetched,
            idx.indisprimary as is_primary,
            idx.indisunique as is_unique,
            pg_get_indexdef(index_cls.oid) as index_def
     from pg_index idx
     join pg_class table_cls
       on table_cls.oid = idx.indrelid
     join pg_namespace namespace
       on namespace.oid = table_cls.relnamespace
      and namespace.nspname = current_schema()
     join pg_class index_cls
       on index_cls.oid = idx.indexrelid
     left join pg_stat_user_indexes stats
       on stats.indexrelid = index_cls.oid
     where table_cls.relname = any($1::text[])
     order by index_bytes desc, table_cls.relname asc, index_cls.relname asc
     limit $2`,
    [storageWatchTables.map((table) => table.table), limit]
  );
  return result.rows;
}

function quoteIdentifier(identifier) {
  return `"${String(identifier).replaceAll("\"", "\"\"")}"`;
}

async function pgStatStatementsSchema(client) {
  const result = await client.query(
    "select extnamespace::regnamespace::text as schema_name from pg_extension where extname = 'pg_stat_statements'"
  );
  return result.rows[0]?.schema_name;
}

async function readSlowQueryDiagnostics(client, options) {
  const thresholds = options.thresholds ?? defaultCapacityThresholds;
  const schemaName = await pgStatStatementsSchema(client);
  if (!schemaName) {
    return summarizeSlowQueries([], {
      available: false,
      required: options.requirePgStatStatements
    });
  }

  try {
    const viewName = `${quoteIdentifier(schemaName)}.${quoteIdentifier("pg_stat_statements")}`;
    const result = await client.query(
      `select statements.queryid::text as query_id,
              query_role.rolname as query_role,
              (to_jsonb(statements) ->> 'toplevel')::boolean as top_level,
              statements.calls::bigint as calls,
              statements.rows::bigint as rows,
              statements.total_exec_time::double precision as total_exec_ms,
              statements.mean_exec_time::double precision as mean_exec_ms,
              statements.max_exec_time::double precision as max_exec_ms,
              nullif(to_jsonb(statements) ->> 'stats_since', '')::timestamptz as stats_since,
              extract(epoch from current_timestamp - nullif(to_jsonb(statements) ->> 'stats_since', '')::timestamptz) / 3600.0 as stats_age_hours,
              left(regexp_replace(query, '\\s+', ' ', 'g'), 500) as query
       from ${viewName} statements
       join pg_catalog.pg_roles query_role on query_role.oid = statements.userid
       where statements.dbid = (select oid from pg_database where datname = current_database())
         and not query_role.rolsuper
         and statements.query ilike '%platform_%'
         and lower(ltrim(statements.query)) not like 'explain %'
         and lower(ltrim(statements.query)) not like '/* foundry-db-diagnostic:%'
         and not (
           statements.query ilike '%generate_series%'
           and statements.query ~* '\\m(insert|update|delete)\\M'
         )
       order by statements.total_exec_time desc, statements.userid, statements.queryid
       limit $1`,
      [options.slowQueryLimit]
    );
    const queries = result.rows.map((row) => normalizeSlowQueryRow(row, thresholds));
    return summarizeSlowQueries(queries, { captureSample: options.captureSample });
  } catch (error) {
    return {
      status: "unavailable",
      effectiveStatus: options.requirePgStatStatements ? "attention" : "ok",
      reasons: options.requirePgStatStatements
        ? ["pg_stat_statements_query_failed"]
        : ["pg_stat_statements_unavailable"],
      available: false,
      queryCount: 0,
      attentionQueries: 0,
      criticalQueries: 0,
      cumulativeStatus: "unavailable",
      cumulativeAttentionQueries: 0,
      cumulativeCriticalQueries: 0,
      slowQueries: [],
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

export async function readPostgresCapacityStatus(client, options = {}) {
  const thresholds = options.thresholds ?? defaultCapacityThresholds;
  const tableRows = await loadCapacityTableRows(client);
  const tables = normalizeCapacityTables(tableRows, storageWatchTables, thresholds);
  const tableSummary = summarizeCapacityTables(tables);
  const indexRows = await loadCapacityIndexRows(client, Math.max(1, Math.min(Number(options.indexLimit ?? 50), 500)));
  const indexContracts = new Map(criticalPostgresIndexes.map((index) => [index.indexName, index]));
  const indexes = indexRows.map((row) => normalizeCapacityIndexRow(
    row,
    thresholds,
    indexContracts.get(row.index_name)
  ));
  const indexSummary = summarizeCapacityIndexes(indexes);
  const slowQueries = options.includeSlowQueries === false
    ? {
        status: "skipped",
        effectiveStatus: "ok",
        reasons: [],
        available: false,
        queryCount: 0,
        attentionQueries: 0,
        criticalQueries: 0,
        cumulativeStatus: "skipped",
        cumulativeAttentionQueries: 0,
        cumulativeCriticalQueries: 0,
        slowQueries: []
      }
    : await readSlowQueryDiagnostics(client, {
        thresholds,
        captureSample: options.captureSample,
        slowQueryLimit: Math.max(1, Math.min(Number(options.slowQueryLimit ?? 20), 100)),
        requirePgStatStatements: Boolean(options.requirePgStatStatements)
      });

  const status = summarizeCapacityStatus(tableSummary, indexSummary, slowQueries);
  return {
    status,
    summary: {
      status,
      tableStatus: tableSummary.status,
      indexStatus: indexSummary.status,
      slowQueryStatus: slowQueries.status,
      slowQueryEffectiveStatus: slowQueries.effectiveStatus,
      watchedTables: tableSummary.watchedTables,
      presentTables: tableSummary.presentTables,
      missingTables: tableSummary.missingTables,
      attentionTables: tableSummary.attentionTables,
      criticalTables: tableSummary.criticalTables,
      rowEstimate: tableSummary.rowEstimate,
      deadTuples: tableSummary.deadTuples,
      modifiedRowsSinceAnalyze: tableSummary.modifiedRowsSinceAnalyze,
      sequentialScans: tableSummary.sequentialScans,
      indexScans: tableSummary.indexScans,
      tableBytes: tableSummary.tableBytes,
      indexBytes: tableSummary.indexBytes,
      totalBytes: tableSummary.totalBytes,
      watchedIndexes: indexSummary.watchedIndexes,
      attentionIndexes: indexSummary.attentionIndexes,
      criticalIndexes: indexSummary.criticalIndexes,
      unusedLargeIndexes: indexSummary.unusedLargeIndexes,
      onDemandZeroScanIndexes: indexSummary.onDemandZeroScanIndexes,
      pgStatStatementsAvailable: slowQueries.available,
      slowQueryCount: slowQueries.queryCount,
      attentionSlowQueries: slowQueries.attentionQueries,
      criticalSlowQueries: slowQueries.criticalQueries,
      cumulativeSlowQueryStatus: slowQueries.cumulativeStatus,
      cumulativeAttentionSlowQueries: slowQueries.cumulativeAttentionQueries,
      cumulativeCriticalSlowQueries: slowQueries.cumulativeCriticalQueries
    },
    tables,
    indexes: {
      summary: indexSummary,
      indexes
    },
    slowQueries
  };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function readCapacitySample(pool, read) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("begin transaction read only");
    const sample = await read(client);
    await client.query("commit");
    return sample;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function readPostgresCapacityReport(pool, options, delay = wait) {
  const seconds = options.slowQueryObservationSeconds;
  const captureSample = seconds > 0 && options.includeSlowQueries;
  const capacity = await readCapacitySample(pool, client => readPostgresCapacityStatus(client, { ...options, captureSample }));
  if (!captureSample) return capacity;

  // Release both the transaction and the connection while sampling is paused.
  // A new transaction also gives the second sample a fresh statistics snapshot.
  await delay(seconds * 1000);
  const after = await readCapacitySample(pool, client => readSlowQueryDiagnostics(client, {
    thresholds: options.thresholds,
    captureSample,
    slowQueryLimit: Math.max(1, Math.min(Number(options.slowQueryLimit ?? 20), 100)),
    requirePgStatStatements: Boolean(options.requirePgStatStatements)
  }));
  // Compare all ranked statements, including those below the historical alert
  // threshold. Keep the raw samples out of the serialized capacity report.
  const slowQueryObservation = summarizeSlowQueryObservation(capacity.slowQueries, after, seconds, options.thresholds);
  const { sample, ...summary } = capacity.slowQueries;
  return {
    ...capacity,
    slowQueries: summary,
    slowQueryObservation
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const options = parseCapacityStatusArgs(args);

  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required.");
  }

  const pool = new Pool({ connectionString, max: 1 });
  try {
    const capacity = await readPostgresCapacityReport(pool, options);
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      schema: "current_schema()",
      strict: options.strict,
      requirePgStatStatements: options.requirePgStatStatements,
      ...capacity
    }, null, 2));
    if (options.strict && capacity.status !== "ok") {
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
