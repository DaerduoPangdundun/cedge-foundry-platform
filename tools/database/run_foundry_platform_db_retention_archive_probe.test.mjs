import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildRetentionArchiveProbePlan,
  defaultRetentionArchiveProbeOptions,
  parseRetentionArchiveProbeArgs,
  readRetentionArchiveProbeExports,
  retentionArchiveProbeFamilyIds,
  retentionArchiveProbeFixtureSql,
  retentionArchiveProbeFixtureStatements,
  retentionArchiveProbeFixtureTables,
  summarizeRetentionArchiveProbe
} from "./run_foundry_platform_db_retention_archive_probe.mjs";
import { retentionWatchFamilies } from "./check_foundry_platform_db_retention.mjs";

const expectedProbeFamilyIds = [
  "auth-sessions",
  "auth-events",
  "support-admin-contact-requests",
  "project-file-transactions",
  "project-file-manifests",
  "tool-results",
  "data-connection-mirror-incomplete-generations",
  "data-connection-mirror-retired-generations",
  "data-connection-dataset-kernel-superseded-primitives",
  "data-connection-mirror-schema-snapshots",
  "data-connection-mirror-schema-reviews",
  "data-connection-writeback-terminal-proposals",
  "data-connection-source-mirror-resolved-alerts",
  "data-connection-source-mirror-alert-events",
  "data-connection-source-mirror-alert-notifications",
  "data-connection-stream-resolved-alerts",
  "data-connection-stream-records",
  "data-connection-stream-alert-events",
  "data-connection-stream-alert-notifications",
  "data-connection-stale-source-accesses",
  "marketplace-dataset-kernel-superseded-primitives",
  "marketplace-dataset-kernel-superseded-lineage",
  "agent-terminal-jobs",
  "agent-terminal-dynamic-nodes",
  "execution-attempts",
  "marketplace-installations",
  "resource-kernel-terminal-versions",
  "workflow-lineage-relationships",
  "workflow-lineage-removed-edges"
];

test("parseRetentionArchiveProbeArgs defaults to dry-run temporary archive validation", () => {
  assert.deepEqual(parseRetentionArchiveProbeArgs([]), {
    execute: false,
    strict: false,
    keepArtifacts: false,
    rows: defaultRetentionArchiveProbeOptions.rows,
    limitRows: defaultRetentionArchiveProbeOptions.limitRows,
    familyIds: [],
    outputDir: defaultRetentionArchiveProbeOptions.outputDir
  });
});

test("parseRetentionArchiveProbeArgs accepts execution, strictness, limits, families, and artifact retention", () => {
  assert.deepEqual(
    parseRetentionArchiveProbeArgs([
      "--yes",
      "--strict",
      "--keep-artifacts",
      "--rows",
      "5000",
      "--limit",
      "3000",
      "--family",
      "execution-attempts,agent-terminal-jobs",
      "--output-dir",
      "artifacts/probe"
    ]),
    {
      execute: true,
      strict: true,
      keepArtifacts: true,
      rows: 5_000,
      limitRows: 3_000,
      familyIds: ["execution-attempts", "agent-terminal-jobs"],
      outputDir: "artifacts/probe"
    }
  );
});

test("buildRetentionArchiveProbePlan covers every non-core high-growth archive family", () => {
  const plan = buildRetentionArchiveProbePlan({ execute: true, rows: 123, limitRows: 100 });

  assert.equal(plan.status, "ready");
  assert.equal(plan.execute, true);
  assert.equal(plan.rows, 123);
  assert.equal(plan.limitRows, 100);
  assert.equal(plan.expectedProbeRowsPerFamily, 100);
  assert.deepEqual(retentionArchiveProbeFamilyIds, expectedProbeFamilyIds);
  assert.deepEqual(plan.familyIds, expectedProbeFamilyIds);
  assert.deepEqual(
    [...plan.familyIds].sort(),
    retentionWatchFamilies
      .map((family) => family.id)
      .filter((id) => id !== "events-ledger" && id !== "transaction-ledger")
      .sort()
  );
  assert.deepEqual(plan.fixtureTables, retentionArchiveProbeFixtureTables);
  assert.equal(plan.tenant.namespace, "foundry-retention-archive-probe");
});

