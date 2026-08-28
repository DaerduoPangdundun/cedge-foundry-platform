import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildRetentionEnforcementPlan,
  defaultRetentionEnforcementOptions,
  guardedRetentionFamilyIds,
  loadRetentionArchiveAuthority,
  quoteRetentionIdentifier,
  retentionArchivedRowsDeleteSql,
  retentionArchivePreflightSql,
  retentionDeleteSql,
  retentionEnforcementCutoff,
  transactionPayloadBlobGcSql
} from "./enforce_foundry_platform_db_retention.mjs";
import { retentionWatchFamilies } from "./check_foundry_platform_db_retention.mjs";
import { retentionArchiveManifestSchema } from "./foundry_platform_db_retention_archive_contract.mjs";

const NOW = new Date("2026-06-19T00:00:00.000Z");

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

test("retentionDeleteSql deletes bounded stale rows through ctid", () => {
  const definition = retentionWatchFamilies.find((family) => family.id === "agent-terminal-jobs");
  assert.ok(definition);
  const sql = retentionDeleteSql(definition);

  assert.match(sql, /with stale_rows as/);
  assert.match(sql, /select target\.tableoid, target\.ctid/);
  assert.match(sql, /from "platform_agent_job_terminal_history" target/);
  assert.match(sql, /and target\."terminal_at" < \$1::timestamptz/);
  assert.match(sql, /order by target\."terminal_at" asc/);
  assert.match(sql, /limit \$2/);
  assert.match(sql, /delete from "platform_agent_job_terminal_history" target/);
  assert.match(sql, /target\.tableoid = stale_rows\.tableoid/);
  assert.match(sql, /target\.ctid = stale_rows\.ctid/);
});

test("retention archive SQL deletes only content-addressed archived rows", () => {
  const definition = retentionWatchFamilies.find((family) => family.id === "agent-terminal-jobs");
  assert.ok(definition);
  const deleteSql = retentionArchivedRowsDeleteSql(definition);
  const preflightSql = retentionArchivePreflightSql(definition);

  assert.match(deleteSql, /select unnest\(\$2::text\[\]\) as row_sha256/);
  assert.match(deleteSql, /candidate_rows as materialized/);
  assert.match(deleteSql, /select to_jsonb\(retention_archive_record\)/);
  assert.match(deleteSql, /from \(select target\.\*\) retention_archive_record/);
  assert.match(deleteSql, /archive\.row_sha256 = candidate\.row_sha256/);
  assert.doesNotMatch(deleteSql, /jsonb_array_elements/);
  assert.match(deleteSql, /target\.tableoid = stale_rows\.tableoid/);
  assert.match(deleteSql, /limit \$3/);
  assert.match(preflightSql, /archived_matches/);
  assert.match(preflightSql, /stale_rows as materialized/);
  assert.match(preflightSql, /archive\.row_sha256 = stale\.row_sha256/);
  assert.match(preflightSql, /"terminal_at" < \$1::timestamptz/);
});

