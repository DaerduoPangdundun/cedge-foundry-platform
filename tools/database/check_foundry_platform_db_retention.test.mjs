import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import test from "node:test";

import { retentionArchiveSelectSql } from "./archive_foundry_platform_db_retention.mjs";
import {
  normalizeRetentionFamilyRow,
  projectFileManifestArchiveDefinition,
  readPostgresRetentionStatus,
  retentionFamilyProbeSql,
  retentionWatchFamilies,
  summarizeRetentionFamilies
} from "./check_foundry_platform_db_retention.mjs";
import {
  retentionArchivedRowsDeleteSql,
  retentionArchivePreflightSql,
  retentionArchiveProjectFileLockSql
} from "./enforce_foundry_platform_db_retention.mjs";
import { toolResultHasReference, toolResultRetentionReviewSql } from "./foundry_platform_db_retention_tool_results.mjs";

const NOW = new Date("2026-06-19T00:00:00.000Z");

test("retentionWatchFamilies covers high-growth history and projection families", () => {
  const ids = new Set(retentionWatchFamilies.map((family) => family.id));
  for (const id of [
    "tool-results",
    "transient-mcp-tool-results",
    "events-ledger",
    "transaction-ledger",
    "auth-sessions",
    "auth-events",
    "support-admin-contact-requests",
    "project-file-transactions",
    "project-file-manifests",
    "data-connection-mirror-incomplete-generations",
    "data-connection-mirror-retired-generations",
    "data-connection-dataset-kernel-superseded-primitives",
    "data-connection-writeback-terminal-proposals",
    "data-connection-source-mirror-resolved-alerts",
    "data-connection-stream-resolved-alerts",
    "data-connection-stale-source-accesses",
    "agent-terminal-jobs",
    "agent-terminal-dynamic-nodes",
    "execution-attempts",
    "marketplace-installations",
    "resource-kernel-terminal-versions",
    "workflow-lineage-relationships",
    "workflow-lineage-removed-edges"
  ]) {
    assert.ok(ids.has(id), `expected retention family ${id}`);
  }
});

test("Tool Result retention uses the 90-day window, references, and discoverable Free Application history", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "tool-results");
  assert.ok(family);
  assert.equal(family.table, "platform_tool_results");
  assert.equal(family.timeColumn, "created_at");
  assert.equal(family.retentionDays, 90);
  assert.equal(family.requiresTable, "platform_tool_result_references");
  assert.equal(family.requiresAgentRunToolResultReferences, true);

  const probe = retentionFamilyProbeSql(family, true);
  assert.match(probe, /from "platform_tool_results" target/);
  assert.match(probe, /target\."created_at" < \$1::timestamptz/);
  assert.match(probe, /not exists\s*\([\s\S]*?from platform_tool_result_references ref/);
  assert.match(probe, /\(target\.organization_id, target\.space_id, target\.namespace, target\.result_id\)/);
  assert.match(probe, /target\.tool_name = 'agent.cad' and target\.resource_type = 'runtime-agent'/);
});

test("Tool Result retention cannot report a stale count before the reference migration", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "tool-results");
  const normalized = normalizeRetentionFamilyRow(family, { present: true }, {}, {
    now: NOW, exact: true, missingRequiredTable: family.requiresTable
  });
  assert.equal(normalized.status, "critical");
  assert.equal(normalized.probeStatus, "missing_required_table");
  assert.equal(normalized.missingRequiredTable, family.requiresTable);
  assert.equal(normalized.staleRows, undefined);
});

test("exact Tool Result counts use the same eligibility checks on both sides of the strict cutoff", () => {
  const family = retentionWatchFamilies.find(item => item.id === "tool-results");
  const sql = retentionFamilyProbeSql(family, true).replace(/\s+/gu, " ");
  assert.match(sql, /with eligible as not materialized .*from platform_tool_result_references ref/u);
  assert.match(sql, /count\(\*\)::bigint as stale_rows from eligible target where target\."created_at" < \$1::timestamptz/u);
  assert.match(sql, /coalesce\(expired\.oldest_at, \( select "created_at" from eligible where "created_at" >= \$1::timestamptz order by "created_at" limit 1/u);
  assert.match(sql, /order by "created_at" desc limit 1 \), expired\.newest_at\)/u);
  assert.doesNotMatch(retentionFamilyProbeSql(family), /from eligible/u);
  assert.doesNotMatch(retentionFamilyProbeSql(family, true, "target.organization_id = $2"), /from eligible/u);
});

