import assert from "node:assert/strict";
import test from "node:test";

import {
  buildStorageCompactionPlan,
  normalizeStorageCompactionCandidate,
  parseStorageCompactionArgs,
  quoteStorageCompactionIdentifier,
  resolveStorageCompactionPlanStatus,
  summarizeStorageCompaction
} from "./compact_foundry_platform_db_storage.mjs";

const row = (overrides = {}) => ({
  root_table: "platform_resources",
  relation: "platform_resources",
  total_bytes: 100_000,
  table_bytes: 40_000,
  index_bytes: 60_000,
  estimated_live_rows: 10,
  approx_tuple_count: 10,
  approx_tuple_percent: 4,
  dead_tuple_count: 0,
  dead_tuple_percent: 0,
  approx_free_space: 38_000,
  approx_free_percent: 95,
  toast_total_bytes: 0,
  toast_tuple_count: 0,
  toast_dead_tuple_count: 0,
  toast_dead_tuple_percent: 0,
  toast_free_space: 0,
  toast_free_percent: 0,
  ...overrides
});

test("storage compaction is dry-run by default and parses bounded controls", () => {
  assert.deepEqual(parseStorageCompactionArgs([
    "--yes",
    "--strict",
    "--min-total-bytes",
    "8192",
    "--min-free-bytes",
    "4096",
    "--min-free-percent",
    "85",
    "--lock-timeout-ms",
    "9000",
    "--statement-timeout-ms",
    "120000",
    "--limit",
    "4"
  ]), {
    execute: true,
    strict: true,
    minTotalBytes: 8192,
    minFreeBytes: 4096,
    minFreePercent: 85,
    lockTimeoutMs: 9000,
    statementTimeoutMs: 120000,
    limit: 4
  });
  assert.equal(parseStorageCompactionArgs([]).execute, false);
});

test("storage compaction normalizes PostgreSQL numeric strings", () => {
  const candidate = normalizeStorageCompactionCandidate(row({
    total_bytes: "100000",
    approx_free_percent: "95.25"
  }));
  assert.equal(candidate.totalBytes, 100_000);
  assert.equal(candidate.freePercent, 95.25);
});

test("storage compaction requires non-empty, large, and proven-free relations", () => {
  const plan = buildStorageCompactionPlan([
    row(),
    row({ relation: "empty", approx_tuple_count: 0 }),
    row({ relation: "small", total_bytes: 7_000 }),
    row({ relation: "low_free_bytes", approx_free_space: 3_000 }),
    row({ relation: "low_free_percent", approx_free_percent: 70 })
  ], {
    minTotalBytes: 8_000,
    minFreeBytes: 4_000,
    minFreePercent: 80,
    limit: 10
  });

  assert.equal(plan.status, "ready");
  assert.deepEqual(plan.candidates.map((item) => item.relation), ["platform_resources"]);
  assert.equal(plan.provenHeapFreeBytes, 38_000);
});

test("storage compaction accepts independently proven TOAST free-space pressure", () => {
  const plan = buildStorageCompactionPlan([
    row({
      relation: "toast_bloated",
      approx_free_space: 500,
      approx_free_percent: 5,
      toast_total_bytes: 60_000,
      toast_tuple_count: 20,
      toast_free_space: 30_000,
      toast_free_percent: 90
    })
  ], {
    minTotalBytes: 8_000,
    minFreeBytes: 4_000,
    minFreePercent: 80,
    limit: 10
  });

  assert.deepEqual(plan.candidates.map((item) => item.relation), ["toast_bloated"]);
  assert.equal(plan.provenHeapFreeBytes, 500);
  assert.equal(plan.provenToastFreeBytes, 30_000);
});

test("storage compaction identifiers reject unsafe relation names", () => {
  assert.equal(quoteStorageCompactionIdentifier("platform_resources"), '"platform_resources"');
  assert.throws(
    () => quoteStorageCompactionIdentifier("platform_resources; drop table x"),
    /Unsafe/
  );
});

test("storage compaction reports a clean dry-run as noop", () => {
  assert.equal(resolveStorageCompactionPlanStatus("noop"), "noop");
  assert.equal(resolveStorageCompactionPlanStatus("ready"), "planned");
});

test("storage compaction summary reports physical bytes and failures", () => {
  const summary = summarizeStorageCompaction({
    candidates: [{ relation: "a" }, { relation: "b" }]
  }, [
    { status: "compacted", beforeBytes: 1000, afterBytes: 200 },
    { status: "failed", beforeBytes: 500 }
  ]);
  assert.equal(summary.status, "attention");
  assert.equal(summary.compactedRelations, 1);
  assert.equal(summary.failedRelations, 1);
  assert.equal(summary.reclaimedBytes, 1300);
});