test("retention archive probe fixture SQL creates stale bounded rows for export families", () => {
  const authSessionSql = retentionArchiveProbeFixtureSql("auth-sessions");
  const authEventSql = retentionArchiveProbeFixtureSql("auth-events");
  const authSessionFixture = retentionArchiveProbeFixtureStatements.find((item) => item.familyId === "auth-sessions");
  const authEventFixture = retentionArchiveProbeFixtureStatements.find((item) => item.familyId === "auth-events");
  const supportContactFixture = retentionArchiveProbeFixtureStatements.find((item) => item.familyId === "support-admin-contact-requests");
  const supportContactSql = retentionArchiveProbeFixtureSql("support-admin-contact-requests");
  const projectFileTransactionSql = retentionArchiveProbeFixtureSql("project-file-transactions");
  const projectFileManifestSql = retentionArchiveProbeFixtureSql("project-file-manifests");
  const toolResultSql = retentionArchiveProbeFixtureSql("tool-results");
  const dynamicNodeSql = retentionArchiveProbeFixtureSql("agent-terminal-dynamic-nodes");
  const executionAttemptSql = retentionArchiveProbeFixtureSql("execution-attempts");
  const terminalJobSql = retentionArchiveProbeFixtureSql("agent-terminal-jobs");
  const datasetKernelPrimitiveSql = retentionArchiveProbeFixtureSql("data-connection-dataset-kernel-superseded-primitives");
  const terminalWritebackSql = retentionArchiveProbeFixtureSql("data-connection-writeback-terminal-proposals");
  const resolvedSourceAlertSql = retentionArchiveProbeFixtureSql("data-connection-source-mirror-resolved-alerts");
  const resolvedStreamAlertSql = retentionArchiveProbeFixtureSql("data-connection-stream-resolved-alerts");
  const staleSourceAccessSql = retentionArchiveProbeFixtureSql("data-connection-stale-source-accesses");
  const lineageSql = retentionArchiveProbeFixtureSql("workflow-lineage-relationships");
  const removedEdgeSql = retentionArchiveProbeFixtureSql("workflow-lineage-removed-edges");
  const marketplaceSql = retentionArchiveProbeFixtureSql("marketplace-installations");
  const resourceVersionSql = retentionArchiveProbeFixtureSql("resource-kernel-terminal-versions");

  assert.equal(retentionArchiveProbeFixtureStatements.length, retentionArchiveProbeFamilyIds.length);
  assert.match(authSessionSql, /insert into platform_auth_users/);
  assert.match(authSessionSql, /insert into platform_auth_sessions/);
  assert.match(authSessionSql, /expires_at/);
  assert.match(authSessionFixture?.residualWhereSql ?? "", /metadata @> '\{"probe":"retention-archive-probe"\}'::jsonb/);
  assert.match(authEventSql, /insert into platform_auth_events/);
  assert.match(authEventSql, /created_at/);
  assert.match(authEventFixture?.residualWhereSql ?? "", /payload @> '\{"probe":"retention-archive-probe"\}'::jsonb/);
  assert.match(supportContactSql, /insert into platform_admin_contact_requests/);
  assert.match(supportContactSql, /expires_at/);
  assert.match(supportContactSql, /purged_at/);
  assert.match(supportContactFixture?.residualWhereSql ?? "", /metadata @> '\{"probe":"retention-archive-probe"\}'::jsonb/);
  assert.match(projectFileTransactionSql, /insert into platform_project_resource_file_transactions/);
  assert.match(projectFileTransactionSql, /status, committed_at/);
  assert.match(projectFileTransactionSql, /payload/);
  assert.match(projectFileManifestSql, /insert into platform_project_resource_file_manifests/);
  assert.match(projectFileManifestSql, /transaction_committed_at/);
  assert.match(projectFileManifestSql, /blob_metadata/);
  assert.match(toolResultSql, /insert into platform_tool_results/);
  assert.match(toolResultSql, /retention-archive-probe/);
  assert.match(toolResultSql, /repeat\('a', 64\)/);
  assert.match(dynamicNodeSql, /insert into platform_agent_runtime_dynamic_node_terminal_history/);
  assert.match(dynamicNodeSql, /terminal_at/);
  assert.match(executionAttemptSql, /insert into platform_execution_kinds/);
  assert.match(executionAttemptSql, /insert into platform_executions/);
  assert.match(executionAttemptSql, /insert into platform_execution_attempt_refs/);
  assert.match(executionAttemptSql, /insert into platform_execution_attempts/);
  assert.match(executionAttemptSql, /generate_series\(1, \$4::int\)/);
  assert.match(executionAttemptSql, /retention-archive-probe/);
  assert.match(terminalJobSql, /insert into platform_agent_job_terminal_history/);
  assert.match(terminalJobSql, /terminal_at/);
  assert.match(marketplaceSql, /insert into platform_marketplace_installations/);
  assert.match(marketplaceSql, /'uninstalled'/);
  assert.match(resourceVersionSql, /insert into platform_resource_versions/);
  assert.match(resourceVersionSql, /from resource/);
  assert.match(resourceVersionSql, /'archived'/);
  assert.match(datasetKernelPrimitiveSql, /insert into platform_dataset_kernel_primitives/);
  assert.match(datasetKernelPrimitiveSql, /primitive.active_view/);
  assert.match(datasetKernelPrimitiveSql, /primitive.dataset_transaction/);
  assert.match(datasetKernelPrimitiveSql, /primitive.row_event/);
  assert.match(terminalWritebackSql, /insert into platform_data_connection_writeback_proposals/);
  assert.match(terminalWritebackSql, /'execution_recorded'/);
  assert.match(terminalWritebackSql, /next_retry_at/);
  assert.match(resolvedSourceAlertSql, /insert into platform_data_connection_source_mirror_alerts/);
  assert.match(resolvedSourceAlertSql, /'resolved'/);
  assert.match(resolvedSourceAlertSql, /resolved_at/);
  assert.match(resolvedStreamAlertSql, /insert into platform_data_connection_stream_alerts/);
  assert.match(resolvedStreamAlertSql, /resolved_at/);
  assert.match(staleSourceAccessSql, /insert into platform_data_connection_source_accesses/);
  assert.match(staleSourceAccessSql, /last_viewed_at/);
  assert.match(lineageSql, /insert into platform_workflow_lineage_relationship_tombstones/);
  assert.match(lineageSql, /tombstoned_at/);
  assert.match(removedEdgeSql, /insert into platform_workflow_lineage_removed_edge_tombstones/);
  assert.match(removedEdgeSql, /tombstoned_at/);
});