test("legacy MCP response retention has its own short window and requires complete result references", () => {
  const family = retentionWatchFamilies.find(({ id }) => id === "transient-mcp-tool-results");
  assert.equal(family.retentionDays, 7);
  assert.equal(family.requiresAgentRunToolResultReferences, true);
  const probe = retentionFamilyProbeSql(family, true);
  assert.match(probe, /not exists\s*\([\s\S]*?from platform_tool_result_references ref/u);
  assert.match(probe, /\{result,execution,surface\}' = 'mcp'/u);
  assert.match(probe, /taskBinding.*applicationBinding/u);
  assert.match(probe, /platform_executions binding[\s\S]*?mcp\/oauth\/result-scope\//u);
});

test("retention families with scoped successors cannot classify the legacy projection schema", () => {
  const scoped = retentionWatchFamilies.filter((family) => family.requiresProjectionScope);
  assert.deepEqual(scoped.map((family) => family.id), ["transaction-ledger",
    "data-connection-dataset-kernel-superseded-primitives",
    "marketplace-dataset-kernel-superseded-primitives", "marketplace-dataset-kernel-superseded-lineage"]);
  for (const family of scoped) {
    const normalized = normalizeRetentionFamilyRow(family, { present: true }, {}, {
      now: NOW, exact: true, missingRequiredMigration: "40_base_database_storage_and_queries_public_v1.sql"
    });
    assert.equal(normalized.status, "critical");
    assert.equal(normalized.probeStatus, "missing_required_migration");
    assert.equal(normalized.staleRows, undefined);
  }
});

test("retention status decodes each large candidate once without changing scoped holds", () => {
  for (const id of ["tool-results", "transient-mcp-tool-results", "data-connection-dataset-kernel-superseded-primitives"]) {
    const family = retentionWatchFamilies.find(item => item.id === id);
    for (const exact of [false, true]) {
      const query = retentionFamilyProbeSql(family, exact, "target.organization_id = $2");
      assert.match(query, /jsonb_extract_path\(target\.payload, variadic array\[\]::text\[\]\) as body\s+offset 0/u);
      assert.ok(query.includes(family.predicate.replaceAll("{target}", "target").replaceAll(/\btarget\.payload\b/gu, "decoded.body")));
      assert.match(query, /and \(target\.organization_id = \$2\)/u);
      if (id === "transient-mcp-tool-results") {
        assert.match(family.predicate, /\{target\}\.resource_type is distinct from 'runtime-agent'/u);
        assert.match(query, /where target\.resource_type is distinct from 'runtime-agent' and/u);
      }
    }
  }
});

test("Marketplace installation retention keeps active transitions and limits cleanup to terminal history", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "marketplace-installations");
  assert.ok(family);
  assert.equal(family.table, "platform_marketplace_installations");
  assert.equal(family.timeColumn, "installed_at");
  assert.equal(family.retentionDays, 730);
  assert.match(family.predicate, /status in \('failed', 'uninstalled', 'superseded'\)/);
  assert.match(family.predicate, /active_installation\.status in \('installing', 'installed', 'uninstalling'\)/);
  assert.match(family.predicate, /sourceInstallationId/);
  assert.match(family.predicate, /supersededByInstallationId/);

  const probe = retentionFamilyProbeSql(family, true);
  assert.match(probe, /active_installation\.payload #>> '\{transition,sourceInstallationId\}' = target\.installation_id/);
  assert.match(probe, /target\."installed_at" < \$1::timestamptz/);
});

test("project-file transactions and manifests keep the exact committed windows of the default view and branches", () => {
  const families = [
    ["project-file-transactions", "committed_at"],
    ["project-file-manifests", "transaction_committed_at"]
  ];
  for (const [id, timeColumn] of families) {
    const family = retentionWatchFamilies.find((item) => item.id === id);
    assert.ok(family);
    assert.equal(family.retentionDays, 180);
    const sql = retentionFamilyProbeSql(family, true).replace(/\s+/g, " ");
    for (const alias of ["current_branch", "branch", "head", "reset", "reset_manifest"]) {
      assert.ok(sql.includes(`(${alias}.organization_id, ${alias}.space_id, ${alias}.namespace, ${alias}.project_id, ${alias}.resource_id) = (target.organization_id, target.space_id, target.namespace, target.project_id, target.resource_id)`), `${id} scope for ${alias}`);
    }
    assert.ok(sql.includes("current_branch.branch_name = 'master' and current_branch.transaction_id is not null and current_branch.transaction_committed_at is not null"));
    assert.ok(sql.includes("head.transaction_id = branch.transaction_id and head.committed_at = branch.transaction_committed_at and head.status = 'committed'"));
    assert.ok(sql.includes("reset.status = 'committed' and reset.transaction_type in ('SNAPSHOT', 'DELETE')"));
    assert.ok(sql.includes("(reset.committed_at, reset.transaction_id) <= (branch.transaction_committed_at, branch.transaction_id) order by reset.committed_at desc, reset.transaction_id desc limit 1"));
    assert.ok(sql.includes("head.transaction_id is null or boundary.transaction_id is null"));
    assert.ok(sql.includes(`branch.branch_name = 'master' or (target.${timeColumn}, target.transaction_id) <= (branch.transaction_committed_at, branch.transaction_id)`));
    assert.ok(sql.includes(`(target.${timeColumn}, target.transaction_id) >= (boundary.committed_at, boundary.transaction_id)`));
    assert.ok(sql.includes("boundary.transaction_type = 'DELETE' and boundary.file_count <> 0"));
    assert.ok(sql.includes("boundary.file_count <> ( select count(*) from platform_project_resource_file_manifests reset_manifest"));
    assert.ok(sql.includes("reset_manifest.transaction_id = boundary.transaction_id and reset_manifest.transaction_committed_at = boundary.committed_at"));
    assert.ok(sql.includes(`target."${timeColumn}" < $1::timestamptz`));
  }
});

test("project-file manifest retention uses an exact writer receipt when its transaction was already pruned", () => {
  const transactions = retentionWatchFamilies.find((item) => item.id === "project-file-transactions");
  const manifests = retentionWatchFamilies.find((item) => item.id === "project-file-manifests");
  assert.ok(transactions);
  assert.ok(manifests);
  assert.match(retentionFamilyProbeSql(transactions), /target\.status = 'committed'/);
  const sql = retentionFamilyProbeSql(manifests).replace(/\s+/g, " ");
  assert.ok(sql.includes("coalesce(( select manifest_transaction.status = 'committed'"));
  assert.ok(sql.includes("manifest_transaction.transaction_id = target.transaction_id and manifest_transaction.committed_at = target.transaction_committed_at"));
  assert.ok(sql.includes("), exists ( select 1 from platform_project_resource_file_transaction_refs transaction_ref"));
  assert.ok(sql.includes("(transaction_ref.organization_id, transaction_ref.space_id, transaction_ref.namespace, transaction_ref.project_id, transaction_ref.resource_id) = (target.organization_id, target.space_id, target.namespace, target.project_id, target.resource_id)"));
  assert.ok(sql.includes("transaction_ref.transaction_id = target.transaction_id and transaction_ref.transaction_committed_at = target.transaction_committed_at"));
});

const projectFileFamilies = ["project-file-transactions", "project-file-manifests"]
  .map((id) => retentionWatchFamilies.find((family) => family.id === id));

test("project-file publication and shared-content guards apply to status, archive, and exact deletion", () => {
  for (const family of projectFileFamilies) {
    const options = {
      schemaName: "public",
      keyColumns: ["organization_id", "space_id", "namespace", "project_id", "resource_id", "transaction_id", family.timeColumn]
    };
    for (const sql of [retentionFamilyProbeSql(family, true), retentionArchiveSelectSql(family),
      retentionArchivePreflightSql(family, options), retentionArchivedRowsDeleteSql(family, options)]) {
      assert.match(sql, /from platform_resources application/u);
      assert.match(sql, /application\.resource_id = 'project-resource\/' \|\| target\.project_id \|\| '\/' \|\| target\.resource_id/u);
      assert.match(sql, /application\.body -> 'metadata'\) -> 'freeApplicationPublication'/u);
      assert.match(sql, /application\.body -> 'metadata'\) -> 'freeApplicationPublicationHistory'/u);
      assert.match(sql, /pin_head\.committed_at is distinct from pin_receipt\.transaction_committed_at/u);
      assert.match(sql, /between \(boundary\.committed_at, boundary\.transaction_id\)\s+and \(pin_head\.committed_at, pin_receipt\.transaction_id\)/u);
      assert.match(sql, /to_jsonb\((shared_manifest|target)\) ->> 'shared_content_sha256' is (not )?null/u);
    }
  }
});

const retentionTestPostgresBin = process.env.FOUNDRY_RETENTION_TEST_PG_BIN;

function runIsolatedRetentionSql(statements, successMarker) {
  const temp = realpathSync(tmpdir());
  const prefix = join(temp, "foundry-retention-sql-");
  const root = mkdtempSync(prefix);
  const data = join(root, "data");
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/iu.test(name)));
  const options = { cwd: root, env, encoding: "utf8", timeout: 30_000, windowsHide: true };
  const binary = (name) => join(retentionTestPostgresBin, process.platform === "win32" ? `${name}.exe` : name);
  try {
    execFileSync(binary("initdb"), [
      "-D", data, "--username=retention_fixture_owner", "--auth=trust", "--locale=C", "--encoding=UTF8", "--no-sync"
    ], options);
    // Single-user mode uses the disposable directory directly and opens no listening socket.
    const result = execFileSync(binary("postgres"), ["--single", "-D", data, "-j", "-r", join(root, "postgres.log"), "postgres"], {
      ...options, input: `${statements.join("\n\n")}\n\n`
    });
    const logs = readFileSync(join(root, "postgres.log"), "utf8");
    assert.equal((result + logs).match(/\b(?:ERROR|FATAL|PANIC): [^\r\n]+/u)?.[0], undefined);
    assert.ok((result + logs).includes(successMarker));
  } finally {
    const resolved = realpathSync(root);
    assert.ok(resolved.startsWith(temp + sep) && resolved.startsWith(prefix));
    rmSync(resolved, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
  }
}

