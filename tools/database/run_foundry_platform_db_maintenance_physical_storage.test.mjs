import assert from "node:assert/strict";
import test from "node:test";

import { parseDbMaintenanceArgs } from "./run_foundry_platform_db_maintenance.mjs";
import { summarizeDbMaintenancePhysicalStorage } from "./run_foundry_platform_db_maintenance_physical_storage.mjs";

const noop = { status: "noop", plan: { status: "noop" } };

test("physical storage maintenance requires an explicit apply flag", () => {
  assert.equal(parseDbMaintenanceArgs([]).maintainPhysicalStorage, false);
  assert.equal(
    parseDbMaintenanceArgs(["--maintain-physical-storage"]).maintainPhysicalStorage,
    true
  );
});

test("physical storage maintenance stays ok when every diagnostic is noop", () => {
  const summary = summarizeDbMaintenancePhysicalStorage({
    enabled: false,
    execute: false,
    emptyStorage: noop,
    nonEmptyStorage: noop,
    indexStorage: noop
  });
  assert.equal(summary.status, "ok");
  assert.equal(summary.candidates, 0);
  assert.equal(summary.mode, "dry-run");
});

test("physical storage maintenance surfaces unapproved candidates", () => {
  const summary = summarizeDbMaintenancePhysicalStorage({
    enabled: false,
    execute: true,
    emptyStorage: {
      status: "planned",
      plan: { status: "ready", eligibleLeafTables: 2 }
    },
    nonEmptyStorage: {
      status: "planned",
      plan: { status: "ready", candidates: [{}, {}] }
    },
    indexStorage: {
      status: "planned",
      plan: { status: "ready", candidates: [{}] }
    }
  });
  assert.equal(summary.status, "attention");
  assert.equal(summary.emptyCandidates, 2);
  assert.equal(summary.nonEmptyCandidates, 2);
  assert.equal(summary.indexCandidates, 1);
  assert.equal(summary.candidates, 5);
});

test("physical storage maintenance aggregates successful apply bytes", () => {
  const summary = summarizeDbMaintenancePhysicalStorage({
    enabled: true,
    execute: true,
    emptyStorage: { status: "ok", summary: { reclaimedBytes: 100 } },
    nonEmptyStorage: { status: "ok", summary: { reclaimedBytes: 200 } },
    indexStorage: { status: "ok", summary: { reclaimedBytes: 300 } }
  });
  assert.equal(summary.status, "ok");
  assert.equal(summary.mode, "apply");
  assert.equal(summary.reclaimedBytes, 600);
});

test("physical storage maintenance propagates child failures", () => {
  const summary = summarizeDbMaintenancePhysicalStorage({
    enabled: true,
    execute: true,
    emptyStorage: noop,
    nonEmptyStorage: { status: "attention" },
    indexStorage: noop
  });
  assert.equal(summary.status, "attention");
  assert.equal(summary.failedChildren, 1);
});
