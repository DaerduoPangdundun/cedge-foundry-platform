import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  buildRetentionArchivePlan,
  defaultRetentionArchiveOptions,
  retentionArchiveRunDirectory,
  retentionArchiveSelectSql
} from "./archive_foundry_platform_db_retention.mjs";
import { retentionWatchFamilies } from "./check_foundry_platform_db_retention.mjs";
import { guardedRetentionFamilyIds, retentionEnforcementCutoff } from "./enforce_foundry_platform_db_retention.mjs";

const NOW = new Date("2026-06-19T00:00:00.000Z");
const scriptPath = fileURLToPath(new URL("./archive_foundry_platform_db_retention.mjs", import.meta.url));

const SCOPED_POLICY = {
  policyId: "policy-dataset-one",
  organizationId: "org-one",
  spaceId: "space-one",
  namespace: "namespace-one",
  sourceId: "source-one",
  targetDatasetId: "dataset-one",
  generationRetentionDays: 30,
  governanceRetentionDays: 365,
  activeGenerationProtection: true,
  archiveRequired: true,
  approval: {
    status: "approved",
    approvalId: "approval-one",
    approvedBy: "operator-one",
    approvedAt: NOW.toISOString()
  },
  proof: {
    activeHeadVerified: true,
    cascadeOwnershipVerified: true
  }
};
const LIVE_DATABASE_PROOF = {
  activeHeadVerified: true,
  cascadeOwnershipVerified: true,
  reasons: []
};

function familyStatus(id, staleRows) {
  const definition = retentionWatchFamilies.find((family) => family.id === id);
  assert.ok(definition, `missing retention family ${id}`);
  return {
    id: definition.id,
    table: definition.table,
    area: definition.area,
    timeColumn: definition.timeColumn,
    predicate: definition.predicate,
    present: true,
    retentionDays: definition.retentionDays,
    cutoffAt: retentionEnforcementCutoff(NOW, definition.retentionDays).toISOString(),
    staleExists: staleRows > 0,
    staleRows
  };
}

test("retention archive reads every batch from one repeatable read snapshot", async () => {
  const source = await readFile(scriptPath, "utf8");
  assert.match(source, /begin isolation level repeatable read, read only/i);
});

test("retentionArchiveSelectSql exports bounded stale rows with PostgreSQL SHA-256", () => {
  const definition = retentionWatchFamilies.find((family) => family.id === "agent-terminal-jobs");
  assert.ok(definition);
  const sql = retentionArchiveSelectSql(definition);

  assert.match(sql, /select archived\.row_json/);
  assert.match(sql, /encode\(sha256\(convert_to\(archived\.row_json::text, 'UTF8'\)\), 'hex'\) as row_sha256/);
  assert.match(sql, /select to_jsonb\(retention_archive_record\) as row_json/);
  assert.match(sql, /from "platform_agent_job_terminal_history" target/);
  assert.match(sql, /and target\."terminal_at" < \$1::timestamptz/);
  assert.match(sql, /order by target\."terminal_at" asc/);
  assert.match(sql, /limit \$2/);
  assert.doesNotMatch(sql, /delete from/i);
});

test("Tool Result archive exports full payload rows and content addresses before pruning", () => {
  const definition = retentionWatchFamilies.find((family) => family.id === "tool-results");
  assert.ok(definition);
  const sql = retentionArchiveSelectSql(definition);
  assert.match(sql, /to_jsonb\(retention_archive_record\) as row_json/);
  assert.match(sql, /row_sha256/);
  assert.match(sql, /from "platform_tool_results" target/);
  assert.match(sql, /target\."created_at" < \$1::timestamptz/);
  assert.match(sql, /order by target\."created_at" asc/);
});

test("transaction ledger archive resolves content-addressed payloads and requires safe candidates", () => {
  const definition = retentionWatchFamilies.find((family) => family.id === "transaction-ledger");
  assert.ok(definition);
  const sql = retentionArchiveSelectSql(definition);
  assert.match(sql, /join platform_transaction_records records/);
  assert.match(sql, /to_jsonb\(target\) \|\| jsonb_build_object\('payload', records\.payload\)/);
  assert.match(sql, /platform_transaction_archive_candidates candidate/);
  assert.match(sql, /candidate\.transaction_seq = target\.transaction_seq/);
});