test("retention archive hashes cannot be shadowed by a table column named target", () => {
  const definition = retentionWatchFamilies.find((family) =>
    family.id === "data-connection-writeback-terminal-proposals"
  );
  assert.ok(definition);
  for (const sql of [
    retentionArchivePreflightSql(definition),
    retentionArchivedRowsDeleteSql(definition)
  ]) {
    assert.match(sql, /from \(select target\.\*\) retention_archive_record/);
    assert.doesNotMatch(sql, /convert_to\(to_jsonb\(target\)::text/);
  }
});

test("Tool Result retention remains archive-authorized and batch bounded", () => {
  const definition = retentionWatchFamilies.find((family) => family.id === "tool-results");
  assert.ok(definition);
  const deleteSql = retentionArchivedRowsDeleteSql(definition);
  assert.match(deleteSql, /from "platform_tool_results" target/);
  assert.match(deleteSql, /target\."created_at" < \$1::timestamptz/);
  assert.match(deleteSql, /archive\.row_sha256 = candidate\.row_sha256/);
  assert.match(deleteSql, /limit \$3/);
});

test("transaction ledger enforcement hashes resolved archive rows and safe candidates", () => {
  const definition = retentionWatchFamilies.find((family) => family.id === "transaction-ledger");
  assert.ok(definition);
  const deleteSql = retentionArchivedRowsDeleteSql(definition);
  const preflightSql = retentionArchivePreflightSql(definition);
  for (const sql of [deleteSql, preflightSql]) {
    assert.match(sql, /join platform_transaction_records records/);
    assert.match(sql, /jsonb_build_object\('payload', records\.payload\)/);
    assert.match(sql, /platform_transaction_archive_candidates candidate/);
  }
  assert.match(deleteSql, /returning target\.organization_id, target\.space_id, target\.namespace, target\.payload_digest/u);
});

test("transaction payload GC deletes only exact blobs with no remaining ledger reference", () => {
  const sql = transactionPayloadBlobGcSql();
  assert.match(sql, /jsonb_to_recordset\(\$1::jsonb\)/u);
  assert.match(sql, /delete from platform_transaction_payload_blobs payloads/u);
  assert.match(sql, /payloads\.payload_digest = keys\.payload_digest/u);
  assert.match(sql, /not exists \(/u);
  assert.match(sql, /from platform_transactions transactions/u);
  assert.doesNotMatch(sql, /platform_transaction_idempotency/u);
});

test("Data Connection retention deletes whole expired generations and protects the active head", () => {
  const incomplete = retentionWatchFamilies.find((family) =>
    family.id === "data-connection-mirror-incomplete-generations"
  );
  const retired = retentionWatchFamilies.find((family) =>
    family.id === "data-connection-mirror-retired-generations"
  );
  assert.ok(incomplete);
  assert.ok(retired);

  assert.match(retentionDeleteSql(incomplete), /status in \('staging', 'sealed', 'aborted'\)/);
  for (const sql of [retentionDeleteSql(retired), retentionArchivedRowsDeleteSql(retired), retentionArchivePreflightSql(retired)]) {
    assert.match(sql, /head\.active_generation_id = target\.generation_id/);
  }
});

test("execution attempt retention SQL excludes every nonterminal attempt", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "execution-attempts");
  assert.ok(family);

  for (const sql of [
    retentionDeleteSql(family),
    retentionArchivePreflightSql(family),
    retentionArchivedRowsDeleteSql(family)
  ]) {
    assert.match(sql, /target\.finished_at is not null/);
    assert.match(sql, /target\.body is not null/);
  }
});

test("Data Connection Dataset Kernel retention protects the active-view proof chain", () => {
  const family = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-dataset-kernel-superseded-primitives"
  );
  assert.ok(family);
  for (const sql of [
    retentionDeleteSql(family),
    retentionArchivedRowsDeleteSql(family),
    retentionArchivePreflightSql(family)
  ]) {
    assert.match(sql, /payload_source_provider = 'data_connection_mirror'/);
    assert.match(sql, /active_view\.payload_dataset_id = target\.payload_dataset_id/);
    assert.match(sql, /active_view\.payload_transaction_id = target\.payload_transaction_id/);
  }
});