test("PostgreSQL protects discoverable CAD history across archive, old manifests and deletion", {
  skip: retentionTestPostgresBin ? false : "Set FOUNDRY_RETENTION_TEST_PG_BIN to the PostgreSQL binary directory."
}, () => {
  const family = retentionWatchFamilies.find(({ id }) => id === "tool-results");
  const transientFamily = retentionWatchFamilies.find(({ id }) => id === "transient-mcp-tool-results");
  const text = (value) => value == null ? "null" : `'${String(value).replaceAll("'", "''")}'`;
  const parameters = (sql, values) => sql.replace(/\$(\d+)/gu, (_, index) => values[Number(index) - 1]);
  const check = (sql, message) => `do $$ begin if (${sql}) is not true then raise exception ${text(message)}; end if; end $$;`;
  const cutoff = text("2026-03-21T00:00:00Z");
  const old = "2026-03-20T23:59:59Z";
  const keyColumns = ["organization_id", "space_id", "namespace", "result_id"];
  const scope = ["org", "space", "test"];
  const archiveOptions = { schemaName: "public", keyColumns };
  const fileDrawing = { sourceScope: "project_file", sourceResourceId: "drawing-resource" };
  const catalogDrawing = { sourceScope: "project", id: "catalog-drawing" };
  const cad = (operation, input = {}, drawing = fileDrawing, ok = true) => ({
    input: { actor: "actor", agentId: "agent", operation, ...input }, result: { kind: "agent_cad", ok, drawing }
  });
  const operationResult = (apiName, data, surface = "http") => ({
    result: { kind: "platform_operation_result", operation: { apiName }, execution: { surface }, ok: true, data }
  });
  const byteWindowTool = "platform.cad.jobs.result.v1";
  const byteWindow = operationResult(byteWindowTool, {
    encoding: "base64", content: "YQ==", offset: 0, returnedBytes: 1, totalBytes: 1
  });
  const queryTool = "platform.cad.query.v1";
  const query = operationResult(queryTool, { kind: "cad_read", action: "query", value: { rows: [] } }, "mcp");
  const fileListTool = "platform.projects.resource.files.list.v1";
  const fileList = operationResult(fileListTool, { items: [] });
  const uploadTool = "platform.files.upload.chunk.v1";
  const upload = operationResult(uploadTool, {
    command: { provider: "platform.files.upload.v1", action: "chunk", receiptId: "upload:chunk:0" }
  });
  const row = (id, tool, toolbox, payload, tenant = scope, timestamp = old) => {
    const agent = tool === "agent.cad";
    return `(${[...tenant, id, "project", "resource", agent ? "runtime-agent" : "upload-files", tool, toolbox,
      JSON.stringify(payload), timestamp].map(text).join(", ")})`;
  };
  const rows = [
    row("measure", "agent.cad", null, cad("measure")),
    row("candidates", "agent.cad", null, cad("boq_candidates", {}, catalogDrawing)),
    row("mpolygon", "agent.cad", null, cad("query_evidence", { table: "entities", entityType: "MPOLYGON" })),
    row("inspection", "agent.cad", null, cad("inspect", {}, { sourceSha256: "a".repeat(64) })),
    row("continued", "agent.cad", null, cad("measure", { offset: 1 })),
    row("field-projection", "agent.cad", null, cad("query_evidence", { table: "texts", fieldNames: ["text"] })),
    row("failed", "agent.cad", null, cad("measure", {}, fileDrawing, false)),
    row("malformed", "agent.cad", null, { input: [], result: true }),
    row("cad-window", byteWindowTool, "platform.cad.operations", byteWindow),
    row("cad-summary", byteWindowTool, "platform.cad.operations", operationResult(byteWindowTool, { jobId: "job" })),
    row("late-reference", byteWindowTool, "platform.cad.operations", byteWindow),
    row("query-mcp", queryTool, "platform.cad.operations", query),
    row("query-workflow", queryTool, "platform.cad.operations", operationResult(queryTool, query.result.data, "workflow")),
    row("file-list", fileListTool, "platform.projects.operations", fileList),
    row("wrong-toolbox", fileListTool, "other", fileList),
    row("chunk", uploadTool, "platform.files.operations", upload),
    row("newer", fileListTool, "platform.projects.operations", fileList, scope, "2026-04-01T00:00:00Z"),
    row("exact-cutoff", fileListTool, "platform.projects.operations", fileList, scope, "2026-03-21T00:00:00Z"),
    row("cad-window", byteWindowTool, "platform.cad.operations", byteWindow, ["other-org", "space", "test"]),
    row("cad-window", byteWindowTool, "platform.cad.operations", byteWindow, ["org", "other-space", "test"]),
    row("cad-window", byteWindowTool, "platform.cad.operations", byteWindow, ["org", "space", "other-namespace"])
  ];
  const oldArchive = parameters(retentionArchiveSelectSql({ ...family, predicate: `not ${toolResultHasReference}` }), [cutoff, "100"]);
  const archive = parameters(retentionArchiveSelectSql(family), [cutoff, "100"]);
  const archivedKeys = "(select entries from old_archive_keys)";
  const preflight = parameters(retentionArchivePreflightSql(family, archiveOptions), [cutoff, archivedKeys]);
  const remove = parameters(retentionArchivedRowsDeleteSql(family, archiveOptions), [cutoff, archivedKeys, "100"]);
  const transientArchive = parameters(retentionArchiveSelectSql(transientFamily), [cutoff, "100"]);
  const transientPreflight = parameters(retentionArchivePreflightSql(transientFamily, archiveOptions), [cutoff, archivedKeys]);
  const transientRemove = parameters(retentionArchivedRowsDeleteSql(transientFamily, archiveOptions), [cutoff, archivedKeys, "100"]);
  const probe = parameters(retentionFamilyProbeSql(family, true), [cutoff]);
  const review = (limit) => parameters(toolResultRetentionReviewSql, [...scope.map(text), cutoff, String(limit)]);
  const retainedIds = "'exact-cutoff','inspection','late-reference','measure','mpolygon','newer','candidates','query-mcp'";
  runIsolatedRetentionSql([
    "begin;",
    `create table platform_tool_results (
      organization_id text, space_id text, namespace text, result_id text,
      project_id text, resource_id text, resource_type text, tool_name text, toolbox_id text,
      payload jsonb not null, created_at timestamptz not null,
      primary key (organization_id, space_id, namespace, result_id)
    );`,
    `create table platform_tool_result_references (
      organization_id text, space_id text, namespace text, result_id text, owner_kind text,
      foreign key (organization_id, space_id, namespace, result_id)
        references platform_tool_results (organization_id, space_id, namespace, result_id) on delete restrict
    );`,
    `create table platform_executions (
      organization_id text, space_id text, namespace text, execution_id text, kind_id text,
      primary key (organization_id, space_id, namespace, execution_id)
    );`,
    `insert into platform_tool_results values ${rows.join(",\n")};`,
    `insert into platform_tool_result_references values
      ('other-org','space','test','cad-window','saved_task'),
      ('org','other-space','test','cad-window','application_state'),
      ('org','space','other-namespace','cad-window','drawing_result');`,
    `create temp table old_archive_keys as
      select jsonb_agg(jsonb_build_object('ordinal', ordinal, 'row_sha256', row_sha256, 'row_key', jsonb_build_object(
        'organization_id', row_json::jsonb ->> 'organization_id', 'space_id', row_json::jsonb ->> 'space_id',
        'namespace', row_json::jsonb ->> 'namespace', 'result_id', row_json::jsonb ->> 'result_id'))) as entries
      from (select *, row_number() over () as ordinal from (${oldArchive}) exported) keys;`,
    "insert into platform_tool_result_references values ('org','space','test','late-reference','agent_run');",
    `create temp table current_probe as ${probe};`,
    `create temp table current_archive as ${archive};`,
    check("select stale_rows = 10 from current_probe", "General Tool Result retention included the dedicated MCP family"),
    check(`select count(*) = 10 and bool_and((row_json::jsonb ->> 'result_id') not in (${retainedIds})) from current_archive`,
      "Current archive included a protected row"),
    check(`select count(*) = 1 and bool_and(row_json::jsonb ->> 'result_id' = 'query-mcp') from (${transientArchive}) mcp`,
      "Transient archive included evidence from another surface or an upload write"),
    `create temp table reviewed as ${review(100)};`,
    check("select sum(rows) = 16 and not bool_or(has_more) and min(payload_bytes) > 0 from reviewed", "Review escaped its age or tenant scope"),
    check("select rows = 4 from reviewed where evidence = 'free_application_history'", "Free Application results were not recognized"),
    check("select rows = 1 from reviewed where category = 'cad_result_byte_window' and evidence = 'referenced'", "Late Agent reference was not recognized"),
    check("select rows = 1 from reviewed where category = 'cad_result_byte_window' and evidence = 'project_or_resource'", "Foreign reference or CAD summary affected the utility window"),
    check("select count(*) = 2 from reviewed where category = 'cad_query_snapshot' and evidence in ('project_or_resource', 'agent_or_application')",
      "The same CAD query shape did not retain both evidence classifications"),
    check("select sum(rows) = 2 from reviewed where category in ('upload_chunk_receipt', 'project_file_list_snapshot') and evidence = 'project_or_resource'",
      "Upload and file listing snapshots lost their project scope classification"),
    check(`select sum(rows) = 2 and bool_and(has_more) from (${review(2)}) bounded`, "Review exceeded its row limit or failed to flag more rows"),
    "update platform_tool_results set payload = payload || '{\"changed\":true}'::jsonb where result_id = 'continued';",
    check(`select count(*) = 16 and count(*) filter (where state = 'protected') = 6
      and count(*) filter (where state = 'changed') = 1 from (${preflight}) reconciled`,
      "Old archive rows lost the current predicate or seal recheck"),
    "savepoint snapshot_reference;",
    `insert into platform_tool_results values
      ${row("kept", "agent.cad", null, cad("measure", { previousToolCalls: [null, {}, { resultRef: { resultId: "field-projection" } }] }))},
      ${row("other", "agent.cad", null, cad("measure", { previousToolCalls: [{ resultRef: { resultId: "failed" } }] }), ["org", "space", "other"])},
      ${row("bad-shape", "agent.cad", null, cad("measure", { previousToolCalls: { resultRef: { resultId: "failed" } } }))};`,
    check(`select count(*) filter (where state = 'protected') = 7 from (${preflight}) scanned`,
      "Preflight did not preserve exactly the scoped previous call"),
    `${remove};`,
    check("select count(*) = 1 and min(result_id) = 'field-projection' from platform_tool_results where result_id in ('failed','field-projection')",
      "The scoped previous call was lost or a malformed or foreign snapshot protected unrelated evidence"),
    "rollback to savepoint snapshot_reference;",
    `${remove};`,
    check(`select count(*) = 9 and count(*) filter (where result_id in (${retainedIds}, 'continued')) = 9
      from platform_tool_results where (organization_id, space_id, namespace) = ('org','space','test')`,
      "Manifest deletion removed protected, changed or recent evidence"),
    "insert into platform_tool_result_references values ('org','space','test','query-mcp','saved_task');",
    check(`select count(*) filter (where state = 'eligible') = 0 from (${transientPreflight}) reconciled`,
      "Transient enforcement ignored a reference added after archive"),
    `${transientRemove};`,
    check("select count(*) = 1 from platform_tool_results where result_id = 'query-mcp'", "A referenced MCP result was deleted"),
    "delete from platform_tool_result_references where result_id = 'query-mcp';",
    "insert into platform_executions values ('org','space','test','mcp/oauth/result-scope/query-mcp','mcp.oauth.result-scope');",
    `${transientRemove};`,
    check("select count(*) = 1 from platform_tool_results where result_id = 'query-mcp'", "A result with a persisted MCP binding was deleted"),
    "delete from platform_executions where execution_id = 'mcp/oauth/result-scope/query-mcp';",
    `${transientRemove};`,
    check("select count(*) = 0 from platform_tool_results where result_id = 'query-mcp'", "Unreferenced archived MCP result survived deletion"),
    check("select count(*) = 3 from platform_tool_results where (organization_id, space_id, namespace) <> ('org','space','test')",
      "Manifest or reference crossed tenant scope"),
    "rollback;",
    "select 'tool_result_retention_fixture_passed';"
  ], "tool_result_retention_fixture_passed");
});

