import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildRetentionEnforcementPlan,
  defaultRetentionEnforcementOptions,
  enforcePostgresRetention,
  guardedRetentionFamilyIds,
  loadRetentionArchiveAuthority,
  quoteRetentionIdentifier,
  retentionArchivedRowsDeleteSql as keyedDeleteSql,
  retentionArchiveLockSql,
  retentionArchiveProjectFileLockSql,
  retentionArchiveResourceParentLockSql,
  retentionArchivePreflightSql as keyedPreflightSql,
  retentionDeleteSql,
  retentionEnforcementCutoff,
  transactionPayloadBlobGcSql
} from "./enforce_foundry_platform_db_retention.mjs";
import { retentionWatchFamilies } from "./check_foundry_platform_db_retention.mjs";
import { retentionArchiveManifestSchema } from "./foundry_platform_db_retention_archive_contract.mjs";
import { mirrorGenerationKeyColumns, retentionMirrorDependents } from "./foundry_platform_db_retention_mirror.mjs";
import { projectFileManifestRetentionId, projectFileSharedContentArchive } from "./foundry_platform_db_retention_project_files.mjs";

const NOW = new Date("2026-06-19T00:00:00.000Z");
const DATABASE_IDENTITY = {
  systemIdentifier: "7639412345678901234", databaseOid: "74802", databaseName: "retention_fixture", schemaName: "public"
};
const KEY_HEAD = ["organization_id", "space_id", "namespace"];
const TOOL_RESULT_KEYS = [...KEY_HEAD, "result_id"];
const JOB_KEYS = [...KEY_HEAD, "job_id", "terminal_at"];

function sqlOptions(definition, options) {
  const keyColumns = definition.id === "tool-results" ? TOOL_RESULT_KEYS
    : definition.id === "transaction-ledger" ? ["created_at", "transaction_seq"]
      : definition.table === "platform_dataset_kernel_primitives" ? [...KEY_HEAD, "primitive_type", "primitive_id"]
        : JOB_KEYS;
  return { schemaName: "public", keyColumns, ...options };
}

const retentionArchivedRowsDeleteSql = (definition, options) => keyedDeleteSql(definition, sqlOptions(definition, options));
const retentionArchivePreflightSql = (definition, options) => keyedPreflightSql(definition, sqlOptions(definition, options));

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

