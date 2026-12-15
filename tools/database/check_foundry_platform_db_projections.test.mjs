import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { verifyHistoricalMirrorReplay } from "./check_foundry_platform_db_mirror_history.mjs";

import {
  defaultProjectionHealthThresholds,
  normalizeProjectionHealthRow,
  parseProjectionHealthStatusArgs,
  projectionHealthTablePresenceSummary,
  readPostgresProjectionHealthStatus,
  summarizeDatasetKernelProjectionIntegrity,
  summarizeProjectionHealth,
  verifyDatasetKernelMirrorReplay
} from "./check_foundry_platform_db_projections.mjs";
import { loadBaselineSourceSql } from "./check_foundry_platform_db_schema.mjs";

const NOW = new Date("2026-06-20T00:00:00.000Z");

test("parseProjectionHealthStatusArgs defaults to platform tenant diagnostics", () => {
  const options = parseProjectionHealthStatusArgs([]);

  assert.equal(options.strict, false);
  assert.equal(options.verifyMirrorReplay, false);
  assert.equal(options.organizationId, "platform");
  assert.equal(options.spaceId, "platform-default");
  assert.equal(options.namespace, undefined);
  assert.equal(options.limit, 50);
  assert.deepEqual(options.thresholds, defaultProjectionHealthThresholds);
});

test("parseProjectionHealthStatusArgs accepts tenant, namespace, limit, and thresholds", () => {
  const options = parseProjectionHealthStatusArgs([
    "--strict",
    "--verify-mirror-replay",
    "--organization-id",
    "org-a",
    "--space-id",
    "space-a",
    "--namespace",
    "foundry-prod",
    "--limit",
    "25",
    "--warn-pending-transactions",
    "5",
    "--critical-pending-transactions",
    "5000",
    "--warn-stale-leases",
    "2",
    "--critical-stale-leases",
    "20"
  ]);

  assert.equal(options.strict, true);
  assert.equal(options.verifyMirrorReplay, true);
  assert.equal(options.organizationId, "org-a");
  assert.equal(options.spaceId, "space-a");
  assert.equal(options.namespace, "foundry-prod");
  assert.equal(options.limit, 25);
  assert.deepEqual(options.thresholds, {
    warnPendingTransactions: 5,
    criticalPendingTransactions: 5000,
    warnStaleLeaseCount: 2,
    criticalStaleLeaseCount: 20
  });
});