test("project-file retention preserves published replay across recorded archives and shared-content migration", {
  skip: retentionTestPostgresBin ? false : "Set FOUNDRY_RETENTION_TEST_PG_BIN to the PostgreSQL binary directory."
}, () => {
  const text = (value) => `'${String(value).replaceAll("'", "''")}'`;
  const array = (ids) => `array[${ids.toSorted().map(text).join(", ")}]::text[]`;
  const check = (condition, message) => `do $assert$ begin
    if (${condition}) is not true then raise exception using message = ${text(message)}; end if;
  end $assert$;`;
  const scopeColumns = ["organization_id", "space_id", "namespace", "project_id", "resource_id"];
  const scope = scopeColumns.join(", ");
  const scopeTypes = scopeColumns.map((column) => `${column} text not null`).join(", ");
  const cutoff = "timestamptz '2026-02-01'";
  const sha = "a".repeat(64);
  const sharedBytes = "convert_to('fixture byte content', 'UTF8')";
  const sharedSha = `encode(sha256(${sharedBytes}), 'hex')`;
  const replay = ["history-reset", "history-source", "history-artifact", "current-delete", "current-source", "current-artifact"];
  const superseded = ["obsolete", "gap", "shared", "unreferenced"];
  const resource = "organization_id = 'org-a' and space_id = 'space-a' and resource_id = 'project-resource/project/app'";
  const primary = "organization_id = 'org-a' and space_id = 'space-a' and resource_id = 'app'";
  const receipt = (version, sourceTransactionId, transactionId) => ({
    schemaVersion: 1, version, sourceTransactionId, artifact: { fileId: transactionId, transactionId, sha256: sha }
  });
  const current = receipt(2, "current-source", "current-artifact");
  const historic = receipt(1, "history-source", "history-artifact");
  const writeReceipts = (publication, history) => `update platform_resources set body = jsonb_set(body, '{metadata}',
    ${text(JSON.stringify({ freeApplicationPublication: publication, freeApplicationPublicationHistory: history }))}::jsonb)
    where ${resource};`;
  const fixture = [`
    create table platform_resources (${scopeTypes}, kind_id text, status text, body jsonb, metadata jsonb,
      primary key (organization_id, space_id, namespace, resource_id));
    create table platform_project_resource_file_transactions (${scopeTypes}, transaction_id text, committed_at timestamptz,
      status text, transaction_type text, file_count integer, primary key (${scope}, transaction_id, committed_at))
      partition by range (committed_at);
    create table fixture_transactions partition of platform_project_resource_file_transactions default;
    create table platform_project_resource_file_transaction_refs (${scopeTypes}, transaction_id text, transaction_committed_at timestamptz,
      primary key (${scope}, transaction_id));
    create table platform_project_resource_file_manifests (${scopeTypes}, transaction_id text, transaction_committed_at timestamptz,
      file_id text, sha256 text, storage_kind text not null, blob_metadata jsonb not null,
      primary key (${scope}, transaction_id, transaction_committed_at, file_id))
      partition by range (transaction_committed_at);
    create table fixture_manifests partition of platform_project_resource_file_manifests default;
    create function pg_temp.probe_manifest_json(manifest platform_project_resource_file_manifests) returns jsonb
    language plpgsql as $guard$
    begin
      if manifest.storage_kind = 'blob-ref' or manifest.blob_metadata ? 'inlineContentBase64' then
        raise exception 'Retention scan converted legacy manifest % to JSON', manifest.transaction_id;
      end if;
      return pg_catalog.to_jsonb(manifest);
    end
    $guard$;
    create table platform_project_resource_file_branches (${scopeTypes}, branch_name text, transaction_id text, transaction_committed_at timestamptz);
    create temp table fixture_scopes as select organization_id, space_id, 'files'::text as namespace,
      'project'::text as project_id, resource_id from (values
      ('org-a','space-a','app'), ('org-b','space-a','app'), ('org-a','space-b','app'), ('org-a','space-a','dataset')
    ) s(organization_id, space_id, resource_id);
    insert into platform_resources
      select organization_id, space_id, namespace, project_id, 'project-resource/' || project_id || '/' || resource_id,
        'platform.project-resource', 'active', jsonb_build_object('resourceType',
          case when resource_id = 'app' then 'runtime-free-application' else 'dataset' end),
        '{"freeApplicationPublication":{"sourceTransactionId":"projection-must-not-pin"}}'
      from fixture_scopes;
    insert into platform_project_resource_file_transactions
      select ${scope}, id, date::timestamptz, 'committed', kind, (kind <> 'DELETE')::integer
      from fixture_scopes cross join (values
        ('obsolete', '2025-01-01', 'SNAPSHOT'), ('history-reset', '2025-02-01', 'SNAPSHOT'),
        ('history-source', '2025-03-01', 'APPEND'), ('history-artifact', '2025-04-01', 'APPEND'),
        ('gap', '2025-05-01', 'APPEND'), ('current-delete', '2025-06-01', 'DELETE'),
        ('current-source', '2025-06-01', 'APPEND'), ('current-artifact', '2025-07-01', 'APPEND'),
        ('shared', '2025-08-01', 'APPEND'), ('unreferenced', '2025-09-01', 'APPEND'),
        ('head', '2026-01-01', 'SNAPSHOT')
      ) f(id, date, kind);
    insert into platform_project_resource_file_transaction_refs
      select ${scope}, transaction_id, committed_at from platform_project_resource_file_transactions;
    insert into platform_project_resource_file_manifests
      select ${scope}, transaction_id, committed_at, transaction_id, '${sha}',
        case when transaction_id = 'obsolete' then 'blob-ref' else 'postgres-bytea' end,
        case when transaction_id = 'gap' then jsonb_build_object('inlineContentBase64', repeat('eHh4', 16384)) else '{}'::jsonb end
      from platform_project_resource_file_transactions where file_count = 1;
    insert into platform_project_resource_file_branches
      select ${scope}, 'master', transaction_id, committed_at
      from platform_project_resource_file_transactions where transaction_id = 'head';
    begin;`];

  // Instrument the shared-content probe while letting the exporter serialize selected archive rows normally.
  const withManifestProbe = (sql) => sql.replace(
    /to_jsonb\((target|shared_manifest)\)(?= ->> 'shared_content_sha256')/gu, "pg_temp.probe_manifest_json($1)"
  );
  for (const [index, family] of projectFileFamilies.entries()) {
    const isManifest = family.id === "project-file-manifests";
    const rowIds = (ids) => array(isManifest ? ids.filter((id) => id !== "current-delete") : ids);
    const archive = withManifestProbe(retentionArchiveSelectSql(family)).replace("$1", cutoff).replace("$2", "100");
    const probe = withManifestProbe(retentionFamilyProbeSql(family, true)).replace("$1", cutoff);
    const keys = {
      schemaName: "public",
      keyColumns: [...scopeColumns, "transaction_id", family.timeColumn, ...(isManifest ? ["file_id"] : [])]
    };
    const recorded = `recorded_project_files_${index}`;
    const recordArchive = `create temp table ${recorded} as
      select row_number() over (order by row_json)::int as ordinal, row_json::jsonb as row_key, row_sha256 from (${archive}) a;`;
    const recordedKeys = `(select jsonb_agg(to_jsonb(rows)) from ${recorded} rows
      where rows.row_key @> '{"organization_id":"org-a","space_id":"space-a","resource_id":"app"}')`;
    const withRecordedKeys = (sql) => withManifestProbe(sql).replace("$1", cutoff).replace("$2", recordedKeys).replace("$3", "100");
    const preflight = withRecordedKeys(retentionArchivePreflightSql(family, keys));
    const deleteArchived = withRecordedKeys(retentionArchivedRowsDeleteSql(family, keys));
    const archiveIds = (org = "org-a", space = "space-a", id = "app") => `array(
      select row_json::jsonb ->> 'transaction_id' from (${archive}) a
      where row_json::jsonb @> ${text(JSON.stringify({ organization_id: org, space_id: space, resource_id: id }))}::jsonb order by 1)`;
    const protectedIds = `array(select a.row_key ->> 'transaction_id'
      from (${preflight}) p join ${recorded} a using (ordinal) where p.state = 'protected' order by 1)`;
    const phase = (statement, expected, message) => [statement, check(`${archiveIds()} = ${rowIds(expected)}`, family.id + " " + message)];
    const allOld = [...replay, ...superseded];
    fixture.push(
      "savepoint family_case;",
      recordArchive,
      ...phase(writeReceipts(current, [historic]), superseded, "protects current and history windows on the old schema"),
      check(`(select stale_rows from (${probe}) p) = (select count(*) from (${archive}) a)`,
        "exact status and archive agree on the four resource scopes"),
      check(`${protectedIds} = ${rowIds(replay)}`, "exact preflight protects rows recorded before publication"),
      check(`${archiveIds("org-b")} = ${rowIds(allOld)} and ${archiveIds("org-a", "space-b")} = ${rowIds(allOld)}`, "same-key other tenants are independent"),
      ...phase(writeReceipts({ ...current, sourceTransactionId: historic.sourceTransactionId }, []),
        [...superseded, "history-artifact"], "protects source and artifact windows across different resets"),
      ...phase(writeReceipts(undefined, [{ artifact: historic.artifact }]), [], "fails closed on a missing live history source"),
      `update platform_resources set body = jsonb_set(body, '{metadata}',
        '{"freeApplicationPublicationHistory":"invalid"}'::jsonb)
        where ${resource.replace("project/app", "project/dataset")};`,
      check(`${archiveIds("org-a", "space-a", "dataset")} = ${rowIds(allOld)}`, "malformed metadata on a different resource type does not pin"),
      ...phase(writeReceipts(undefined, [historic]), [...superseded, ...replay.filter((id) => id.startsWith("current"))], "keeps history even with no current publication"),
      ...phase(writeReceipts({ ...current, sourceTransactionId: "missing" }, [historic]), [], "fails closed on an unresolved source transaction"),
      ...phase(writeReceipts({ ...current, artifact: { ...current.artifact, sha256: "b".repeat(64) } }, [historic]), [], "fails closed on an inconsistent artifact seal"),
      writeReceipts(current, [{ ...historic, version: current.version, sourceFiles: [{ fileId: "history-source" }] }]),
      ...phase(`update platform_resources set status = 'archived' where ${resource};`, superseded, "keeps both same-version receipts and supports soft restore"),
      "savepoint bad_receipt;",
      ...phase(`update platform_project_resource_file_transaction_refs set transaction_committed_at = transaction_committed_at + interval '1 microsecond'
        where ${primary} and transaction_id = 'current-source';`, [], "fails closed when the writer receipt and committed pin disagree"),
      "rollback to bad_receipt;",
      "savepoint incomplete_reset;",
      ...phase(`delete from platform_project_resource_file_manifests where ${primary} and transaction_id = 'history-reset';`, [], "fails closed on an incomplete reset"),
      "rollback to incomplete_reset;",
      "savepoint missing_window_tx;",
      ...phase(`insert into platform_project_resource_file_transaction_refs values
        ('org-a','space-a','files','project','app','missing-middle','2025-02-15');`, [], "fails closed on a missing transaction inside the recorded window"),
      "rollback to missing_window_tx;",
      `${retentionArchiveProjectFileLockSql().replace("$1", recordedKeys)};`,
      `${deleteArchived};`,
      check(`array(select transaction_id from ${family.table} where ${primary} order by 1) = ${rowIds([...replay, "head"])}`,
        "exact DELETE skips the current and historical pins from an older matching archive"),
      "rollback to family_case;"
    );
    fixture.push(
      "savepoint shared_case;",
      `create table platform_project_resource_file_contents (${scopeTypes}, sha256 text, content bytea not null,
        primary key (${scope}, sha256), check (encode(sha256(content), 'hex') = sha256));
      alter table platform_project_resource_file_manifests add column shared_content_sha256 text,
        add check (shared_content_sha256 is null or (storage_kind = 'postgres-bytea' and shared_content_sha256 = sha256
          and not blob_metadata ? 'inlineContentBase64')),
        add foreign key (${scope}, shared_content_sha256) references platform_project_resource_file_contents (${scope}, sha256);
      insert into platform_project_resource_file_contents values ('org-a','space-a','files','project','app',${sharedSha},${sharedBytes});`,
      recordArchive,
      ...phase(`update platform_project_resource_file_manifests set sha256 = ${sharedSha}, shared_content_sha256 = ${sharedSha}
        where ${primary} and transaction_id = 'shared';`, allOld.filter((id) => id !== "shared"), "skips its exact shared-content dependency"),
      check(`${protectedIds} = ${array(["shared"])} and ${archiveIds("org-b")} = ${rowIds(allOld)}`,
        "shared content cannot authorize an exact delete or change another tenant's matching row"),
      `${deleteArchived};`,
      check(`array(select transaction_id from ${family.table} where ${primary} order by 1) = ${array(["head", "shared"])}`,
        "exact DELETE preserves the shared dependency while removing eligible legacy rows"),
      "rollback to shared_case;"
    );
    if (isManifest) {
      const definition = projectFileManifestArchiveDefinition(family);
      const grouped = retentionFamilyProbeSql(definition, true).replace("$1", cutoff);
      const byFile = retentionFamilyProbeSql(definition, true, "true").replace("$1", cutoff);
      fixture.push(
        "savepoint manifest_counts;",
        `create temp table baseline_counts as ${grouped};`,
        `insert into platform_project_resource_file_manifests
          select ${scope}, transaction_id, transaction_committed_at, 'second-file', sha256, storage_kind, blob_metadata
          from platform_project_resource_file_manifests where ${primary} and transaction_id = 'obsolete';`,
        check(`(select stale_rows from (${grouped}) g) = (select stale_rows + 1 from baseline_counts)`,
          "a second file on the same eligible transaction counts independently"),
        check(`(select to_jsonb(g) from (${grouped}) g) = (select to_jsonb(f) from (${byFile}) f)`,
          "grouped archive probe matches per-file eligibility, cutoffs and timestamps"),
        "rollback to manifest_counts;"
      );
    }
  }
  fixture.push("rollback;", "select 'project_file_retention_fixture_passed';");
  runIsolatedRetentionSql(fixture, "project_file_retention_fixture_passed");
});