test("Marketplace Dataset Kernel retention protects current transaction and lineage proofs", () => {
  for (const familyId of [
    "marketplace-dataset-kernel-superseded-primitives",
    "marketplace-dataset-kernel-superseded-lineage"
  ]) {
    const family = retentionWatchFamilies.find((item) => item.id === familyId);
    assert.ok(family);
    for (const sql of [
      retentionDeleteSql(family),
      retentionArchivedRowsDeleteSql(family),
      retentionArchivePreflightSql(family)
    ]) {
      assert.match(sql, /primitive\.active_view/);
      assert.match(sql, /not exists \(/);
      assert.match(sql, /active_view\.payload_transaction_id/);
    }
  }
});

test("scoped enforcement plans are fail-closed and apply Dataset-specific windows", () => {
  const generations = familyStatus("data-connection-mirror-retired-generations", 8);
  const schemas = familyStatus("data-connection-mirror-schema-snapshots", 3);
  const blocked = buildRetentionEnforcementPlan({ families: [generations, schemas] }, {
    now: NOW,
    dataConnectionScopePolicy: {
      ...SCOPED_POLICY,
      approval: { status: "proposed" }
    }
  });
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.eligibleFamilies.length, 0);

  const ready = buildRetentionEnforcementPlan({
    families: [generations, schemas, familyStatus("agent-terminal-jobs", 5)]
  }, {
    now: NOW,
    dataConnectionScopePolicy: SCOPED_POLICY,
    dataConnectionScopeProof: LIVE_DATABASE_PROOF,
    batchSize: 2,
    maxBatches: 2
  });
  assert.equal(ready.status, "ready");
  assert.deepEqual(ready.eligibleFamilies.map((family) => family.id), [
    "data-connection-mirror-retired-generations",
    "data-connection-mirror-schema-snapshots"
  ]);
  assert.equal(ready.eligibleFamilies[0].retentionDays, 30);
  assert.equal(ready.eligibleFamilies[1].retentionDays, 365);
});

test("scoped enforcement rejects proof self-attested by the policy file", () => {
  const generations = familyStatus("data-connection-mirror-retired-generations", 8);
  const blocked = buildRetentionEnforcementPlan({ families: [generations] }, {
    now: NOW,
    dataConnectionScopePolicy: SCOPED_POLICY
  });
  assert.equal(blocked.status, "blocked");
  assert.ok(blocked.dataConnectionScope.reasons.includes("active_head_proof_required"));
  assert.ok(blocked.dataConnectionScope.reasons.includes("cascade_ownership_proof_required"));
});