test("Data Connection archives whole generation manifests and protects the active head", () => {
  const incomplete = retentionWatchFamilies.find((family) =>
    family.id === "data-connection-mirror-incomplete-generations"
  );
  const retired = retentionWatchFamilies.find((family) =>
    family.id === "data-connection-mirror-retired-generations"
  );
  assert.ok(incomplete);
  assert.ok(retired);

  assert.match(retentionArchiveSelectSql(incomplete), /status in \('staging', 'sealed', 'aborted'\)/);
  assert.match(retentionArchiveSelectSql(retired), /head\.active_generation_id = target\.generation_id/);
});

test("Data Connection Dataset Kernel archives exclude the current active-view transaction", () => {
  const family = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-dataset-kernel-superseded-primitives"
  );
  assert.ok(family);
  const sql = retentionArchiveSelectSql(family);
  assert.match(sql, /payload_source_provider = 'data_connection_mirror'/);
  assert.match(sql, /active_view\.payload_dataset_id = target\.payload_dataset_id/);
  assert.match(sql, /active_view\.payload_transaction_id = target\.payload_transaction_id/);
});

test("scoped Data Connection archive plans require approval and select only the target Dataset", () => {
  const generations = familyStatus("data-connection-mirror-retired-generations", 12);
  const schemas = familyStatus("data-connection-mirror-schema-snapshots", 4);
  const blocked = buildRetentionArchivePlan({ families: [generations, schemas] }, {
    now: NOW,
    dataConnectionScopePolicy: {
      ...SCOPED_POLICY,
      approval: { status: "proposed" }
    }
  });
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.eligibleFamilies.length, 0);
  assert.ok(blocked.dataConnectionScope.reasons.includes("approval_required"));

  const ready = buildRetentionArchivePlan({
    families: [generations, schemas, familyStatus("agent-terminal-jobs", 99)]
  }, {
    now: NOW,
    dataConnectionScopePolicy: SCOPED_POLICY,
    dataConnectionScopeProof: LIVE_DATABASE_PROOF
  });
  assert.equal(ready.status, "ready");
  assert.deepEqual(ready.eligibleFamilies.map((family) => family.id), [
    "data-connection-mirror-retired-generations",
    "data-connection-mirror-schema-snapshots"
  ]);
  assert.equal(ready.eligibleFamilies[0].retentionDays, 30);
  assert.equal(ready.eligibleFamilies[1].retentionDays, 365);
  assert.equal(ready.skippedFamilies.at(-1)?.reason, "outside_data_connection_scope");
});

test("scoped archive plans reject proof self-attested by the policy file", () => {
  const generations = familyStatus("data-connection-mirror-retired-generations", 12);
  const blocked = buildRetentionArchivePlan({ families: [generations] }, {
    now: NOW,
    dataConnectionScopePolicy: SCOPED_POLICY
  });
  assert.equal(blocked.status, "blocked");
  assert.ok(blocked.dataConnectionScope.reasons.includes("active_head_proof_required"));
  assert.ok(blocked.dataConnectionScope.reasons.includes("cascade_ownership_proof_required"));
});

test("production archive posture requires a durable approval lookup, not file fields alone", () => {
  const generations = familyStatus("data-connection-mirror-retired-generations", 12);
  const blocked = buildRetentionArchivePlan({ families: [generations] }, {
    now: NOW,
    dataConnectionScopePolicy: SCOPED_POLICY,
    dataConnectionScopeProof: LIVE_DATABASE_PROOF,
    requireDataConnectionApprovalRecord: true,
    dataConnectionScopeApprovalVerification: {
      verified: false,
      reasons: ["approval_record_missing"]
    }
  });
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.eligibleFamilies.length, 0);
  assert.ok(blocked.dataConnectionScope.reasons.includes("approval_record_missing"));
});