test("Resource Kernel retention keeps the current head and only ages terminal project-resource history", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "resource-kernel-terminal-versions");
  assert.ok(family);
  assert.equal(family.table, "platform_resource_versions");
  assert.equal(family.timeColumn, "changed_at");
  assert.equal(family.retentionDays, 730);
  assert.match(family.predicate, /kind_id = 'platform\.project-resource'/);
  assert.match(family.predicate, /current_resource\.status in \('archived', 'deleted'\)/);
  assert.match(family.predicate, /current_resource\.revision > \{target\}\.revision/);

  const probe = retentionFamilyProbeSql(family, true);
  assert.match(probe, /current_resource\.resource_id = target\.resource_id/);
  assert.match(probe, /current_resource\.revision > target\.revision/);
  assert.match(probe, /target\."changed_at" < \$1::timestamptz/);
});

test("Data Connection Dataset Kernel retention requires a later ready projection in the same dataset and Mirror scope", () => {
  const family = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-dataset-kernel-superseded-primitives"
  );
  assert.ok(family);
  assert.equal(family.table, "platform_dataset_kernel_primitives");
  assert.equal(family.timeColumn, "created_at");
  assert.equal(family.retentionDays, 30);
  assert.match(family.predicate, /payload_source_provider = 'data_connection_mirror'/);
  const probe = retentionFamilyProbeSql(family, true);
  assert.match(probe, /successor\.dataset_id, successor\.dataset_scope\) =\s+\(target\.organization_id, target\.space_id, target\.namespace, target\.payload_dataset_id,\s+public\.platform_dataset_kernel_dataset_scope\(\(decoded\.body -> 'dataset'\)\)\)/);
  assert.match(probe, /platform_dataset_kernel_dataset_scope\(active_view\.payload -> 'dataset'\) = successor\.dataset_scope/);
  assert.match(probe, /platform_dataset_kernel_dataset_scope\(transaction_proof\.payload -> 'dataset'\) = successor\.dataset_scope/);
  assert.match(probe, /transaction_proof\.payload #> '\{source,mirrorId\}' = \(decoded\.body #> '\{source,mirrorId\}'\)/);
  assert.match(probe, /successor\.provider = 'data_connection_mirror'/);
  assert.match(probe, /successor\.projection_status = 'ready'/);
  assert.match(probe, /successor\.created_at > greatest\(target\.created_at, target\.updated_at\)/);
  assert.match(probe, /successor\.dataset_transaction_id <> target\.payload_transaction_id/);
  assert.match(probe, /active_view\.payload_transaction_id = target\.payload_transaction_id/);
  assert.match(probe, /sibling\.base_generation_id is not distinct from current_head\.active_generation_id/);
});