test("historical replay covers superseded scopes and checks the inline envelope", async () => {
  const options = { organizationId: "org", spaceId: "space" };
  const queries = [];
  const client = {
    async query(sql, args) {
      queries.push(args);
      assert.match(sql, /not exists \([\s\S]*h\.dataset_scope = public\.platform_dataset_kernel_dataset_scope/u);
      assert.match(sql, /h\.dataset_transaction_id/u);
      assert.equal(sql.match(/\bproof\.payload\b/gu)?.length, 1);
      assert.match(sql, /jsonb_extract_path\(proof\.payload, variadic array\[\]::text\[\]\) as body\s+offset 0/u);
      assert.deepEqual(args.slice(0, 3), ["org", "space", null]);
      if (queries.length === 1) {
        assert.match(sql, /with events as materialized/u);
        assert.match(sql, /inline_ok is not true/u);
        return { rows: [{ total: "1007", refs: "1001", inline_events: "2", invalid_inline: "1" }] };
      }
      assert.match(sql, /order by proof\.namespace, proof\.primitive_id limit \$6/u);
      if (queries.length === 2) return { rows: Array.from({ length: 1000 }, (_, n) => ({ namespace: "one", primitive_id: String(n) })) };
      return { rows: [{ namespace: "two", primitive_id: "000" }] };
    }
  };
  const result = await verifyHistoricalMirrorReplay(client, options, async rows => rows.filter(r => r.namespace === "one"));
  assert.deepEqual(queries[2].slice(3), ["one", "999", 1000]);
  assert.deepEqual(result, { allMirrorEvents: 1007, historicalInlineEvents: 2, invalidInlineEvents: 1,
    checkedReferences: 1001, readableReferences: 1000, unresolvedReferences: 1 });
});

test("historical scans fail if a page vanishes or hydration invents rows", async () => {
  const totals = { total: "1", refs: "1", inline_events: "0", invalid_inline: "0" };
  const page = rows => ({ query: async (_sql, args) => ({ rows: args.length === 3 ? [totals] : rows }) });
  await assert.rejects(verifyHistoricalMirrorReplay(page([]), {}, async () => []), /ended before/u);
  await assert.rejects(verifyHistoricalMirrorReplay(page([{}]), {}, async () => [{}, {}]), /excess/u);
});

test("runtime Mirror replay checks the complete scoped proof set in key order", async () => {
  const options = { organizationId: "org-a", spaceId: "space-a", namespace: "foundry" };
  const firstPage = Array.from({ length: 1000 }, (_, index) => ({
    namespace: "foundry",
    projection_status: index === 0 ? "blocked" : "ready",
    primitive_id: `proof-${String(index).padStart(4, "0")}`
  }));
  const nextPage = [{ namespace: "foundry", primitive_id: "proof-1000", projection_status: "blocked" }];
  const queries = [];
  const client = {
    async query(sql, params) {
      assert.match(sql, /order by proof\.namespace, proof\.primitive_id/u);
      assert.match(sql, /\(proof\.namespace, proof\.primitive_id\) > \(\$4, \$5::text\)/u);
      queries.push(params);
      return { rows: queries.length === 1 ? firstPage : nextPage };
    }
  };
  const replay = await verifyDatasetKernelMirrorReplay(client, options, async (rows, scope) => {
    assert.deepEqual(scope, options);
    return rows.filter(({ primitive_id }) => primitive_id !== "proof-0000");
  });
  assert.deepEqual(queries, [
    ["org-a", "space-a", "foundry", null, null, 1000],
    ["org-a", "space-a", "foundry", "foundry", "proof-0999", 1000]
  ]);
  assert.deepEqual(replay, {
    checkedReferences: 1001, readableReferences: 1000, unresolvedReferences: 1,
    byProjectionStatus: {
      ready: { checkedReferences: 999, readableReferences: 999, unresolvedReferences: 0 },
      blocked: { checkedReferences: 2, readableReferences: 1, unresolvedReferences: 1 }
    }
  });
});

test("runtime Mirror replay refuses unclassified or excess proof records", async () => {
  const client = status => ({ query: async () => ({ rows: [{ projection_status: status }] }) });
  await assert.rejects(verifyDatasetKernelMirrorReplay(client("other"), {}, async () => []), /Unexpected/);
  await assert.rejects(verifyDatasetKernelMirrorReplay(client("ready"), {}, async () => [{}, {}]), /excess/);
});

test("normalizeProjectionHealthRow classifies ready, lagging, leased, and stale projections", () => {
  const ready = normalizeProjectionHealthRow({
    organization_id: "platform",
    space_id: "platform-default",
    namespace: "foundry",
    area: "objects",
    projection_id: "object-index",
    stream: "objects",
    checkpoint_seq: 4,
    latest_transaction_seq: 4
  }, NOW.toISOString());
  const lagging = normalizeProjectionHealthRow({
    ...rowKey("lineage", "workflow-lineage", "lineage"),
    checkpoint_seq: 4,
    latest_transaction_seq: 7
  }, NOW.toISOString());
  const leased = normalizeProjectionHealthRow({
    ...rowKey("search", "global-search", "search"),
    checkpoint_seq: 3,
    latest_transaction_seq: 3,
    worker_id: "worker-a",
    claimed_at: "2026-06-19T23:59:00.000Z",
    lease_until: "2026-06-20T00:10:00.000Z"
  }, NOW.toISOString());
  const stale = normalizeProjectionHealthRow({
    ...rowKey("resources", "resource-summary", "resources"),
    checkpoint_seq: 2,
    latest_transaction_seq: 2,
    worker_id: "worker-b",
    claimed_at: "2026-06-19T22:00:00.000Z",
    lease_until: "2026-06-19T23:00:00.000Z"
  }, NOW.toISOString());

  assert.equal(ready.status, "ready");
  assert.equal(lagging.status, "lagging");
  assert.deepEqual(lagging.diagnostics, ["projection is 3 transaction(s) behind stream lineage"]);
  assert.equal(leased.status, "leased");
  assert.equal(leased.lease.status, "active");
  assert.equal(stale.status, "stale_lease");
  assert.equal(stale.lease.status, "expired");
  assert.match(stale.diagnostics[0], /expired at 2026-06-19T23:00:00.000Z/);
});

test("summarizeProjectionHealth turns lag and stale leases into attention or critical status", () => {
  const projections = [
    { status: "ready", pendingTransactions: 0 },
    { status: "lagging", pendingTransactions: 6 },
    { status: "stale_lease", pendingTransactions: 0, lease: { status: "expired" } }
  ];
  const summary = summarizeProjectionHealth(projections, {
    thresholds: {
      warnPendingTransactions: 1,
      criticalPendingTransactions: 10,
      warnStaleLeaseCount: 1,
      criticalStaleLeaseCount: 2
    }
  });

  assert.equal(summary.status, "attention");
  assert.deepEqual(summary.reasons, ["stale_projection_leases", "projection_lag"]);
  assert.equal(summary.projections, 3);
  assert.equal(summary.ready, 1);
  assert.equal(summary.lagging, 1);
  assert.equal(summary.staleLeases, 1);
  assert.equal(summary.pendingTransactions, 6);
  assert.equal(summary.maxPendingTransactions, 6);

  const critical = summarizeProjectionHealth([
    { status: "stale_lease", pendingTransactions: 15, lease: { status: "expired" } },
    { status: "stale_lease", pendingTransactions: 0, lease: { status: "expired" } }
  ], {
    thresholds: {
      warnPendingTransactions: 1,
      criticalPendingTransactions: 10,
      warnStaleLeaseCount: 1,
      criticalStaleLeaseCount: 2
    }
  });

  assert.equal(critical.status, "critical");
  assert.deepEqual(critical.reasons, ["critical_stale_projection_leases", "critical_projection_lag"]);
});

test("projectionHealthTablePresenceSummary reports missing required tables", () => {
  assert.deepEqual(projectionHealthTablePresenceSummary([
    { table_name: "platform_projection_checkpoints", present: true },
    { table_name: "platform_projection_leases", present: false },
    { table_name: "platform_transactions", present: true },
    { table_name: "platform_transaction_records", present: true },
    { table_name: "platform_dataset_kernel_projection_heads", present: true }
  ]), {
    status: "critical",
    requiredTables: 5,
    presentTables: 4,
    missingTables: ["platform_projection_leases"],
    reasons: ["missing_projection_health_tables"]
  });
});

test("Dataset Kernel projection integrity distinguishes missing, mismatched, and orphan heads", () => {
  const mirrorJournalGaps = [{ namespace: "foundry", datasetId: "dataset-a", datasetScope: ["project-a", "", "", ""], missingReferences: 4 }];
  assert.deepEqual(summarizeDatasetKernelProjectionIntegrity({
    heads: "9",
    latest_datasets: "8",
    missing_heads: "1",
    mismatched_heads: "2",
    orphan_heads: "3",
    mirror_references: "41",
    missing_mirror_references: "5",
    heads_with_missing_mirror_references: "2",
    mirror_journal_gaps: mirrorJournalGaps,
    head_ledger_fk_present: true,
    head_ledger_fk_validated: true
  }), {
    status: "critical",
    reasons: [
      "critical_dataset_kernel_projection_heads_missing",
      "critical_dataset_kernel_projection_heads_mismatched",
      "dataset_kernel_projection_heads_orphaned",
      "dataset_kernel_mirror_journal_references_missing"
    ],
    heads: 9,
    latestDatasets: 8,
    missingHeads: 1,
    mismatchedHeads: 2,
    governanceGaps: 0,
    orphanHeads: 3,
    mirrorInlineEvents: 0,
    mirrorHeadsWithProofCountMismatch: 0,
    missingMirrorProofs: 0,
    excessMirrorProofs: 0,
    mirrorReferences: 41,
    missingMirrorReferences: 5,
    headsWithMissingMirrorReferences: 2,
    mirrorJournalGaps,
    headLedgerForeignKeyPresent: true,
    headLedgerForeignKeyValidated: true
  });
  const unvalidated = summarizeDatasetKernelProjectionIntegrity({
    head_ledger_fk_present: true,
    head_ledger_fk_validated: false
  });
  assert.equal(unvalidated.status, "attention");
  assert.deepEqual(unvalidated.reasons, ["dataset_kernel_projection_head_ledger_fk_unvalidated"]);
});

test("a ready projection with missing or overwritten governance evidence is critical", () => {
  const summary = summarizeDatasetKernelProjectionIntegrity({
    head_ledger_fk_present: true, head_ledger_fk_validated: true, governance_gaps: "1"
  });
  assert.equal(summary.governanceGaps, 1);
  assert.equal(summary.status, "critical");
  assert.deepEqual(summary.reasons, ["critical_dataset_kernel_governance_mismatch"]);
});

test("Mirror proof gaps remain critical even without any surviving journal reference", () => {
  for (const [missing, excess] of [[3, 0], [0, 2], [3, 3]]) {
    const summary = summarizeDatasetKernelProjectionIntegrity({
      head_ledger_fk_present: true, head_ledger_fk_validated: true,
      mirror_inline_events: "21", mirror_references: "0",
      mirror_heads_with_proof_count_mismatch: missing && excess ? "2" : "1",
      missing_mirror_proofs: String(missing), excess_mirror_proofs: String(excess)
    });
    assert.equal(summary.status, "critical");
    assert.deepEqual(summary.reasons, ["critical_dataset_kernel_mirror_proof_count_mismatch"]);
    assert.equal(summary.mirrorInlineEvents, 21);
    assert.equal(summary.missingMirrorProofs, missing);
    assert.equal(summary.excessMirrorProofs, excess);
  }
});

test("Dataset Kernel projection heads have a ledger FK that validates only when clean", async () => {
  const schemaDir = fileURLToPath(new URL("../../apps/api/schema/baseline/", import.meta.url));
  const storage = await loadBaselineSourceSql(schemaDir, "40_base_database_storage_and_queries_public_v1.sql");
  const marker = "89_transaction_projection_head_integrity.sql";
  const start = storage.indexOf("-- BEGIN ABSORBED MODULE: " + marker);
  const end = storage.indexOf("-- END ABSORBED MODULE: " + marker);
  assert.ok(start >= 0 && end > start);
  const schema = storage.slice(start, end);
  assert.match(schema, /foreign key \(transaction_seq, created_at\)/u);
  assert.match(schema, /references platform_transactions \(transaction_seq, created_at\)/u);
  assert.match(schema, /on delete restrict/u);
  assert.match(schema, /not valid/u);
  assert.match(schema, /if not exists \([\s\S]*validate constraint platform_dataset_kernel_projection_heads_ledger_fk/u);
  assert.doesNotMatch(schema, /delete from/u);
});

test("readPostgresProjectionHealthStatus uses read-only projection keys and lateral stream heads", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("with required(table_name)")) {
        assert.match(sql, /platform_dataset_kernel_primitives/u);
        assert.match(sql, /platform_data_connection_mirror_generation_events/u);
        return {
          rows: [
            { table_name: "platform_projection_checkpoints", present: true },
            { table_name: "platform_projection_leases", present: true },
            { table_name: "platform_transactions", present: true },
            { table_name: "platform_transaction_records", present: true },
            { table_name: "platform_dataset_kernel_projection_heads", present: true },
            { table_name: "platform_dataset_kernel_primitives", present: true },
            { table_name: "platform_data_connection_mirror_generation_events", present: true },
            { table_name: "platform_data_connection_mirror_generations", present: true }
          ]
        };
      }
      if (sql.includes("set_config('foundry.organization_id'")) {
        return { rows: [] };
      }
      if (sql.includes("with projection_keys as")) {
        assert.deepEqual(params, ["org-a", "space-a", "foundry", 5]);
        return {
          rows: [{
            ...rowKey("lineage", "workflow-lineage", "lineage"),
            organization_id: "org-a",
            space_id: "space-a",
            checkpoint_seq: "10",
            latest_transaction_seq: "12",
            checkpoint_updated_at: "2026-06-19T23:55:00.000Z",
            latest_transaction_at: "2026-06-19T23:59:00.000Z",
            worker_id: null,
            claimed_at: null,
            lease_until: null,
            lease_updated_at: null
          }]
        };
      }
      if (sql.includes("with projection_records as materialized")) {
        assert.deepEqual(params, ["org-a", "space-a", "foundry", 5]);
        assert.match(sql, /select distinct on \(organization_id, space_id, namespace, dataset_id, dataset_scope\)/u);
        assert.match(sql, /from platform_transaction_payload_records stored/u);
        assert.match(sql, /t\.organization_id, t\.space_id, t\.namespace, t\.payload_digest/u);
        assert.match(sql, /jsonb_extract_path\(coalesce\(t\.payload,[\s\S]+?variadic array\[\]::text\[\]\) as body\s+offset 0/u);
        assert.doesNotMatch(sql, /records\.payload|scoped_records as materialized/u);
        assert.match(sql, /heads\.dataset is distinct from records\.dataset\s/u);
        assert.match(sql, /heads\.row_event_count is distinct from records\.row_event_count::bigint/u);
        assert.match(sql, /heads\.dataset_scope = records\.dataset_scope/u);
        // A scalar on both sides of the RLS-protected lookup allows the full record key in the index condition.
        assert.match(sql, /governance_targets as materialized \([\s\S]+?tx\.payload #>> '\{schemaGovernance,recordId\}' as record_id/u);
        assert.match(sql, /governance\.payload_record_id\) =\s+\(target\.organization_id, target\.space_id, target\.namespace, target\.record_id\)/u);
        assert.match(sql, /having count\(\*\) <> 1 or bool_or\(governance\.payload is null\s+or governance\.payload is distinct from target\.expected\)/u);
        assert.match(sql, /proof\.payload_transaction_id, proof\.payload_source_provider/u);
        assert.match(sql, /left join mirror_proof_counts counts/u);
        assert.match(sql, /heads\.row_event_count <> coalesce\(counts\.actual, 0\)/u);
        assert.match(sql, /jsonb_extract_path\(proof\.payload, variadic array\[\]::text\[\]\) as payload\s+offset 0/u);
        assert.match(sql, /platform_dataset_kernel_dataset_scope\(decoded\.payload -> 'dataset'\) = heads\.dataset_scope/u);
        assert.match(sql, /current_mirror_proofs as not materialized/u);
        assert.match(sql, /mirror_evidence as materialized \([\s\S]+?proof\.journal_reference and not exists/u);
        assert.match(sql, /from mirror_evidence where missing/u);
        assert.match(sql, /dataset_id, dataset_scope\)\s+organization_id, space_id, namespace, dataset_id, dataset_scope, transaction_seq\s+from projection_records/u);
        assert.match(sql, /jsonb_extract_path\(journal\.event_payload, variadic array\[\]::text\[\]\) as event_payload/u);
        assert.doesNotMatch(sql, /select journal\.\*/u);
        assert.match(sql, /journal\.mirror_id, journal\.generation_id, journal\.event_id/u);
        assert.match(sql, /generation\.mirror_id, generation\.generation_id,\s+proof\.payload #>> '\{dataConnectionRowEventReference,eventId\}'/u);
        assert.match(sql, /generation\.status in \('published', 'retired'\)/u);
        assert.match(sql, /dataConnectionRowEventReference,namespace/u);
        assert.match(sql, /source_event\.event_payload ->> 'runId'/u);
        assert.match(sql, /source_event\.event_payload ->> 'projectId'/u);
        assert.match(sql, /source_event\.event_payload ->> 'committedAt'/u);
        return {
          rows: [{
            heads: "1",
            latest_datasets: "1",
            missing_heads: "0",
            mismatched_heads: "0",
            orphan_heads: "0",
            head_ledger_fk_present: true,
            head_ledger_fk_validated: true
          }]
        };
      }
      throw new Error(`unexpected SQL: ${sql}`);
    }
  };

  const status = await readPostgresProjectionHealthStatus(client, {
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry",
    limit: 5,
    now: NOW
  });

  const healthQuery = queries.find((query) => query.sql.includes("with projection_keys as"));
  assert.ok(healthQuery);
  assert.match(healthQuery.sql, /left join lateral/s);
  assert.match(healthQuery.sql, /order by transaction_seq desc/s);
  assert.match(healthQuery.sql, /\(\$3::text is null or namespace = \$3\)/);
  assert.doesNotMatch(healthQuery.sql, /group by .*platform_transactions/s);
  const tenantContextQuery = queries.find((query) => query.sql.includes("set_config('foundry.organization_id'"));
  assert.ok(tenantContextQuery);
  assert.match(tenantContextQuery.sql, /set_config\('foundry\.organization_id'/);
  assert.deepEqual(queries[1].params, ["org-a", "space-a"]);
  assert.equal(status.status, "attention");
  assert.deepEqual(status.summary.reasons, ["projection_lag"]);
  assert.equal(status.projections[0].pendingTransactions, 2);
  assert.equal(status.datasetKernel.status, "ok");
});

test("readPostgresProjectionHealthStatus stops before health query when tables are missing", async () => {
  const queries = [];
  const client = {
    async query(sql) {
      queries.push(sql);
      if (sql.includes("with required(table_name)")) {
        return {
          rows: [
            { table_name: "platform_projection_checkpoints", present: true },
            { table_name: "platform_projection_leases", present: true },
            { table_name: "platform_transactions", present: false },
            { table_name: "platform_transaction_records", present: true },
            { table_name: "platform_dataset_kernel_projection_heads", present: true }
          ]
        };
      }
      throw new Error(`unexpected SQL: ${sql}`);
    }
  };

  const status = await readPostgresProjectionHealthStatus(client, {
    now: NOW
  });

  assert.equal(status.status, "critical");
  assert.deepEqual(status.tablePresence.missingTables, ["platform_transactions"]);
  assert.equal(status.projections.length, 0);
  assert.equal(queries.some((sql) => sql.includes("with projection_keys as")), false);
});

function rowKey(area, projectionId, stream) {
  return {
    organization_id: "platform",
    space_id: "platform-default",
    namespace: "foundry",
    area,
    projection_id: projectionId,
    stream
  };
}