test("scoped archive SQL is tenant and Dataset parameterized", () => {
  const generations = retentionWatchFamilies.find((family) => family.id === "data-connection-mirror-retired-generations");
  assert.ok(generations);
  const sql = retentionArchiveSelectSql(generations, { dataConnectionScopePolicy: SCOPED_POLICY });
  assert.match(sql, /target\.organization_id = \$3/);
  assert.match(sql, /target\.target_dataset_id = \$6/);
  assert.equal(sql.includes("dataset-one"), false);
});

test("execution attempt archives never select queued or running attempts", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "execution-attempts");
  assert.ok(family);
  assert.match(retentionArchiveSelectSql(family), /target\.finished_at is not null/);
});

test("buildRetentionArchivePlan skips core ledgers unless explicitly included", () => {
  const status = {
    families: [
      familyStatus("events-ledger", 20),
      familyStatus("transaction-ledger", 30),
      familyStatus("execution-attempts", 40)
    ]
  };
  const plan = buildRetentionArchivePlan(status, {
    limitRows: 10
  });

  assert.deepEqual(guardedRetentionFamilyIds, ["events-ledger", "transaction-ledger"]);
  assert.equal(plan.status, "ready");
  assert.equal(plan.estimatedArchiveRows, 40);
  assert.equal(plan.estimatedSkippedRows, 50);
  assert.equal(plan.estimatedMaxRowsThisRun, 10);
  assert.equal(plan.truncatedFamilies, 1);
  assert.deepEqual(plan.eligibleFamilies.map((family) => family.id), ["execution-attempts"]);
  assert.deepEqual(plan.skippedFamilies.map((family) => family.reason), [
    "core_ledger_requires_include_core_ledgers",
    "core_ledger_requires_include_core_ledgers"
  ]);
});

test("buildRetentionArchivePlan includes core ledgers when requested", () => {
  const status = {
    families: [
      familyStatus("events-ledger", 20),
      familyStatus("transaction-ledger", 30),
      familyStatus("execution-attempts", 40)
    ]
  };
  const plan = buildRetentionArchivePlan(status, {
    includeCoreLedgers: true,
    limitRows: 25
  });

  assert.deepEqual(plan.eligibleFamilies.map((family) => family.id), [
    "events-ledger",
    "transaction-ledger",
    "execution-attempts"
  ]);
  assert.equal(plan.estimatedArchiveRows, 90);
  assert.equal(plan.estimatedMaxRowsThisRun, 70);
  assert.equal(plan.truncatedFamilies, 2);
  assert.equal(plan.eligibleFamilies[0].archiveFile, "events-ledger.jsonl");
});

test("buildRetentionArchivePlan honors family filters and reports noop", () => {
  const status = {
    families: [
      familyStatus("agent-terminal-jobs", 0),
      familyStatus("execution-attempts", 7),
      familyStatus("workflow-lineage-relationships", 11)
    ]
  };
  const plan = buildRetentionArchivePlan(status, {
    familyIds: ["execution-attempts"],
    limitRows: defaultRetentionArchiveOptions.limitRows
  });

  assert.equal(plan.status, "ready");
  assert.deepEqual(plan.eligibleFamilies.map((family) => family.id), ["execution-attempts"]);
  assert.deepEqual(plan.skippedFamilies, [{
    id: "workflow-lineage-relationships",
    table: "platform_workflow_lineage_relationship_tombstones",
    reason: "not_selected",
    staleRows: 11
  }]);

  const noop = buildRetentionArchivePlan({ families: [familyStatus("execution-attempts", 0)] });
  assert.equal(noop.status, "noop");
  assert.equal(noop.estimatedArchiveRows, 0);
});

test("retentionArchiveRunDirectory creates a stable timestamped run path", () => {
  assert.equal(
    retentionArchiveRunDirectory("artifacts/db-retention-archive", NOW),
    join("artifacts/db-retention-archive", "2026-06-19T00-00-00-000Z")
  );
});