test("retention planner settings are isolated from later family probes", async () => {
  const transactions = retentionWatchFamilies.find(({ id }) => id === "transaction-ledger");
  const mirror = retentionWatchFamilies.find(({ id }) => id === "data-connection-dataset-kernel-superseded-primitives");
  const marketplace = retentionWatchFamilies.find(({ id }) => id === "marketplace-dataset-kernel-superseded-primitives");
  const savepoint = "savepoint retention_family_probe";
  const timeout = "select set_config('statement_timeout', $1, true)";
  const restore = "rollback to savepoint retention_family_probe";
  const release = "release savepoint retention_family_probe";

  for (const { exact, timesOut } of [
    { exact: false, timesOut: false },
    { exact: false, timesOut: true },
    { exact: true, timesOut: false },
    { exact: true, timesOut: true }
  ]) {
    const transactionSql = retentionFamilyProbeSql(transactions, exact);
    const mirrorSql = retentionFamilyProbeSql(mirror, exact);
    const marketplaceSql = retentionFamilyProbeSql(marketplace, exact);
    const statements = [];
    const client = {
      async query(sql) {
        if (sql.startsWith("with watched(table_name)")) {
          return { rows: [transactions, mirror].map(({ table }) => ({ table_name: table, present: true })) };
        }
        if (sql.includes("to_regprocedure(")) return { rows: [{ available: true }] };
        statements.push(sql);
        if (sql === mirrorSql && timesOut) throw Object.assign(new Error("Query timed out"), { code: "57014" });
        return { rows: [{ stale_exists: true, stale_rows: exact ? 1 : null }] };
      }
    };

    const status = await readPostgresRetentionStatus(client, {
      exact,
      now: NOW,
      familyIds: [transactions.id, mirror.id, marketplace.id]
    });

    assert.deepEqual(statements, [
      savepoint, timeout, ...(exact ? ["set local jit = off", "set local enable_nestloop = off"] : []),
      transactionSql, ...(exact ? [restore] : []), release,
      savepoint, timeout, "set local jit = off",
      ...(exact ? ["set local enable_nestloop = off"] : []), mirrorSql, restore, release,
      savepoint, timeout, marketplaceSql, release
    ]);
    assert.equal(status.summary.timedOutFamilies, timesOut ? 1 : 0);
  }
});

test("Marketplace Dataset Kernel retention keeps the current proof chain and shortens operational history", () => {
  const primitives = retentionWatchFamilies.find((item) =>
    item.id === "marketplace-dataset-kernel-superseded-primitives"
  );
  const lineage = retentionWatchFamilies.find((item) =>
    item.id === "marketplace-dataset-kernel-superseded-lineage"
  );
  assert.ok(primitives);
  assert.ok(lineage);
  assert.equal(primitives.retentionDays, 1);
  assert.equal(lineage.retentionDays, 1);
  assert.match(primitives.predicate, /payload_source_provider = 'marketplace_installation'/);

  const primitiveProbe = retentionFamilyProbeSql(primitives, true);
  const lineageProbe = retentionFamilyProbeSql(lineage, true);
  for (const sql of [primitiveProbe, lineageProbe]) {
    assert.match(sql, /platform_dataset_kernel_dataset_scope\(\(active_view\.payload -> 'dataset'\)\) =/u);
    assert.match(sql, /active_view\.updated_at > greatest\(target\.created_at, target\.updated_at\)/u);
    assert.match(sql, /projection_head\.dataset_id, projection_head\.dataset_scope\)/u);
    assert.doesNotMatch(sql, /\{target\}/u);
  }
  assert.match(primitiveProbe, /active_view\.payload_transaction_id = target\.payload_transaction_id/);
  assert.match(primitiveProbe, /projection_head\.dataset_transaction_id = target\.payload_transaction_id/u);
  assert.match(lineageProbe, /jsonb_array_elements\(case when jsonb_typeof\(decoded\.body -> 'downstream'\) = 'array'/u);
  assert.match(lineageProbe, /platform_dataset_kernel_dataset_scope\(downstream\.dataset\)/u);
  assert.match(lineageProbe, /upstream\.source ->> 'provider' = 'marketplace_installation'/u);
  assert.match(lineageProbe, /upstream\.source ->> 'runId' = active_view\.payload_transaction_id/u);
  assert.match(lineageProbe, /upstream\.source ->> 'runId' = projection_head\.dataset_transaction_id/u);
});

test("retired Data Connection physical families cannot return to retention policy", () => {
  assert.equal(retentionWatchFamilies.some((item) => item.area === "data-connection-legacy"), false);
  assert.equal(retentionWatchFamilies.some((item) => item.table.includes("mirrored_dataset_row")), false);
});

