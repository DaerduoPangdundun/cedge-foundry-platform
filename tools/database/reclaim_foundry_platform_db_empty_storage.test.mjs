import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyEmptyStorageReclaimRoot,
  groupEmptyStorageLeafRows,
  parseEmptyStorageReclaimArgs,
  quoteEmptyStorageIdentifier,
  resolveEmptyStorageReclaimPlanStatus,
  selectEmptyStorageReclaimLeaves,
  summarizeEmptyStorageReclaim
} from "./reclaim_foundry_platform_db_empty_storage.mjs";

test("empty-storage reclaim is dry-run by default and parses bounded controls", () => {
  assert.deepEqual(parseEmptyStorageReclaimArgs([
    "--yes",
    "--strict",
    "--min-index-bytes",
    "8192",
    "--lock-timeout-ms",
    "9000",
    "--limit",
    "7"
  ]), {
    execute: true,
    strict: true,
    minIndexBytes: 8192,
    lockTimeoutMs: 9000,
    limit: 7
  });
  assert.equal(parseEmptyStorageReclaimArgs([]).execute, false);
});

test("empty-storage reclaim selects only leaves needed to clear the root threshold", () => {
  const selected = selectEmptyStorageReclaimLeaves({
    indexBytes: 5_300,
    leaves: [
      { relation: "future_a", indexBytes: 100 },
      { relation: "default", indexBytes: 5_000 },
      { relation: "future_b", indexBytes: 200 }
    ]
  }, 4_096);
  assert.deepEqual(selected.map((leaf) => leaf.relation), ["default"]);
});

test("empty-storage reclaim groups partition leaves by watched root", () => {
  const groups = groupEmptyStorageLeafRows([
    { root_table: "parent", leaf_table: "parent_default", index_bytes: 3000, total_bytes: 4000 },
    { root_table: "parent", leaf_table: "parent_202608", index_bytes: 2000, total_bytes: 2500 },
    { root_table: "small", leaf_table: "small", index_bytes: 100, total_bytes: 200 }
  ], 4096, 10);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].rootTable, "parent");
  assert.equal(groups[0].indexBytes, 5000);
  assert.equal(groups[0].totalBytes, 6500);
  assert.deepEqual(groups[0].leaves.map((leaf) => leaf.relation), ["parent_default", "parent_202608"]);
});

test("empty-storage reclaim keeps non-empty siblings while selecting empty partition leaves", () => {
  const classified = classifyEmptyStorageReclaimRoot({
    rootTable: "parent",
    indexBytes: 15_000,
    totalBytes: 20_000
  }, [
    {
      relation: "parent_202608",
      indexBytes: 9_000,
      totalBytes: 12_000,
      exactEmpty: false
    },
    {
      relation: "parent_default",
      indexBytes: 5_000,
      totalBytes: 6_000,
      exactEmpty: true
    },
    {
      relation: "parent_future",
      indexBytes: 1_000,
      totalBytes: 2_000,
      exactEmpty: true
    }
  ], 4_096);

  assert.equal(classified.eligible, true);
  assert.equal(classified.root.exactEmptyIndexBytes, 6_000);
  assert.deepEqual(
    classified.root.reclaimLeaves.map((leaf) => leaf.relation),
    ["parent_default"]
  );
});

test("empty-storage reclaim skips mixed roots with only small empty leaves", () => {
  const classified = classifyEmptyStorageReclaimRoot({
    rootTable: "parent",
    indexBytes: 12_000,
    totalBytes: 15_000
  }, [
    {
      relation: "parent_live",
      indexBytes: 11_000,
      totalBytes: 13_000,
      exactEmpty: false
    },
    {
      relation: "parent_empty",
      indexBytes: 1_000,
      totalBytes: 2_000,
      exactEmpty: true
    }
  ], 4_096);

  assert.equal(classified.eligible, false);
  assert.equal(classified.root.exactEmptyIndexBytes, 1_000);
  assert.equal("reclaimLeaves" in classified.root, false);
});

test("empty-storage identifiers reject unsafe relation names", () => {
  assert.equal(quoteEmptyStorageIdentifier("platform_resources"), '"platform_resources"');
  assert.throws(() => quoteEmptyStorageIdentifier("platform_resources; drop table x"), /Unsafe/);
});

test("empty-storage reclaim reports a clean dry-run as noop", () => {
  assert.equal(resolveEmptyStorageReclaimPlanStatus("noop"), "noop");
  assert.equal(resolveEmptyStorageReclaimPlanStatus("ready"), "planned");
});

test("empty-storage reclaim summary reports physical bytes and failures", () => {
  const summary = summarizeEmptyStorageReclaim({
    eligibleRoots: [{ rootTable: "parent" }],
    eligibleLeafTables: 2
  }, [
    { status: "reclaimed", beforeBytes: 1000, afterBytes: 200 },
    { status: "failed", beforeBytes: 500 }
  ]);
  assert.equal(summary.status, "attention");
  assert.equal(summary.reclaimedLeafTables, 1);
  assert.equal(summary.failedLeafTables, 1);
  assert.equal(summary.reclaimedBytes, 1300);
});