test("production enforcement cannot use self-attested approval metadata", () => {
  const generations = familyStatus("data-connection-mirror-retired-generations", 8);
  const blocked = buildRetentionEnforcementPlan({ families: [generations] }, {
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

test("scoped delete SQL keeps Dataset scope parameterized", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "data-connection-mirror-retired-generations");
  assert.ok(family);
  const sql = retentionArchivedRowsDeleteSql(family, { dataConnectionScopePolicy: SCOPED_POLICY });
  assert.match(sql, /target\.organization_id = \$4/);
  assert.match(sql, /target\.target_dataset_id = \$7/);
  assert.equal(sql.includes("dataset-one"), false);
});

test("loadRetentionArchiveAuthority verifies complete SHA-256 manifest files", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-retention-authority-"));
  try {
    const cutoffAt = "2026-05-20T00:00:00.000Z";
    const record = {
      familyId: "agent-terminal-jobs",
      table: "platform_agent_job_terminal_history",
      cutoffAt,
      archivedAt: NOW.toISOString(),
      rowSha256: "a".repeat(64),
      row: { job_id: "job-1", terminal_at: "2026-05-01T00:00:00+00:00" }
    };
    const content = `${JSON.stringify(record)}\n`;
    const filePath = join(root, "agent-terminal-jobs.jsonl");
    const manifestPath = join(root, "manifest.json");
    await writeFile(filePath, content, "utf8");
    await writeFile(manifestPath, JSON.stringify({
      schema: retentionArchiveManifestSchema,
      status: "ok",
      dryRun: false,
      checkedAt: NOW.toISOString(),
      archiveRoot: root,
      plan: { includeCoreLedgers: false },
      exports: [{
        id: record.familyId,
        table: record.table,
        file: filePath,
        fileName: "agent-terminal-jobs.jsonl",
        cutoffAt,
        requestedStaleRows: 1,
        exportedRows: 1,
        bytes: Buffer.byteLength(content),
        sha256: createHash("sha256").update(content).digest("hex"),
        truncated: false,
        complete: true
      }]
    }), "utf8");

    const authority = await loadRetentionArchiveAuthority(manifestPath, {
      familyIds: [record.familyId]
    });
    assert.equal(authority.familyArchives.length, 1);
    assert.deepEqual(authority.familyArchives[0]?.rows, [record.row]);
    assert.deepEqual(authority.familyArchives[0]?.rowSha256s, [record.rowSha256]);

    await writeFile(filePath, `${content} `, "utf8");
    await assert.rejects(
      loadRetentionArchiveAuthority(manifestPath, { familyIds: [record.familyId] }),
      /size or SHA-256 verification/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("quoteRetentionIdentifier rejects unsafe names", () => {
  assert.equal(quoteRetentionIdentifier("platform_events"), "\"platform_events\"");
  assert.throws(() => quoteRetentionIdentifier("platform_events; drop table platform_events"), /Unsafe SQL identifier/);
});

test("buildRetentionEnforcementPlan skips core ledgers unless explicitly included", () => {
  const status = {
    families: [
      familyStatus("events-ledger", 20),
      familyStatus("transaction-ledger", 30),
      familyStatus("agent-terminal-jobs", 40)
    ]
  };
  const plan = buildRetentionEnforcementPlan(status, {
    batchSize: 10,
    maxBatches: 2
  });

  assert.deepEqual(guardedRetentionFamilyIds, ["events-ledger", "transaction-ledger"]);
  assert.equal(plan.status, "ready");
  assert.equal(plan.estimatedTargetRows, 40);
  assert.equal(plan.estimatedSkippedRows, 50);
  assert.deepEqual(plan.eligibleFamilies.map((family) => family.id), ["agent-terminal-jobs"]);
  assert.deepEqual(plan.skippedFamilies.map((family) => family.reason), [
    "core_ledger_requires_include_core_ledgers",
    "core_ledger_requires_include_core_ledgers"
  ]);
});

test("buildRetentionEnforcementPlan includes core ledgers when requested", () => {
  const status = {
    families: [
      familyStatus("events-ledger", 20),
      familyStatus("transaction-ledger", 30),
      familyStatus("agent-terminal-jobs", 40)
    ]
  };
  const plan = buildRetentionEnforcementPlan(status, {
    includeCoreLedgers: true,
    batchSize: 25,
    maxBatches: 1
  });

  assert.deepEqual(plan.eligibleFamilies.map((family) => family.id), [
    "events-ledger",
    "transaction-ledger",
    "agent-terminal-jobs"
  ]);
  assert.equal(plan.estimatedTargetRows, 90);
  assert.equal(plan.estimatedMaxRowsThisRun, 70);
  assert.equal(plan.eligibleFamilies[1].estimatedBatches, 2);
});

test("buildRetentionEnforcementPlan honors family filters and reports noop", () => {
  const status = {
    families: [
      familyStatus("agent-terminal-jobs", 0),
      familyStatus("execution-attempts", 7),
      familyStatus("workflow-lineage-relationships", 11)
    ]
  };
  const plan = buildRetentionEnforcementPlan(status, {
    familyIds: ["execution-attempts"],
    batchSize: defaultRetentionEnforcementOptions.batchSize,
    maxBatches: defaultRetentionEnforcementOptions.maxBatches
  });

  assert.equal(plan.status, "ready");
  assert.deepEqual(plan.eligibleFamilies.map((family) => family.id), ["execution-attempts"]);
  assert.deepEqual(plan.skippedFamilies, [{
    id: "workflow-lineage-relationships",
    table: "platform_workflow_lineage_relationship_tombstones",
    reason: "not_selected",
    staleRows: 11
  }]);

  const noop = buildRetentionEnforcementPlan({ families: [familyStatus("execution-attempts", 0)] });
  assert.equal(noop.status, "noop");
  assert.equal(noop.estimatedTargetRows, 0);
});