test("Data Connection immutable generation retention separates abandoned staging from retired history", () => {
  const incomplete = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-mirror-incomplete-generations"
  );
  const retired = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-mirror-retired-generations"
  );
  assert.ok(incomplete);
  assert.ok(retired);
  assert.equal(incomplete.table, "platform_data_connection_mirror_generations");
  assert.equal(incomplete.timeColumn, "expires_at");
  assert.equal(incomplete.retentionDays, 0);
  assert.match(incomplete.predicate, /status in \('staging', 'sealed', 'aborted'\)/);
  assert.match(incomplete.recommendedAction, /foreign-key cascade/);
  assert.equal(retired.table, "platform_data_connection_mirror_generations");
  assert.equal(retired.timeColumn, "retired_at");
  assert.equal(retired.retentionDays, 30);
  assert.match(retired.predicate, /status = 'retired'/);
  assert.match(retired.predicate, /not exists/);
  assert.match(retired.predicate, /platform_data_connection_mirror_heads/);

  assert.match(retentionFamilyProbeSql(incomplete, true), /target\."expires_at" < \$1::timestamptz/);
  assert.match(retentionFamilyProbeSql(retired, true), /not exists/);
});

test("retired Mirror retention keeps exact events used by a sibling that can still publish", () => {
  const retired = retentionWatchFamilies.find((item) => item.id === "data-connection-mirror-retired-generations");
  assert.ok(retired);
  const sql = retentionFamilyProbeSql(retired).replace(/\s+/g, " ");
  assert.ok(sql.includes("from platform_data_connection_mirror_generations sibling left join platform_data_connection_mirror_heads current_head using (organization_id, space_id, namespace, mirror_id)"));
  assert.ok(sql.includes("join platform_data_connection_mirror_generation_events source_event using (organization_id, space_id, namespace, mirror_id)"));
  assert.ok(sql.includes("(sibling.organization_id, sibling.space_id, sibling.namespace, sibling.mirror_id, sibling.generation_id, source_event.row_id)"));
  assert.ok(sql.includes("sibling_row.target_dataset_id = source_event.target_dataset_id and sibling_row.latest_event_id = source_event.event_id"));
  assert.ok(sql.includes("(source_event.organization_id, source_event.space_id, source_event.namespace, source_event.mirror_id, source_event.generation_id) = (target.organization_id, target.space_id, target.namespace, target.mirror_id, target.generation_id)"));
  assert.ok(sql.includes("sibling.status in ('staging', 'sealed') and sibling.base_generation_id is not distinct from current_head.active_generation_id"));
});

test("retired Mirror proof lookups use the full journal key and still match exact replay evidence", () => {
  const retired = retentionWatchFamilies.find((item) => item.id === "data-connection-mirror-retired-generations");
  const sql = retentionFamilyProbeSql(retired).replace(/\s+/g, " ");
  assert.ok(sql.includes("(source_event.organization_id, source_event.space_id, source_event.namespace, source_event.mirror_id, source_event.generation_id, source_event.event_id) = (target.organization_id, target.space_id, target.namespace, target.mirror_id, target.generation_id, proof.payload #>> '{dataConnectionRowEventReference,eventId}')"));
  assert.ok(sql.includes("coalesce(proof.payload #>> '{dataConnectionRowEventReference,namespace}', proof.namespace)"));
  assert.ok(sql.includes("source_event.operation, source_event.content_digest, source_event.source_id) offset 0"));
});

test("Data Connection current-state retention excludes active and retryable work", () => {
  const proposals = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-writeback-terminal-proposals"
  );
  const sourceAlerts = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-source-mirror-resolved-alerts"
  );
  const streamAlerts = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-stream-resolved-alerts"
  );
  const sourceAccesses = retentionWatchFamilies.find((item) =>
    item.id === "data-connection-stale-source-accesses"
  );

  assert.ok(proposals);
  assert.equal(proposals.table, "platform_data_connection_writeback_proposals");
  assert.equal(proposals.timeColumn, "updated_at");
  assert.equal(proposals.retentionDays, 2_555);
  assert.equal(proposals.predicate, "status in ('rejected', 'blocked', 'execution_recorded')");
  assert.doesNotMatch(proposals.predicate, /dry_run_ready|approved|execution_failed/);

  for (const family of [sourceAlerts, streamAlerts]) {
    assert.ok(family);
    assert.equal(family.timeColumn, "resolved_at");
    assert.equal(family.retentionDays, 365);
    assert.equal(family.predicate, "status = 'resolved' and resolved_at is not null");
  }

  assert.ok(sourceAccesses);
  assert.equal(sourceAccesses.table, "platform_data_connection_source_accesses");
  assert.equal(sourceAccesses.timeColumn, "last_viewed_at");
  assert.equal(sourceAccesses.retentionDays, 365);

  assert.match(retentionFamilyProbeSql(proposals, true), /status in \('rejected', 'blocked', 'execution_recorded'\)/);
  assert.match(retentionFamilyProbeSql(sourceAlerts, true), /target\."resolved_at" < \$1::timestamptz/);
  assert.match(retentionFamilyProbeSql(sourceAccesses, true), /target\."last_viewed_at" < \$1::timestamptz/);
});

test("support contact retention expires unpurged PII at its explicit expiry timestamp", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "support-admin-contact-requests");
  assert.ok(family);
  assert.equal(family.table, "platform_admin_contact_requests");
  assert.equal(family.timeColumn, "expires_at");
  assert.equal(family.retentionDays, 0);
  assert.equal(family.predicate, "purged_at is null");
});

test("Auth retention watches historical sessions and audit events only", () => {
  const sessionFamily = retentionWatchFamilies.find((item) => item.id === "auth-sessions");
  const eventFamily = retentionWatchFamilies.find((item) => item.id === "auth-events");
  const retainedTables = new Set(retentionWatchFamilies.map((item) => item.table));
  assert.ok(sessionFamily);
  assert.ok(eventFamily);

  assert.equal(sessionFamily.table, "platform_auth_sessions");
  assert.equal(sessionFamily.timeColumn, "expires_at");
  assert.equal(sessionFamily.retentionDays, 90);
  assert.equal(sessionFamily.partitionChildPrefix, "platform_auth_sessions");
  assert.equal(eventFamily.table, "platform_auth_events");
  assert.equal(eventFamily.timeColumn, "created_at");
  assert.equal(eventFamily.retentionDays, 365);
  assert.equal(eventFamily.partitionChildPrefix, "platform_auth_events");
  assert.equal(retainedTables.has("platform_auth_users"), false);
  assert.equal(retainedTables.has("platform_auth_groups"), false);
  assert.equal(retainedTables.has("platform_auth_api_keys"), false);
});

test("retentionFamilyProbeSql uses bounded stale probes and optional exact counts", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "agent-terminal-jobs");
  assert.ok(family);

  const bounded = retentionFamilyProbeSql(family);
  assert.match(bounded, /null::timestamptz as oldest_at/);
  assert.match(bounded, /exists \(/);
  assert.match(bounded, /limit 1/);
  assert.match(bounded, /null::bigint as stale_rows/);
  assert.doesNotMatch(bounded, /min\(target\."terminal_at"\)/);
  assert.doesNotMatch(bounded, /max\(target\."terminal_at"\)/);
  assert.doesNotMatch(bounded, /count\(\*\) filter/);

  const exact = retentionFamilyProbeSql(family, true);
  assert.match(exact, /min\(target\."terminal_at"\)/);
  assert.match(exact, /count\(\*\) filter \(where target\."terminal_at" < \$1::timestamptz\)::bigint/);
  assert.match(exact, /stale_rows > 0 as stale_exists/);
  const manifests = retentionWatchFamilies.find((item) => item.id === "project-file-manifests");
  assert.ok(manifests);
  assert.equal(retentionFamilyProbeSql(manifests, true).match(/platform_project_resource_file_branches current_branch/g)?.length, 1);
});

test("exact shared manifest checks evaluate history once per scoped transaction and count its files", () => {
  const base = retentionWatchFamilies.find(item => item.id === "project-file-manifests");
  const archive = projectFileManifestArchiveDefinition(base);
  const grouped = retentionFamilyProbeSql(archive, true).replace(/\s+/g, " ");
  assert.match(grouped, /group by organization_id, space_id, namespace, project_id, resource_id, transaction_id, transaction_committed_at/);
  assert.match(grouped, /coalesce\(sum\(target.manifest_count\) filter \(where target\."transaction_committed_at" < \$1::timestamptz\), 0\)::bigint/);
  assert.match(grouped, /platform_project_resource_file_transaction_refs transaction_ref/);
  assert.match(grouped, /platform_project_resource_file_branches current_branch/);
  assert.match(grouped, /freeApplicationPublicationHistory/);
  const ordinary = retentionFamilyProbeSql(base, true).replace(/\s+/g, " ");
  assert.match(ordinary, /manifest_groups as materialized .*to_jsonb\(target\) ->> 'shared_content_sha256'.* group by organization_id/u);
  assert.doesNotMatch(grouped, /to_jsonb\(target\) ->> 'shared_content_sha256'/u);
  assert.match(ordinary, /sum\(target\.manifest_count\) filter/u);
  for (const sql of [
    retentionFamilyProbeSql(base, false),
    retentionFamilyProbeSql(base, true, "target.file_id = $2"),
    retentionFamilyProbeSql(archive, false),
    retentionFamilyProbeSql(archive, true, "target.file_id = $2"),
    retentionFamilyProbeSql({ ...archive, predicate: archive.predicate + " and {target}.file_id is not null" }, true)
  ]) assert.doesNotMatch(sql, /manifest_groups/);
});