test("readRetentionArchiveProbeExports counts probe rows across namespace and tenant-scoped exports", async () => {
  const root = await mkdtemp(join(tmpdir(), "retention-archive-probe-test-"));
  try {
    const file = join(root, "execution-attempts.jsonl");
    await writeFile(file, [
      JSON.stringify({
        familyId: "execution-attempts",
        row: {
          namespace: "foundry-retention-archive-probe",
          payload: { probe: "retention-archive-probe" }
        }
      }),
      JSON.stringify({
        familyId: "execution-attempts",
        row: {
          namespace: "other",
          payload: { probe: "retention-archive-probe" }
        }
      }),
      JSON.stringify({
        familyId: "execution-attempts",
        row: {
          namespace: "foundry-retention-archive-probe",
          payload: { probe: "other" }
        }
      }),
      JSON.stringify({
        familyId: "auth-sessions",
        row: {
          metadata: { probe: "retention-archive-probe" }
        }
      }),
      JSON.stringify({
        familyId: "auth-events",
        row: {
          payload: { probe: "retention-archive-probe" }
        }
      }),
      JSON.stringify({
        familyId: "project-file-manifests",
        row: {
          namespace: "foundry-retention-archive-probe",
          blob_metadata: { probe: "retention-archive-probe" }
        }
      }),
      JSON.stringify({
        familyId: "data-connection-stale-source-accesses",
        row: {
          namespace: "foundry-retention-archive-probe",
          actor: "archive-source-access-actor-1"
        }
      }),
      JSON.stringify({
        familyId: "data-connection-mirror-retired-generations",
        row: {
          namespace: "foundry-retention-archive-probe",
          generation_id: "archive-retired-generation-1"
        }
      }),
      ""
    ].join("\n"), "utf8");

    const rows = await readRetentionArchiveProbeExports([{
      id: "execution-attempts",
      table: "platform_execution_attempts",
      file,
      fileName: "execution-attempts.jsonl",
      exportedRows: 8
    }]);

    assert.deepEqual(rows, [{
      familyId: "execution-attempts",
      table: "platform_execution_attempts",
      fileName: "execution-attempts.jsonl",
      exportedRows: 8,
      exportedProbeRows: 6
    }]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("summarizeRetentionArchiveProbe flags incomplete exports and residual rows", () => {
  const plan = buildRetentionArchiveProbePlan({
    rows: 5,
    limitRows: 5,
    familyIds: ["execution-attempts", "agent-terminal-jobs"]
  });
  const ok = summarizeRetentionArchiveProbe({
    plan,
    fixtureInserts: [
      { familyId: "execution-attempts", table: "platform_execution_attempts", rows: 5 },
      { familyId: "agent-terminal-jobs", table: "platform_agent_job_terminal_history", rows: 5 }
    ],
    archive: { status: "ok" },
    exportedProbeRows: [
      { familyId: "execution-attempts", exportedProbeRows: 5 },
      { familyId: "agent-terminal-jobs", exportedProbeRows: 5 }
    ],
    residualRows: [
      { table: "platform_execution_attempts", rows: 0 },
      { table: "platform_agent_job_terminal_history", rows: 0 }
    ]
  });
  assert.equal(ok.status, "ok");

  const attention = summarizeRetentionArchiveProbe({
    plan,
    fixtureInserts: [
      { familyId: "execution-attempts", table: "platform_execution_attempts", rows: 5 },
      { familyId: "agent-terminal-jobs", table: "platform_agent_job_terminal_history", rows: 4 }
    ],
    archive: { status: "noop" },
    exportedProbeRows: [
      { familyId: "execution-attempts", exportedProbeRows: 5 },
      { familyId: "agent-terminal-jobs", exportedProbeRows: 3 }
    ],
    residualRows: [
      { table: "platform_agent_job_terminal_history", rows: 1 }
    ]
  });
  assert.equal(attention.status, "attention");
  assert.deepEqual(attention.reasons, [
    "fixture_rows_below_expected:agent-terminal-jobs",
    "exported_probe_rows_below_expected:agent-terminal-jobs",
    "residual_probe_rows",
    "archive_status_noop"
  ]);
});
