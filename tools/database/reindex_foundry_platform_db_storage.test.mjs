import assert from "node:assert/strict";
import test from "node:test";

import {
  buildIndexStorageRebuildPlan,
  normalizeIndexStorageCandidate,
  parseIndexStorageRebuildArgs,
  quoteIndexStorageIdentifier,
  resolveIndexStoragePlanStatus,
  summarizeIndexStorageRebuild
} from "./reindex_foundry_platform_db_storage.mjs";

const row = (overrides = {}) => ({
  schema_name: "public",
  root_table: "platform_resources",
  table_name: "platform_resources",
  index_name: "platform_resources_pkey",
  index_method: "btree",
  index_bytes: 8_192_000,
  index_scans: 100,
  is_primary: true,
  is_unique: true,
  constraint_backed: true,
  block_size: 8192,
  tree_level: 2,
  internal_pages: 10,
  leaf_pages: 300,
  empty_pages: 0,
  deleted_pages: 300,
  avg_leaf_density: 55,
  leaf_fragmentation: 30,
  ...overrides
});

test("index storage rebuild is dry-run by default and parses bounded controls", () => {
  const options = parseIndexStorageRebuildArgs([
    "--yes",
    "--strict",
    "--min-index-bytes",
    "2048",
    "--min-deleted-bytes",
    "1024",
    "--min-deleted-page-ratio",
    "0.3",
    "--diagnostic-limit",
    "40",
    "--limit",
    "5",
    "--lock-timeout-ms",
    "9000",
    "--statement-timeout-ms",
    "120000"
  ]);
  assert.deepEqual(options, {
    execute: true,
    strict: true,
    minIndexBytes: 2048,
    minDeletedBytes: 1024,
    minDeletedPageRatio: 0.3,
    diagnosticLimit: 40,
    limit: 5,
    lockTimeoutMs: 9000,
    statementTimeoutMs: 120000
  });
  assert.equal(parseIndexStorageRebuildArgs([]).execute, false);
});

test("index storage candidate derives deleted bytes and page ratio", () => {
  const candidate = normalizeIndexStorageCandidate(row());
  assert.equal(candidate.deletedBytes, 2_457_600);
  assert.equal(candidate.deletedPageRatio, 0.3);
  assert.equal(candidate.constraintBacked, true);
  assert.equal(candidate.method, "btree");
});

test("index storage candidate normalizes GIN deleted pages", () => {
  const candidate = normalizeIndexStorageCandidate(row({
    index_name: "platform_resources_body_gin_idx",
    index_method: "gin",
    deleted_pages: 200
  }));
  assert.equal(candidate.method, "gin");
  assert.equal(candidate.deletedBytes, 1_638_400);
});

test("index storage plan requires both deleted bytes and deleted-page ratio", () => {
  const plan = buildIndexStorageRebuildPlan([
    row(),
    row({ index_name: "small_deleted_bytes", deleted_pages: 1 }),
    row({ index_name: "low_deleted_ratio", index_bytes: 80_000_000, deleted_pages: 300 })
  ], {
    minIndexBytes: 1024,
    minDeletedBytes: 1024 * 1024,
    minDeletedPageRatio: 0.2,
    limit: 10
  });
  assert.equal(plan.status, "ready");
  assert.deepEqual(plan.candidates.map((item) => item.index), ["platform_resources_pkey"]);
  assert.equal(plan.provenDeletedPageBytes, 2_457_600);
});

test("index storage identifiers reject unsafe names", () => {
  assert.equal(quoteIndexStorageIdentifier("platform_resources_pkey"), '"platform_resources_pkey"');
  assert.throws(() => quoteIndexStorageIdentifier("bad; drop index x"), /Unsafe/);
});

test("index storage dry-run status distinguishes planned and noop", () => {
  assert.equal(resolveIndexStoragePlanStatus("ready"), "planned");
  assert.equal(resolveIndexStoragePlanStatus("noop"), "noop");
});

test("index storage summary reports physical bytes and failures", () => {
  const summary = summarizeIndexStorageRebuild({
    candidates: [{ index: "a" }, { index: "b" }]
  }, [
    { status: "rebuilt", beforeBytes: 1000, afterBytes: 200 },
    { status: "failed", beforeBytes: 500 }
  ]);
  assert.equal(summary.status, "attention");
  assert.equal(summary.rebuiltIndexes, 1);
  assert.equal(summary.failedIndexes, 1);
  assert.equal(summary.reclaimedBytes, 1300);
});