test("the transaction existence probe reads the guarded view directly and retains scope and cutoff", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "transaction-ledger");
  const scope = "target.organization_id = $2 and target.space_id = $3";
  const bounded = retentionFamilyProbeSql(family, false, scope);
  assert.match(bounded, /from "platform_transaction_archive_candidates" target/);
  assert.match(bounded, /target\.organization_id = \$2 and target\.space_id = \$3/);
  assert.match(bounded, /target\."created_at" < \$1::timestamptz/);
  assert.doesNotMatch(bounded, /from "platform_transactions"/);

  const exact = retentionFamilyProbeSql(family, true, scope);
  assert.match(exact, /from "platform_transactions" target/);
  assert.match(exact, /from platform_transaction_archive_candidates candidate/);
});

test("Agent retention watches terminal history instead of hot queue tables", () => {
  const jobFamily = retentionWatchFamilies.find((item) => item.id === "agent-terminal-jobs");
  const nodeFamily = retentionWatchFamilies.find((item) => item.id === "agent-terminal-dynamic-nodes");
  assert.ok(jobFamily);
  assert.ok(nodeFamily);

  assert.equal(jobFamily.table, "platform_agent_job_terminal_history");
  assert.equal(jobFamily.timeColumn, "terminal_at");
  assert.equal(jobFamily.partitionChildPrefix, "platform_agent_job_term");
  assert.equal(nodeFamily.table, "platform_agent_runtime_dynamic_node_terminal_history");
  assert.equal(nodeFamily.timeColumn, "terminal_at");
  assert.equal(nodeFamily.partitionChildPrefix, "platform_agent_node_term");
});

test("Workflow Lineage retention watches tombstone history instead of current projections", () => {
  const relationshipFamily = retentionWatchFamilies.find((item) => item.id === "workflow-lineage-relationships");
  const removedEdgeFamily = retentionWatchFamilies.find((item) => item.id === "workflow-lineage-removed-edges");
  assert.ok(relationshipFamily);
  assert.ok(removedEdgeFamily);

  assert.equal(relationshipFamily.table, "platform_workflow_lineage_relationship_tombstones");
  assert.equal(relationshipFamily.timeColumn, "tombstoned_at");
  assert.equal(relationshipFamily.partitionChildPrefix, "platform_wlr_tombstones");
  assert.equal(removedEdgeFamily.table, "platform_workflow_lineage_removed_edge_tombstones");
  assert.equal(removedEdgeFamily.timeColumn, "tombstoned_at");
  assert.equal(removedEdgeFamily.partitionChildPrefix, "platform_wlre_tombstones");
});

test("normalizeRetentionFamilyRow flags missing tables", () => {
  const family = retentionWatchFamilies[0];
  const normalized = normalizeRetentionFamilyRow(
    family,
    { table_name: family.table, present: false },
    {},
    { now: NOW }
  );

  assert.equal(normalized.status, "critical");
  assert.deepEqual(normalized.reasons, ["missing_table"]);
  assert.equal(normalized.present, false);
});

test("normalizeRetentionFamilyRow flags stale rows without exact counting", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "execution-attempts");
  assert.ok(family);
  assert.equal(family.predicate, "{target}.finished_at is not null and {target}.body is not null");
  const normalized = normalizeRetentionFamilyRow(
    family,
    { table_name: family.table, present: true, row_estimate: 42 },
    {
      stale_exists: true,
      oldest_at: "2025-01-01T00:00:00.000Z",
      newest_at: "2026-06-18T00:00:00.000Z"
    },
    { now: NOW }
  );

  assert.equal(normalized.status, "attention");
  assert.deepEqual(normalized.reasons, ["retention_window_exceeded"]);
  assert.equal(normalized.staleExists, true);
  assert.equal("staleRows" in normalized, false);
  assert.equal(normalized.cutoffAt, "2025-12-21T00:00:00.000Z");
});

test("normalizeRetentionFamilyRow reports bounded probe timeouts as attention", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "data-connection-dataset-kernel-superseded-primitives");
  assert.ok(family);
  const normalized = normalizeRetentionFamilyRow(
    family,
    { table_name: family.table, present: true, row_estimate: 449_563 },
    { probe_timed_out: true },
    { now: NOW, exact: true }
  );

  assert.equal(normalized.status, "attention");
  assert.equal(normalized.probeStatus, "timed_out");
  assert.equal(normalized.staleExists, false);
  assert.equal(normalized.staleRows, undefined);
  assert.deepEqual(normalized.reasons, ["retention_probe_timed_out"]);
});

test("normalizeRetentionFamilyRow reports exact stale rows when requested", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "transaction-ledger");
  assert.ok(family);
  const normalized = normalizeRetentionFamilyRow(
    family,
    { table_name: family.table, present: true, row_estimate: 100 },
    { stale_exists: true, stale_rows: "12" },
    { now: NOW, exact: true }
  );

  assert.equal(normalized.status, "attention");
  assert.equal(normalized.staleRows, 12);
  assert.deepEqual(normalized.reasons, ["retention_window_exceeded"]);
});

test("normalizeRetentionFamilyRow flags row pressure and partition recommendations", () => {
  const family = retentionWatchFamilies.find((item) => item.id === "events-ledger");
  assert.ok(family);
  const normalized = normalizeRetentionFamilyRow(
    family,
    { table_name: family.table, present: true, row_estimate: family.criticalRowEstimate + 1 },
    { stale_exists: false },
    { now: NOW }
  );

  assert.equal(normalized.status, "critical");
  assert.equal(normalized.partitionRecommended, true);
  assert.deepEqual(normalized.reasons, ["critical_row_estimate", "partition_recommended"]);
});

test("summarizeRetentionFamilies aggregates attention, critical, stale, and partition counts", () => {
  const ok = normalizeRetentionFamilyRow(
    retentionWatchFamilies[0],
    { table_name: retentionWatchFamilies[0].table, present: true, row_estimate: 10 },
    { stale_exists: false },
    { now: NOW }
  );
  const stale = normalizeRetentionFamilyRow(
    retentionWatchFamilies[1],
    { table_name: retentionWatchFamilies[1].table, present: true, row_estimate: 20 },
    { stale_exists: true, stale_rows: "7" },
    { now: NOW, exact: true }
  );
  const critical = normalizeRetentionFamilyRow(
    retentionWatchFamilies[2],
    { table_name: retentionWatchFamilies[2].table, present: true, row_estimate: retentionWatchFamilies[2].criticalRowEstimate + 5 },
    { stale_exists: false, stale_rows: "0" },
    { now: NOW, exact: true }
  );

  assert.deepEqual(summarizeRetentionFamilies([ok, stale, critical]), {
    status: "critical",
    watchedFamilies: 3,
    presentFamilies: 3,
    missingFamilies: 0,
    attentionFamilies: 1,
    criticalFamilies: 1,
    staleFamilies: 1,
    timedOutFamilies: 0,
    partitionRecommendedFamilies: 1,
    rowEstimate: 10 + 20 + retentionWatchFamilies[2].criticalRowEstimate + 5,
    staleRowCountsComplete: true,
    staleRows: 7
  });

  const { staleRows: ignored, ...existenceOnly } = stale;
  const bounded = summarizeRetentionFamilies([ok, existenceOnly]);
  assert.equal(bounded.staleFamilies, 1);
  assert.equal(bounded.staleRowCountsComplete, false);
});