test("defaults to shorter deletion batches with the full per-family work budget", () => {
  const plan = buildRetentionEnforcementPlan({families: [familyStatus("tool-results", 120_000)]});
  assert.equal(plan.batchSize, 250);
  assert.equal(plan.maxBatches, 400);
  assert.equal(plan.eligibleFamilies[0].maxRowsThisRun, 100_000);
  assert.equal(plan.estimatedTargetRows, 120_000);
  assert.equal(plan.estimatedMaxRowsThisRun, 100_000);
});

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

  assert.match(deleteSql, /jsonb_to_recordset\(\$2::jsonb\) as archive/);
  assert.match(deleteSql, /jsonb_populate_record\(null::"public"\."platform_agent_job_terminal_history", archive\.row_key\)/);
  assert.match(deleteSql, /stale_rows as materialized/);
  assert.match(deleteSql, /select to_jsonb\(retention_archive_record\)/);
  assert.match(deleteSql, /from \(select target\.\*\) retention_archive_record/);
  assert.match(deleteSql, /archive\.row_sha256 = encode\(sha256/);
  assert.doesNotMatch(deleteSql, /jsonb_array_elements/);
  assert.match(deleteSql, /target\.tableoid = stale_rows\.tableoid/);
  assert.match(deleteSql, /limit \$3/);
  assert.match(preflightSql, /archive\.ordinal/);
  assert.match(preflightSql, /when target\.tableoid is null then 'absent'/);
  assert.match(preflightSql, /then 'protected'/);
  assert.match(preflightSql, /archive\.row_sha256 <> encode\(sha256[\s\S]*?then 'changed'/);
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
  const lockSql = retentionArchiveLockSql(definition, sqlOptions(definition));
  assert.match(lockSql, /join "public"\."platform_tool_results" target on/);
  assert.match(lockSql, /target\."organization_id" = archived_key\.key_part_1/);
  assert.match(lockSql, /target\."space_id" = archived_key\.key_part_2/);
  assert.match(lockSql, /target\."namespace" = archived_key\.key_part_3/);
  assert.match(lockSql, /target\."result_id" = archived_key\.key_part_4/);
  assert.match(lockSql, /for update of target skip locked/);
  assert.match(deleteSql, /join "public"\."platform_tool_results" target on/);
  assert.match(deleteSql, /target\."created_at" < \$1::timestamptz/);
  assert.match(deleteSql, /archive\.row_sha256 = encode\(sha256/);
  assert.match(deleteSql, /order by archive\.ordinal/);
  assert.match(deleteSql, /limit \$3/);
  for (const sql of [keyedPreflightSql(definition, sqlOptions(definition)), deleteSql, retentionDeleteSql(definition)]) {
    assert.match(sql, /and not exists \(\s*select 1 from \(\s*select distinct owner\.organization_id/);
    assert.match(sql, /jsonb_typeof\(owner\.payload #> '\{input,previousToolCalls\}'\) = 'array'/);
    assert.ok(sql.includes("owner.result_id <> call.value #>> '{resultRef,resultId}'"));
    assert.ok(sql.includes("(previous.organization_id, previous.space_id, previous.namespace, previous.result_id) ="));
    assert.ok(sql.includes("(target.organization_id, target.space_id, target.namespace, target.result_id)"));
  }
});

test("terminal resource version retention locks the current resource by the full parent key", () => {
  const definition = retentionWatchFamilies.find((family) => family.id === "resource-kernel-terminal-versions");
  const keyColumns = [...KEY_HEAD, "resource_id", "revision"];
  const sql = retentionArchiveResourceParentLockSql(definition, { schemaName: "public", keyColumns });
  assert.match(sql, /join "public"\."platform_resources" parent on parent\.organization_id = archived_key\.key_part_1/);
  assert.match(sql, /parent\.space_id = archived_key\.key_part_2/);
  assert.match(sql, /parent\.namespace = archived_key\.key_part_3/);
  assert.match(sql, /parent\.resource_id = archived_key\.key_part_4/);
  assert.match(sql, /for share of parent skip locked/);
  assert.doesNotMatch(sql, /parent\.revision/);
});

test("project file retention takes the file and publication metadata writer locks by resource scope", () => {
  const sql = retentionArchiveProjectFileLockSql();
  assert.match(sql, /hashtext\(organization_id\) as tenant_lock/);
  assert.match(sql, /hashtext\(space_id \|\| ':' \|\| namespace \|\| ':' \|\| project_id \|\| ':' \|\| resource_id \|\| ':project-resource-files'\)/);
  assert.match(sql, /hashtextextended\(concat_ws\(chr\(31\), organization_id, space_id, namespace, project_id,\s*'project-resource\/' \|\| project_id \|\| '\/' \|\| resource_id\), 0\) as metadata_lock/);
  assert.match(sql, /case when pg_try_advisory_xact_lock\(tenant_lock, resource_lock\)\s+then pg_try_advisory_xact_lock\(metadata_lock\) else false end as acquired/);
  assert.match(sql, /using \(organization_id, space_id, namespace, project_id, resource_id\)/);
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
  assert.doesNotMatch(sql, /foundry_config_draft_body_digest/u);
  assert.match(transactionPayloadBlobGcSql({ sharedDraftVersionBodies: true }),
    /versions\.foundry_config_draft_body_digest\) =\s*\(payloads\.organization_id, payloads\.space_id, payloads\.namespace, payloads\.payload_digest\)/u);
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
  for (const family of [incomplete, retired]) {
    const archivedDelete = retentionArchivedRowsDeleteSql(family);
    for (const sql of [retentionDeleteSql(family), archivedDelete, retentionArchivePreflightSql(family)]) {
      assert.match(sql, /view_proof\.payload_transaction_id = target\.run_id/u);
      assert.match(sql, /projection_head\.dataset_transaction_id\) =\s+\(target\.organization_id, target\.space_id, target\.namespace,\s+target\.target_dataset_id, target\.run_id\)/u);
      if (family === retired) {
        assert.match(sql, /head\.active_generation_id = target\.generation_id/u);
        assert.match(sql, /active_row\.latest_event_id = source_event\.event_id/u);
        assert.match(sql, /active_head\.active_generation_id, source_event\.row_id/u);
      }
    }
    assert.match(archivedDelete, /delete from "public"\."platform_data_connection_mirror_generations" target/u);
    if (family === incomplete) {
      assert.match(archivedDelete, /from deleted_generations\s+join.*mirror_generation_events/u);
      assert.match(archivedDelete, /delete from "public"\.platform_dataset_kernel_primitives proof/u);
      assert.match(archivedDelete, /update platform_record_summary summary/u);
    } else {
      assert.doesNotMatch(archivedDelete, /delete from .*platform_dataset_kernel_primitives|update platform_record_summary summary/u);
    }
  }
});

test("orphan mirror reference retention preserves current views and live generations", () => {
  const proofs = retentionWatchFamilies.find(family => family.id === "data-connection-dataset-kernel-superseded-primitives");
  assert.ok(proofs);
  const sql = retentionArchivedRowsDeleteSql(proofs);
  assert.match(sql, /events\.event_id = target\.payload #>> '\{dataConnectionRowEventReference,eventId\}'/u);
  assert.match(sql, /active_view\.payload_transaction_id = target\.payload_transaction_id/u);
  assert.match(sql, /projection_head\.dataset_transaction_id\) =\s+\(target\.organization_id, target\.space_id, target\.namespace,\s+target\.payload_dataset_id, target\.payload_transaction_id\)/u);
  assert.match(sql, /active_row\.latest_event_id = target\.payload #>> '\{dataConnectionRowEventReference,eventId\}'/u);
  assert.match(sql, /generation\.status in \('staging', 'sealed', 'published'\)/u);
  assert.match(sql, /update platform_record_summary summary/u);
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
  assert.doesNotMatch(family.predicate, /platform_transactions retained/);
  for (const sql of [
    retentionDeleteSql(family),
    retentionArchivedRowsDeleteSql(family),
    retentionArchivePreflightSql(family)
  ]) {
    assert.match(sql, /payload_source_provider = 'data_connection_mirror'/);
    assert.match(sql, /active_view\.payload_dataset_id = target\.payload_dataset_id/);
    assert.match(sql, /active_view\.payload_transaction_id = target\.payload_transaction_id/);
    assert.match(sql, /not exists \(\s*select 1 from platform_transactions retained/);
    assert.match(sql, /\(retained\.organization_id, retained\.space_id, retained\.namespace\) =\s*\(target\.organization_id, target\.space_id, target\.namespace\)/);
    assert.match(sql, /retained\.area = 'dataset-kernel' and retained\.stream = 'write-projections'/);
    assert.match(sql, /retained\.transaction_id = 'dataset-kernel:data_connection_mirror:' \|\| target\.payload_transaction_id/);
    assert.doesNotMatch(sql, /marketplace_installation/);
  }
});

test("Marketplace enforcement requires scoped, ready successor proofs without hiding archive candidates", () => {
  for (const familyId of [
    "marketplace-dataset-kernel-superseded-primitives",
    "marketplace-dataset-kernel-superseded-lineage"
  ]) {
    const family = retentionWatchFamilies.find((item) => item.id === familyId);
    assert.ok(family);
    assert.doesNotMatch(family.predicate, /successor\.projection_status|platform_transaction_records/);
    for (const sql of [
      retentionDeleteSql(family),
      retentionArchivedRowsDeleteSql(family),
      retentionArchivePreflightSql(family)
    ]) {
      assert.match(sql, /primitive\.active_view/);
      assert.match(sql, /not exists \(/);
      assert.match(sql, /active_view\.payload_transaction_id/);
      assert.match(sql, /successor\.projection_status = 'ready'/);
      assert.match(sql, /successor\.provider = 'marketplace_installation'/);
      assert.match(sql, /successor\.dataset_scope = public\.platform_dataset_kernel_dataset_scope/);
      assert.match(sql, /successor\.created_at > greatest\(target\.created_at, target\.updated_at\)/);
      assert.match(sql, /ledger\.transaction_seq, ledger\.transaction_id, ledger\.created_at/);
      assert.match(sql, /'projectionStatus', 'ready', 'dataset', successor\.dataset, 'rowEventCount', successor\.row_event_count/);
      assert.match(sql, /current_tx\.payload_transaction_id = successor\.dataset_transaction_id/);
      assert.match(sql, /current_view\.payload_transaction_id = successor\.dataset_transaction_id/);
      assert.match(sql, /'status', 'committed'/);
      assert.match(sql, /current_lineage\.primitive_id = ledger\.payload #>> '\{lineage,recordId\}'/);
      assert.match(sql, /successor\.row_event_count = \(\s*select count\(\*\)/);
      for (const alias of ["successor", "ledger", "current_view", "current_tx", "current_lineage", "event_proof", "retained"]) {
        assert.ok(sql.includes("(" + alias + ".organization_id, " + alias + ".space_id, " + alias + ".namespace)"));
      }
      if (familyId.endsWith("lineage")) {
        assert.match(sql, /projection\(dataset\)\s*where not exists/);
        assert.match(sql, /successor\.dataset = projection\.dataset/);
        assert.match(sql, /retained\.transaction_id = 'dataset-kernel:marketplace_installation:' \|\| \(source_ref\.source ->> 'runId'\)/);
        assert.match(sql, /upstream_head\.dataset_transaction_id = source_ref\.source ->> 'runId'/);
      } else {
        assert.match(sql, /retained\.transaction_id = 'dataset-kernel:marketplace_installation:' \|\| target\.payload_transaction_id/);
      }
    }
  }
});

test("Marketplace proof deletions adjust only the same scoped summary by actual returned rows", () => {
  for (const family of retentionWatchFamilies.filter((item) => item.id.startsWith("marketplace-dataset-kernel-"))) {
    const lock = retentionArchiveLockSql(family, sqlOptions(family));
    assert.match(lock, /locked_head\.dataset_scope = public\.platform_dataset_kernel_dataset_scope\(scope\.dataset\)/);
    assert.match(lock, /for update of target skip locked\s+for share of locked_head$/);
    if (family.id.endsWith("lineage")) assert.match(lock, /target\.payload -> 'downstream'/);
    assert.doesNotMatch(retentionArchivePreflightSql(family), /update platform_record_summary/);
    for (const sql of [retentionDeleteSql(family), retentionArchivedRowsDeleteSql(family)]) {
      assert.match(sql, /returning target\.organization_id, target\.space_id, target\.namespace, target\.primitive_type, target\.primitive_id/);
      assert.match(sql, /from deleted_proofs\s+group by organization_id, space_id, namespace, primitive_type/);
      assert.match(sql, /update platform_record_summary summary\s+set records = greatest\(0, summary\.records - removed\.total\)/);
      assert.match(sql, /summary\.area = 'dataset-kernel'/);
      assert.match(sql, /select primitive_id from deleted_proofs$/);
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

test("enforcement dry runs count stale rows under the approved Dataset scope and cutoff", async () => {
  const family = familyStatus("data-connection-mirror-retired-generations", 0);
  for (const { days, scopedRows, globalRows } of [
    { days: 7, scopedRows: 2, globalRows: 0 },
    { days: 90, scopedRows: 0, globalRows: 1 }
  ]) {
    const probes = [];
    const client = {
      async query(sql, values) {
        if (sql.startsWith("with watched(table_name)")) {
          return { rows: [{ table_name: family.table, present: true }] };
        }
        if (sql.includes("as stale_exists, stale_rows")) {
          probes.push({ sql, values });
          const count = values.length > 1 ? scopedRows : globalRows;
          return { rows: [{ stale_rows: String(count), stale_exists: count > 0 }] };
        }
        assert.match(sql, /^(begin transaction read only$|commit$|rollback$|savepoint |release savepoint |select set_config\()/u);
        return { rows: [] };
      }
    };
    const result = await enforcePostgresRetention(client, {
      now: NOW,
      familyIds: [family.id],
      dataConnectionScopePolicy: { ...SCOPED_POLICY, generationRetentionDays: days },
      dataConnectionScopeProof: LIVE_DATABASE_PROOF
    });
    assert.equal(result.status, scopedRows ? "planned" : "noop");
    assert.equal(result.plan.estimatedTargetRows, scopedRows);
    assert.equal(result.before.staleRows, scopedRows);
    assert.equal(probes.length, 1);
    assert.match(probes[0].sql, /target\.organization_id = \$2/);
    assert.match(probes[0].sql, /target\.target_dataset_id = \$5/);
    assert.deepEqual(probes[0].values, [
      retentionEnforcementCutoff(NOW, days).toISOString(),
      "org-one", "space-one", "namespace-one", "dataset-one", "source-one"
    ]);
  }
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

async function retentionArchiveFixture(t) {
  const root = await mkdtemp(join(tmpdir(), "foundry-retention-authority-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const rowJson = '{"job_id": "job-1", "attempts": 9007199254740993}';
  const record = {
    familyId: "agent-terminal-jobs",
    table: "platform_agent_job_terminal_history",
    cutoffAt: "2026-05-20T00:00:00.000Z",
    archivedAt: NOW.toISOString(),
    rowSha256: createHash("sha256").update(rowJson, "utf8").digest("hex")
  };
  const content = `${JSON.stringify(record).slice(0, -1)},"row":${rowJson}}\n`;
  const filePath = join(root, "agent-terminal-jobs.jsonl");
  const manifestPath = join(root, "manifest.json");
  async function writeArchive(body, fields = {}, rowCount = 1) {
    await writeFile(filePath, body, "utf8");
    await writeFile(manifestPath, JSON.stringify({
      schema: retentionArchiveManifestSchema,
      rowEncoding: "postgres-jsonb-text-utf8",
      databaseIdentity: DATABASE_IDENTITY,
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
        cutoffAt: record.cutoffAt,
        keyColumns: ["job_id", "attempts"],
        requestedStaleRows: rowCount,
        exportedRows: rowCount,
        bytes: Buffer.byteLength(body),
        sha256: createHash("sha256").update(body, "utf8").digest("hex"),
        truncated: false,
        complete: true
      }],
      ...fields
    }), "utf8");
  }
  return { root, content, filePath, manifestPath, record, rowJson, writeArchive };
}

test("loadRetentionArchiveAuthority verifies file SHA-256 and exact PostgreSQL row SHA-256", async (t) => {
  const { content, filePath, manifestPath, record, writeArchive } = await retentionArchiveFixture(t);
  const load = () => loadRetentionArchiveAuthority(manifestPath, { familyIds: [record.familyId] });
  await writeArchive(content);
  const authority = await load();
  assert.equal(authority.familyArchives.length, 1);
  assert.equal(Object.hasOwn(authority.familyArchives[0], "rows"), false);
  assert.deepEqual(authority.familyArchives[0]?.rowSha256s, [record.rowSha256]);
  assert.deepEqual(authority.databaseIdentity, DATABASE_IDENTITY);
  assert.deepEqual(authority.familyArchives[0].archivedKeys, [{ ordinal: 0,
    row_key: { job_id: "job-1", attempts: "9007199254740993" }, row_sha256: record.rowSha256 }]);

  await writeFile(filePath, `${content} `, "utf8");
  await assert.rejects(load, /size or SHA-256 verification/u);

  await writeArchive(content.replace("9007199254740993", "9007199254740992"));
  await assert.rejects(load, /row SHA-256 mismatch/u);
});

test("project file pruning requires complete sealed content in the same resource scope", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "foundry-retention-file-contents-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const manifestPath = join(root, "manifest.json");
  const family = retentionWatchFamilies.find(({ id }) => id === projectFileManifestRetentionId);
  const cutoffAt = retentionEnforcementCutoff(NOW, family.retentionDays).toISOString();
  const scope = {
    organization_id: "org", space_id: "space", namespace: "ns", project_id: "project", resource_id: "resource"
  };
  const bytes = Buffer.from([0, 255, 32]);
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  const sha256 = hash(bytes);
  const sharedRow = { ...scope, sha256, content: `\\x${bytes.toString("hex")}` };
  const fileRows = ["first", "second"].map((file_id) => ({
    ...scope, transaction_id: "commit", transaction_committed_at: "2025-01-01T00:00:00Z", file_id,
    storage_kind: "postgres-bytea", blob_metadata: {}, size_bytes: bytes.length, sha256,
    shared_content_sha256: sha256
  }));
  const keyColumns = [...Object.keys(scope), "transaction_id", "transaction_committed_at", "file_id"];
  const shared = projectFileSharedContentArchive;

  async function writeExport(table, fileName, rows) {
    const body = rows.map((row) => {
      const rowJson = JSON.stringify(row);
      return JSON.stringify({ familyId: family.id, table, cutoffAt, rowSha256: hash(rowJson), row });
    }).join("\n") + "\n";
    await writeFile(join(root, fileName), body);
    return { table, fileName, exportedRows: rows.length, bytes: Buffer.byteLength(body), sha256: hash(body) };
  }

  async function writeAuthority(manifests, sharedRows) {
    const files = await writeExport(family.table, `${family.id}.jsonl`, manifests);
    const dependent = sharedRows && await writeExport(shared.table, `${family.id}.${shared.kind}.jsonl`, sharedRows);
    await writeFile(manifestPath, JSON.stringify({
      schema: retentionArchiveManifestSchema, rowEncoding: "postgres-jsonb-text-utf8",
      databaseIdentity: DATABASE_IDENTITY, status: "ok", dryRun: false, checkedAt: NOW.toISOString(),
      exports: [{
        ...files, id: family.id, cutoffAt, keyColumns, requestedStaleRows: manifests.length, complete: true,
        ...(dependent ? { dependentExports: [{ ...dependent, kind: shared.kind, keyColumns: shared.keyColumns }] } : {})
      }]
    }));
  }

  const load = async () => (await loadRetentionArchiveAuthority(manifestPath)).familyArchives[0];
  await writeAuthority(fileRows, [sharedRow]);
  assert.equal((await load()).sharedFileContentProof, true);

  await writeAuthority(fileRows);
  await assert.rejects(load, /lacks complete scoped shared file content evidence/u);

  // Matching digests outside the originating resource cannot authorize deletion.
  await writeAuthority(fileRows, [{ ...sharedRow, resource_id: "other" }]);
  await assert.rejects(load, /differs from the scoped manifest reference/u);

  await writeAuthority(fileRows, [{ ...sharedRow, content: "\\x01ff20" }]);
  await assert.rejects(load, /SHA-?256|seal/iu);

  const { shared_content_sha256: _sharedDigest, ...legacyRow } = fileRows[0];
  await writeAuthority([{ ...legacyRow, blob_metadata: { inlineContentBase64: bytes.toString("base64") } }]);
  assert.equal((await load()).sharedFileContentProof, false);
});

test("Mirror retention requires verified dependents belonging to the exported generations", async (t) => {
  const { root, content, manifestPath, writeArchive } = await retentionArchiveFixture(t);
  const id = "data-connection-mirror-incomplete-generations";
  const cutoffAt = NOW.toISOString();
  const parentKey = { organization_id: "org", space_id: "space", namespace: "ns", mirror_id: "mirror", generation_id: "gen" };
  const sha = value => createHash("sha256").update(value, "utf8").digest("hex");
  const writeImage = async (fileName, table, row) => {
    const rowJson = JSON.stringify(row);
    const envelope = JSON.stringify({ familyId: id, table, cutoffAt, archivedAt: cutoffAt, rowSha256: sha(rowJson) });
    const jsonl = row ? `${envelope.slice(0, -1)},"row":${rowJson}}\n` : "";
    await writeFile(join(root, fileName), jsonl, "utf8");
    return { table, fileName, bytes: Buffer.byteLength(jsonl), sha256: sha(jsonl), exportedRows: row ? 1 : 0 };
  };
  const entry = {
    id, cutoffAt, keyColumns: mirrorGenerationKeyColumns, requestedStaleRows: 1, complete: true,
    ...await writeImage(`${id}.jsonl`, "platform_data_connection_mirror_generations", parentKey)
  };
  const load = () => loadRetentionArchiveAuthority(manifestPath);
  await writeArchive(content, { exports: [entry] });
  await assert.rejects(load, /lacks its complete Mirror dependent exports/u);

  const writeDependent = async (dependent, row) => ({
    kind: dependent.kind, keyColumns: [...mirrorGenerationKeyColumns, dependent.idColumn],
    ...await writeImage(`${id}.${dependent.kind}.jsonl`, dependent.table, row)
  });
  const [rows, events] = retentionMirrorDependents;
  entry.dependentExports = [await writeDependent(rows, { ...parentKey, row_id: "row-a" }), await writeDependent(events, null)];
  await writeArchive(content, { exports: [entry] });
  const archive = (await load()).familyArchives[0];
  assert.match(archive.mirrorDependents.get("rows").get(0), /^1:[a-f0-9]{64}$/u);
  assert.equal(archive.mirrorDependents.get("events").size, 0);
  await writeFile(join(root, entry.dependentExports[1].fileName), "\n", "utf8");
  await assert.rejects(load, /failed file size or SHA-256 verification/u);

  entry.dependentExports = [
    await writeDependent(rows, { ...parentKey, generation_id: "outside", row_id: "row-b" }),
    await writeDependent(events, null)
  ];
  await writeArchive(content, { exports: [entry] });
  await assert.rejects(load, /outside the archived parent keys/u);
});

test("loadRetentionArchiveAuthority streams wide records with UTF-8 split across chunks", async (t) => {
  const { content, manifestPath, record, writeArchive } = await retentionArchiveFixture(t);
  const prefix = `${JSON.stringify(record).slice(0, -1)},"row":`;
  const rowStart = '{"wide": "';
  // createReadStream reads 64 KiB chunks. Put the first UTF-8 byte at the end of a chunk.
  const splitOffset = 64 * 1024 - 1;
  const padding = "x".repeat(splitOffset - Buffer.byteLength(prefix + rowStart));
  const rowJson = `${rowStart}${padding}归${"y".repeat(2_500_000)}", "n": 9007199254740993}`;
  const keyedRowJson = `${rowJson.slice(0, -1)}, "job_id": "job-2", "attempts": 9007199254740994}`;
  const rowSha256 = createHash("sha256").update(keyedRowJson, "utf8").digest("hex");
  const widePrefix = `${JSON.stringify({ ...record, rowSha256 }).slice(0, -1)},"row":`;
  const data = Buffer.from(`${widePrefix}${keyedRowJson}}\r\n${content.trimEnd()}`, "utf8");
  assert.equal(data[splitOffset], Buffer.from("归")[0]);
  await writeArchive(data, {}, 2);

  const authority = await loadRetentionArchiveAuthority(manifestPath);
  assert.deepEqual(authority.familyArchives[0].rowSha256s, [rowSha256, record.rowSha256]);

  data[splitOffset] = 0xff;
  await writeArchive(data, {}, 2);
  await assert.rejects(loadRetentionArchiveAuthority(manifestPath), { code: "ERR_ENCODING_INVALID_ENCODED_DATA" });
});

test("loadRetentionArchiveAuthority requires database identity and rejects conflicting images of the same key", async (t) => {
  const { content, manifestPath, record, rowJson, writeArchive } = await retentionArchiveFixture(t);
  await writeArchive(content, { databaseIdentity: undefined });
  await assert.rejects(loadRetentionArchiveAuthority(manifestPath), /database identity/);

  const changedRow = `${rowJson.slice(0, -1)}, "other_column": 2}`;
  const sha256 = createHash("sha256").update(changedRow, "utf8").digest("hex");
  const changedEnvelope = JSON.stringify({ ...record, rowSha256: sha256 });
  await writeArchive(`${content}${changedEnvelope.slice(0,-1)},"row":${changedRow}}\n`, {}, 2);
  await assert.rejects(loadRetentionArchiveAuthority(manifestPath), /duplicate primary key/);
});

test("loadRetentionArchiveAuthority resolves archived files relative to a relocated manifest", async (t) => {
  const { root, manifestPath, filePath, content, writeArchive } = await retentionArchiveFixture(t);
  await writeArchive(content);
  const relocated = join(root, "relocated");
  await mkdir(relocated);
  await rename(manifestPath, join(relocated, "manifest.json"));
  await rename(filePath, join(relocated, "agent-terminal-jobs.jsonl"));
  const loaded = await loadRetentionArchiveAuthority(join(relocated, "manifest.json"));
  assert.equal(loaded.familyArchives[0].filePath, join(relocated, "agent-terminal-jobs.jsonl"));
});

test("enforcement resumes the same manifest through absent, protected, and unrelated stale rows", async (t) => {
  const { content, manifestPath, record, writeArchive } = await retentionArchiveFixture(t);
  const rowJson = '{"job_id": "job-2", "attempts": 9007199254740994}';
  const rowSha256 = createHash("sha256").update(rowJson, "utf8").digest("hex");
  const envelope = JSON.stringify({ ...record, rowSha256 });
  await writeArchive(`${content}${envelope.slice(0, -1)},"row":${rowJson}}\n`, {}, 2);
  const rows = new Map([["job-1", "eligible"], ["job-2", "protected"], ["outside-archive", "eligible"]]);
  const client = {
    async query(sql, args) {
      if (sql.includes("pg_control_system()")) return { rows: [{
        system_identifier: DATABASE_IDENTITY.systemIdentifier, database_oid: DATABASE_IDENTITY.databaseOid,
        database_name: DATABASE_IDENTITY.databaseName, schema_name: DATABASE_IDENTITY.schemaName
      }] };
      if (sql.includes("idx.indisprimary")) return { rows: [{ table_name: record.table, key_columns: ["job_id", "attempts"] }] };
      if (sql.includes("with watched(table_name)")) {
        assert.deepEqual(args[0], [record.table]);
        return { rows: [{ table_name: record.table, present: true }] };
      }
      if (sql.includes("stale_exists")) return { rows: [{ stale_rows: rows.size, stale_exists: true }] };
      if (sql.includes("case when target.tableoid is null")) return { rows: JSON.parse(args[1]).map((key) => ({
        ordinal: key.ordinal, state: rows.get(key.row_key.job_id) ?? "absent"
      })) };
      if (sql.includes("for update of target skip locked")) return { rows: JSON.parse(args[0]).map((key) => ({ ordinal: key.ordinal })) };
      if (sql.includes(`delete from "public"."${record.table}"`)) {
        const keys = JSON.parse(args[1]);
        for (const key of keys) {
          assert.equal(rows.get(key.row_key.job_id), "eligible");
          rows.delete(key.row_key.job_id);
        }
        return { rows: [], rowCount: keys.length };
      }
      assert.match(sql, /^(begin|commit|set local|savepoint |select set_config\(|release savepoint )/u);
      return { rows: [] };
    }
  };
  const apply = () => enforcePostgresRetention(client, { dryRun: false, archiveManifestPath: manifestPath,
    familyIds: [record.familyId], batchSize: 1, maxBatches: 1 });
  const initial = await apply();
  assert.equal(initial.status, "partial");
  assert.equal(initial.deletedRows, 1);
  assert.equal(initial.deletions[0].protectedRows, 1);
  rows.set("job-2", "eligible");
  const resumed = await apply();
  assert.equal(resumed.status, "ok");
  assert.equal(resumed.deletions[0].absentBefore, 1);
  assert.equal(resumed.deletedRows, 1);
  assert.deepEqual([...rows.keys()], ["outside-archive"]);
  assert.equal((await apply()).status, "noop");
});

test("loadRetentionArchiveAuthority requires a fresh export for legacy manifests", async (t) => {
  const { manifestPath, record, rowJson, writeArchive } = await retentionArchiveFixture(t);
  const legacyContent = `${JSON.stringify({ ...record, row: JSON.parse(rowJson) })}\n`;
  await writeArchive(legacyContent, { rowEncoding: undefined });
  await assert.rejects(loadRetentionArchiveAuthority(manifestPath), /[Rr]e-export/u);
});

test("Data Connection archive authority requires an exact project and rejects legacy omissions", async (t) => {
  const { manifestPath, writeArchive } = await retentionArchiveFixture(t);
  const { approval, ...scope } = SCOPED_POLICY;
  const writeScope = (projectId) => writeArchive("", {
    status: "noop",
    exports: [],
    dataConnectionScope: { ...scope, approvalId: approval.approvalId, projectId }
  });
  const queries = [];
  const client = {
    async query(sql) {
      queries.push(sql);
      assert.match(sql, /pg_control_system\(\)/u);
      return { rows: [{
        system_identifier: DATABASE_IDENTITY.systemIdentifier, database_oid: DATABASE_IDENTITY.databaseOid,
        database_name: DATABASE_IDENTITY.databaseName, schema_name: DATABASE_IDENTITY.schemaName
      }] };
    }
  };
  const apply = (projectId) => enforcePostgresRetention(client, {
    dryRun: false,
    archiveManifestPath: manifestPath,
    dataConnectionScopePolicy: { ...SCOPED_POLICY, projectId },
    dataConnectionScopeProof: LIVE_DATABASE_PROOF,
    requireDataConnectionApprovalRecord: true,
    dataConnectionScopeApprovalVerification: { verified: true, approvalId: approval.approvalId }
  });
  await writeScope("project-a");
  await assert.rejects(apply("project-b"), /does not match the archive manifest authority/u);
  await assert.rejects(apply(null), /does not match the archive manifest authority/u);
  assert.deepEqual(queries, []);
  assert.equal((await apply("project-a")).status, "noop");

  await writeScope(null);
  await assert.rejects(apply("project-a"), /does not match the archive manifest authority/u);
  assert.equal((await apply(null)).status, "noop");

  await writeScope(undefined);
  await assert.rejects(loadRetentionArchiveAuthority(manifestPath), /projectId.*Re-export/u);
  await assert.rejects(apply(null), /projectId.*Re-export/u);
  assert.equal(queries.length, 2);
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

  assert.deepEqual(guardedRetentionFamilyIds, ["events-ledger", "agent-unused-session-detail", "transaction-ledger"]);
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

test("a verified archive cannot bypass the scoped projection migration", () => {
  const family = {
    ...familyStatus("transaction-ledger", 1), archiveVerified: true,
    missingRequiredMigration: "40_base_database_storage_and_queries_public_v1.sql"
  };
  const plan = buildRetentionEnforcementPlan({ families: [family] }, {
    familyIds: [family.id], includeCoreLedgers: true
  });
  assert.equal(plan.status, "blocked");
  assert.equal(plan.eligibleFamilies.length, 0);
  assert.equal(plan.skippedFamilies[0].reason, "missing_required_migration");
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

test("a missing selected table blocks enforcement even when another family has eligible rows", () => {
  const missing = { ...familyStatus("execution-attempts", 0), present: false };
  const existing = familyStatus("agent-terminal-jobs", 2);
  const status = { families: [missing, existing] };
  const blocked = buildRetentionEnforcementPlan(status, { familyIds: [missing.id, existing.id] });

  assert.equal(blocked.status, "blocked");
  assert.deepEqual(blocked.skippedFamilies, [{ id: missing.id, table: missing.table, reason: "missing_table", staleRows: 0 }]);
  assert.equal(buildRetentionEnforcementPlan(status, { familyIds: [existing.id] }).status, "ready");
});
