import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, realpath, writeFile, rm, rmdir } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, sep } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import pg from "pg";

import {
  buildRetentionArchiveProbePlan,
  defaultRetentionArchiveProbeOptions,
  parseRetentionArchiveProbeArgs,
  readRetentionArchiveProbeExports,
  retentionArchiveProbeFamilyIds,
  retentionArchiveProbeFixtureSql,
  retentionArchiveProbeFixtureStatements,
  retentionArchiveProbeFixtureTables,
  runPostgresRetentionArchiveProbe,
  summarizeRetentionArchiveProbe
} from "./run_foundry_platform_db_retention_archive_probe.mjs";
import { retentionWatchFamilies } from "./check_foundry_platform_db_retention.mjs";
import { guardedRetentionFamilyIds } from "./enforce_foundry_platform_db_retention.mjs";
import { loadBaselineSourceSql, loadSchemaBaselinePhaseSql } from "./check_foundry_platform_db_schema.mjs";

const expectedProbeFamilyIds = [
  "auth-sessions",
  "auth-events",
  "support-admin-contact-requests",
  "project-file-transactions",
  "project-file-manifests",
  "tool-results",
  "transient-mcp-tool-results",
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
  "mcp-expired-result-bindings",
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
  const plan = buildRetentionArchiveProbePlan({ execute: true, rows: 123, limitRows: 123 });

  assert.equal(plan.status, "ready");
  assert.equal(plan.execute, true);
  assert.equal(plan.rows, 123);
  assert.equal(plan.limitRows, 123);
  assert.equal(plan.expectedProbeRowsPerFamily, 123);
  assert.deepEqual(retentionArchiveProbeFamilyIds, expectedProbeFamilyIds);
  assert.deepEqual(plan.familyIds, expectedProbeFamilyIds);
  assert.deepEqual(
    [...plan.familyIds].sort(),
    retentionWatchFamilies
      .map((family) => family.id)
      .filter((id) => !guardedRetentionFamilyIds.includes(id))
      .sort()
  );
  assert.deepEqual(plan.fixtureTables, retentionArchiveProbeFixtureTables);
  assert.equal(plan.tenant.namespace, "foundry-retention-archive-probe");
});

