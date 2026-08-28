import assert from "node:assert/strict";
import test from "node:test";

import { retentionWatchFamilies } from "./check_foundry_platform_db_retention.mjs";
import { retentionEnforcementCutoff } from "./enforce_foundry_platform_db_retention.mjs";
import {
  buildRetentionPolicy,
  defaultRetentionPolicyOptions,
  parseRetentionPolicyArgs
} from "./check_foundry_platform_db_retention_policy.mjs";

const NOW = new Date("2026-06-20T00:00:00.000Z");

function familyStatus(id, staleRows, overrides = {}) {
  const definition = retentionWatchFamilies.find((family) => family.id === id);
  assert.ok(definition, `missing retention family ${id}`);
  return {
    id: definition.id,
    table: definition.table,
    area: definition.area,
    timeColumn: definition.timeColumn,
    predicate: definition.predicate,
    present: true,
    status: staleRows > 0 ? "attention" : "ok",
    reasons: staleRows > 0 ? ["retention_window_exceeded"] : [],
    retentionDays: definition.retentionDays,
    cutoffAt: retentionEnforcementCutoff(NOW, definition.retentionDays).toISOString(),
    staleExists: staleRows > 0,
    staleRows,
    rowEstimate: staleRows,
    partitionRecommended: false,
    recommendedAction: definition.recommendedAction,
    partitionStrategy: definition.partitionStrategy,
    ...overrides
  };
}

test("parseRetentionPolicyArgs defaults to read-only bounded policy review", () => {
  const options = parseRetentionPolicyArgs([]);

  assert.equal(options.strict, false);
  assert.equal(options.exact, false);
  assert.equal(options.includeCoreLedgers, false);
  assert.deepEqual(options.familyIds, []);
  assert.equal(options.archiveGraceDays, defaultRetentionPolicyOptions.archiveGraceDays);
  assert.equal(options.archiveLimitRows, defaultRetentionPolicyOptions.archiveLimitRows);
});

test("parseRetentionPolicyArgs accepts strict exact family and core-ledger review options", () => {
  const options = parseRetentionPolicyArgs([
    "--strict",
    "--exact",
    "--include-core-ledgers",
    "--family",
    "execution-attempts,agent-terminal-jobs",
    "--archive-grace-days",
    "14",
    "--archive-limit",
    "5000",
    "--batch-size",
    "2500",
    "--max-batches",
    "3"
  ]);

  assert.equal(options.strict, true);
  assert.equal(options.exact, true);
  assert.equal(options.includeCoreLedgers, true);
  assert.deepEqual(options.familyIds, ["execution-attempts", "agent-terminal-jobs"]);
  assert.equal(options.archiveGraceDays, 14);
  assert.equal(options.archiveLimitRows, 5000);
  assert.equal(options.enforcementBatchSize, 2500);
  assert.equal(options.enforcementMaxBatches, 3);
});

test("buildRetentionPolicy keeps core ledgers behind manual archive and replay review", () => {
  const policy = buildRetentionPolicy({
    families: [
      familyStatus("events-ledger", 20),
      familyStatus("transaction-ledger", 30),
      familyStatus("execution-attempts", 40)
    ]
  }, {
    includeCoreLedgers: true,
    familyIds: ["events-ledger", "transaction-ledger", "execution-attempts"],
    archiveLimitRows: 10,
    enforcementBatchSize: 10,
    enforcementMaxBatches: 1
  });

  const events = policy.families.find((family) => family.id === "events-ledger");
  const logic = policy.families.find((family) => family.id === "execution-attempts");
  assert.ok(events);
  assert.ok(logic);

  assert.equal(policy.status, "attention");
  assert.equal(policy.summary.manualReviewFamilies, 2);
  assert.equal(events.coreLedger, true);
  assert.equal(events.automaticDeleteAllowed, false);
  assert.equal(events.deleteMode, "manual_core_ledger_review");
  assert.match(events.archiveCommand, /--include-core-ledgers/);
  assert.equal(events.enforcementCommand, undefined);
  assert.equal(logic.archiveBeforeDelete, true);
  assert.equal(logic.deleteRequiresArchiveManifest, true);
  assert.equal(logic.deleteMode, "archive_manifest_required");
  assert.equal(logic.automaticDeleteAllowed, true);
  assert.match(logic.enforcementCommand, /db:retention:enforce/);
  assert.equal(policy.summary.archiveEstimatedRows, 90);
  assert.equal(policy.summary.enforcementEligibleRows, 40);
});

test("buildRetentionPolicy reports non-core stale rows as archive-ready before deletion", () => {
  const policy = buildRetentionPolicy({
    families: [
      familyStatus("agent-terminal-jobs", 12),
      familyStatus("execution-attempts", 0)
    ]
  }, {
    familyIds: ["agent-terminal-jobs"],
    archiveGraceDays: 21,
    archiveLimitRows: 5
  });

  assert.equal(policy.status, "attention");
  assert.equal(policy.summary.watchedFamilies, 1);
  assert.equal(policy.summary.archiveReadyFamilies, 1);
  assert.equal(policy.summary.staleRows, 12);
  const family = policy.families[0];
  assert.equal(family.id, "agent-terminal-jobs");
  assert.equal(family.archiveAfterDays, 30);
  assert.equal(family.deleteEligibleAfterDays, 51);
  assert.equal(family.archiveEligibleNow, true);
  assert.equal(family.enforcementEligibleAfterArchive, true);
  assert.deepEqual(family.reasons, [
    "policy_retention_attention",
    "policy_archive_ready"
  ]);
});

test("buildRetentionPolicy marks missing watched families as critical", () => {
  const policy = buildRetentionPolicy({
    families: [
      familyStatus("execution-attempts", 0, {
        present: false,
        status: "critical",
        reasons: ["missing_table"]
      })
    ]
  }, {
    familyIds: ["execution-attempts"]
  });

  assert.equal(policy.status, "critical");
  assert.equal(policy.summary.missingFamilies, 1);
  assert.equal(policy.summary.criticalFamilies, 1);
  assert.deepEqual(policy.families[0].reasons, ["policy_missing_table"]);
});

test("buildRetentionPolicy accepts current families without stale rows", () => {
  const policy = buildRetentionPolicy({
    families: [
      familyStatus("agent-terminal-jobs", 0),
      familyStatus("execution-attempts", 0)
    ]
  }, {
    familyIds: ["agent-terminal-jobs", "execution-attempts"]
  });

  assert.equal(policy.status, "ok");
  assert.equal(policy.summary.archiveBeforeDeleteFamilies, 2);
  assert.equal(policy.summary.automaticDeleteAllowedFamilies, 2);
  assert.equal(policy.summary.staleFamilies, 0);
  assert.equal(policy.summary.findings.length, 0);
});