test("archive probe rejects unknown families and incomplete fixture limits", () => {
  assert.throws(() => buildRetentionArchiveProbePlan({ execute: true, familyIds: ["tool-result"] }), /Unknown.*tool-result/);
  assert.throws(() => buildRetentionArchiveProbePlan({ execute: true, rows: 123, limitRows: 100 }), /--limit.*--rows/);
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
  const mcpBindingSql = retentionArchiveProbeFixtureSql("mcp-expired-result-bindings");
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
  assert.match(mcpBindingSql, /mcp\.oauth\.result-scope/);
  assert.match(mcpBindingSql, /insert into platform_execution_attempt_refs/);
  assert.match(mcpBindingSql, /started_at, finished_at,\s+body_digest/);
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

const projectFileTestPgBin = process.env.FOUNDRY_RETENTION_TEST_PG_BIN;
const exec = promisify(execFile);

test("project-file archive restores scoped shared bytes after schema 96 and rejects invalid sidecars", {
  skip: projectFileTestPgBin ? false : "Set FOUNDRY_RETENTION_TEST_PG_BIN to run against a disposable PostgreSQL cluster."
}, async (t) => {
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, "foundry-project-file-archive-test-"));
  const data = join(root, "pg-data");
  const log = join(root, "postgres.log");
  const owner = "retention_fixture_owner";
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/iu.test(name)));
  const processOptions = { cwd: root, env, timeout: 45_000, windowsHide: true };
  const binary = (name) => join(projectFileTestPgBin, process.platform === "win32" ? `${name}.exe` : name);
  let client;
  let started = false;
  t.after(async () => {
    if (client) await client.end().catch(() => {});
    if (started) await exec(binary("pg_ctl"), ["-D", data, "-w", "-t", "15", "-m", "fast", "stop"], processOptions);
    const resolvedRoot = await realpath(root);
    assert.ok(resolvedRoot.startsWith(temp + sep) && basename(resolvedRoot).startsWith("foundry-project-file-archive-test-"));
    await rm(resolvedRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
  });
  await exec(binary("initdb"), ["-D", data, "--username=" + owner, "--auth=trust", "--locale=C", "--encoding=UTF8", "--no-sync"], processOptions);
  const listener = createServer();
  const port = await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", () => resolve(listener.address().port));
  });
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  try {
    await exec(binary("pg_ctl"), ["-D", data, "-l", log, "-w", "-t", "20",
      "-o", `-F -h 127.0.0.1 -p ${port}`, "start"], processOptions);
  } finally {
    started = await readFile(join(data, "postmaster.pid")).then(() => true, (error) => {
      if (error.code === "ENOENT") return false;
      throw error;
    });
  }
  client = new pg.Client({ host: "127.0.0.1", port, user: owner, database: "postgres", ssl: false, connectionTimeoutMillis: 3000 });
  await client.connect();
  const identity = await client.query("select current_setting('data_directory') as data_directory");
  assert.equal(await realpath(identity.rows[0].data_directory), await realpath(data));

  const baseline = fileURLToPath(new URL("../../apps/api/schema/baseline/", import.meta.url));
  await client.query("create role foundry_platform_app");
  await client.query(await loadSchemaBaselinePhaseSql(baseline, 0));
  await client.query(await loadSchemaBaselinePhaseSql(baseline, 10));
  const options = { execute: true, rows: 2, limitRows: 2, familyIds: ["project-file-transactions", "project-file-manifests"] };
  const legacy = await runPostgresRetentionArchiveProbe(client, options);
  assert.equal(legacy.status, "ok", JSON.stringify(legacy.summary));
  assert.equal(legacy.projectFileSharedContents, undefined);
  await client.query(await loadBaselineSourceSql(baseline, "96_project_resource_file_shared_contents_public_v1.sql"));
  const probe = await runPostgresRetentionArchiveProbe(client, options);
  assert.equal(probe.status, "ok", JSON.stringify(probe.summary));
  assert.deepEqual(probe.projectFileSharedContents, {
    archivedManifests: 4,
    sidecarRows: 3,
    invalidSidecarsRejected: ["missing", "tampered"],
    deletedManifests: 4,
    garbageCollectedContents: 1,
    retainedCurrentContents: 1,
    retainedHistoricalContents: 1,
    retainedCrossTenantContents: 1,
    guardedTransactions: 4,
    followUpDeletedTransactions: 4,
    restoredFiles: ["00ff5c0d0a80", "00ff5c0d0a80", "63697263756c6174696e6700", "7265706c6179ff"].map((hex, index) => ({
      fileId: `archive-shared-file-${index + 1}`,
      sha256: createHash("sha256").update(hex, "hex").digest("hex"),
      bytes: hex.length / 2
    }))
  });
  const residual = await client.query(`select (select count(*)::int from platform_project_resource_file_contents) as contents,
    (select count(*)::int from platform_project_resource_files) as current_files,
    (select count(*)::int from platform_project_resource_file_manifests) as manifests,
    (select count(*)::int from platform_project_resource_file_transactions) as transactions,
    (select count(*)::int from platform_project_resource_file_transaction_refs) as transaction_refs,
    (select count(*)::int from platform_project_resource_file_branches) as branches`);
  assert.deepEqual(residual.rows, [{ contents: 0, current_files: 0, manifests: 0, transactions: 0, transaction_refs: 0, branches: 0 }]);
});

test("Marketplace retention probe shares a scoped dataset between current views and historical proofs", () => {
  const primitives = retentionArchiveProbeFixtureSql("marketplace-dataset-kernel-superseded-primitives");
  const lineage = retentionArchiveProbeFixtureSql("marketplace-dataset-kernel-superseded-lineage");
  const scopedDataset = /jsonb_build_object\('datasetId', 'marketplace-installations',\s*'projectId', \$6::text, 'resourceType', 'marketplace_installation'\)/gu;
  for (const sql of [primitives, lineage]) {
    assert.equal([...sql.matchAll(scopedDataset)].length, 2);
    assert.match(sql, /insert into platform_transactions/);
    assert.match(sql, /insert into platform_dataset_kernel_projection_heads/);
    assert.match(sql, /'marketplace_installation', tx, 0, 'ready', created_at/);
    assert.match(sql, /'transaction', tx_proof, 'activeView', view_proof, 'lineage', lineage_proof/);
    assert.match(sql, /'platform_storage_kernel\.primitive\.lineage_contract', lineage_proof/);
  }
  assert.match(lineage, /'downstream', jsonb_build_array\(jsonb_build_object\('datasetId'/u);
  assert.match(lineage, /'upstream', jsonb_build_array\(jsonb_build_object\('provider', 'marketplace_installation',\s*'runId'/u);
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

test("Mirror dependent JSONL readout counts only children of the selected probe generations", async () => {
  const root = await mkdtemp(join(tmpdir(), "retention-archive-mirror-readout-"));
  const id = "data-connection-mirror-incomplete-generations";
  const table = "platform_data_connection_mirror_generations";
  const fileName = id + ".jsonl";
  const scope = {
    organization_id: "platform",
    space_id: "platform-default",
    namespace: "foundry-retention-archive-probe",
    generation_id: "archive-incomplete-generation-1"
  };
  const dependencies = [
    { kind: "rows", table: "platform_data_connection_mirror_generation_rows", fileName: id + ".rows.jsonl", exportedRows: 3 },
    { kind: "events", table: "platform_data_connection_mirror_generation_events", fileName: id + ".events.jsonl", exportedRows: 3 }
  ];
  try {
    const file = join(root, fileName);
    await writeFile(file, JSON.stringify({ row: scope }) + "\n");
    for (const { kind, fileName: child } of dependencies) {
      const payloadField = kind === "rows" ? "row_payload" : "event_payload";
      const row = { ...scope, [payloadField]: { probe: "retention-archive-probe" } };
      const entries = [
        row,
        { ...row, organization_id: "another-organization" },
        { ...row, generation_id: "archive-retired-generation-1" }
      ];
      await writeFile(join(root, child), entries.map((value) => JSON.stringify({ row: value })).join("\n") + "\n");
    }
    const [result] = await readRetentionArchiveProbeExports([{ id, table, file, fileName, exportedRows: 1, dependentExports: dependencies }]);
    assert.equal(result.exportedProbeRows, 1);
    assert.deepEqual(result.dependentExports, dependencies.map((child) => ({ ...child, exportedProbeRows: 1 })));
  } finally {
    await Promise.all([fileName, ...dependencies.map((child) => child.fileName)]
      .map((child) => rm(join(root, child), { force: true })));
    await rmdir(root);
  }
});

test("Mirror probe completion requires both nonempty dependent exports and zero child residuals", () => {
  const familyId = "data-connection-mirror-retired-generations";
  const plan = buildRetentionArchiveProbePlan({ rows: 2, limitRows: 2, familyIds: [familyId] });
  const cleared = [{ familyId, rows: 0, mirrorDependents: { rows: 0, events: 0 } }];
  const dependentExports = ["rows", "events"].map((kind) => ({ kind, exportedRows: 2, exportedProbeRows: 2 }));
  const evidence = {
    plan,
    fixtureInserts: [{ familyId, rows: 2 }],
    archive: { status: "ok", exportedRows: 2 },
    enforcement: { status: "ok", deletedRows: 2, deletions: [{ id: familyId, deletedRows: 2 }] },
    exportedProbeRows: [{ familyId, exportedProbeRows: 2, dependentExports }],
    preRollbackResidualRows: cleared,
    residualRows: cleared
  };
  const complete = summarizeRetentionArchiveProbe(evidence);
  assert.equal(complete.status, "ok");
  assert.equal(complete.fixtureFamilies, 1);
  assert.equal(complete.exportedProbeRows, 2);
  assert.deepEqual(complete.mirrorDependents, dependentExports.map(({ kind }) => ({
    familyId, kind, exportedProbeRows: 2, preRollbackResidualRows: 0, residualRows: 0
  })));

  for (const incomplete of [
    [dependentExports[0]],
    [dependentExports[0], { ...dependentExports[1], exportedRows: 0, exportedProbeRows: 0 }]
  ]) {
    const summary = summarizeRetentionArchiveProbe({
      ...evidence,
      exportedProbeRows: [{ familyId, exportedProbeRows: 2, dependentExports: incomplete }]
    });
    assert.equal(summary.status, "attention");
    assert.ok(summary.reasons.includes("mirror_dependent_exports_mismatch:" + familyId));
  }

  const residual = summarizeRetentionArchiveProbe({
    ...evidence,
    preRollbackResidualRows: [{ familyId, rows: 0, mirrorDependents: { rows: 0, events: 1 } }]
  });
  assert.equal(residual.status, "attention");
  assert.ok(residual.reasons.includes("mirror_dependent_rows_not_cleared:" + familyId + ":events"));
});

test("summarizeRetentionArchiveProbe flags incomplete exports and residual rows", () => {
  const plan = buildRetentionArchiveProbePlan({
    rows: 5,
    limitRows: 5,
    familyIds: ["execution-attempts", "agent-terminal-jobs"]
  });
  const cleared = plan.familyIds.map((familyId) => ({ familyId, rows: 0 }));
  const enforcement = { status: "ok", deletedRows: 10, deletions: plan.familyIds.map((id) => ({ id, deletedRows: 5 })) };
  const ok = summarizeRetentionArchiveProbe({
    plan,
    fixtureInserts: [
      { familyId: "execution-attempts", table: "platform_execution_attempts", rows: 5 },
      { familyId: "agent-terminal-jobs", table: "platform_agent_job_terminal_history", rows: 5 }
    ],
    archive: { status: "ok", exportedRows: 10 },
    enforcement,
    exportedProbeRows: [
      { familyId: "execution-attempts", exportedProbeRows: 5 },
      { familyId: "agent-terminal-jobs", exportedProbeRows: 5 }
    ],
    preRollbackResidualRows: cleared,
    residualRows: cleared
  });
  assert.equal(ok.status, "ok");

  const attention = summarizeRetentionArchiveProbe({
    plan,
    fixtureInserts: [
      { familyId: "execution-attempts", table: "platform_execution_attempts", rows: 5 },
      { familyId: "agent-terminal-jobs", table: "platform_agent_job_terminal_history", rows: 4 }
    ],
    archive: { status: "partial", exportedRows: 10 },
    enforcement: { ...enforcement, deletions: [
      { id: "execution-attempts", deletedRows: 4 }, { id: "agent-terminal-jobs", deletedRows: 6 }
    ] },
    exportedProbeRows: [
      { familyId: "execution-attempts", exportedProbeRows: 5 },
      { familyId: "agent-terminal-jobs", exportedProbeRows: 3 }
    ],
    preRollbackResidualRows: [{ familyId: "execution-attempts", rows: 1 }, cleared.find(row => row.familyId === "agent-terminal-jobs")],
    residualRows: cleared
  });
  assert.equal(attention.status, "attention");
  assert.ok(attention.reasons.includes("archive_status_partial"));
  assert.ok(attention.reasons.includes("fixture_rows_mismatch:agent-terminal-jobs"));
  assert.ok(attention.reasons.includes("exported_probe_rows_mismatch:agent-terminal-jobs"));
  assert.ok(attention.reasons.includes("enforced_probe_rows_mismatch:execution-attempts"));
  assert.ok(attention.reasons.includes("enforced_probe_rows_mismatch:agent-terminal-jobs"));
  assert.ok(attention.reasons.includes("probe_rows_not_cleared_before_rollback:execution-attempts"));
});
