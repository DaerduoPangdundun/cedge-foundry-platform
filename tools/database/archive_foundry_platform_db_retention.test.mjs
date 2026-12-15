import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";
import pg from "pg";

import {
  archivePostgresRetention,
  buildRetentionArchivePlan,
  defaultRetentionArchiveOptions,
  retentionArchiveRunDirectory,
  retentionArchiveSelectSql
} from "./archive_foundry_platform_db_retention.mjs";
import { retentionFamilyProbeSql, retentionWatchFamilies } from "./check_foundry_platform_db_retention.mjs";
import { loadBaselineSourceSql, loadSchemaBaselinePhaseSql } from "./check_foundry_platform_db_schema.mjs";
import {
  enforcePostgresRetention,
  guardedRetentionFamilyIds,
  retentionEnforcementCutoff
} from "./enforce_foundry_platform_db_retention.mjs";
import {
  mirrorGenerationKeyColumns,
  retentionMirrorDependents,
  retentionMirrorDependentSelectSql,
  retentionMirrorParentParameters
} from "./foundry_platform_db_retention_mirror.mjs";
import { readRetentionArchiveProbeExports } from "./run_foundry_platform_db_retention_archive_probe.mjs";
import { dataConnectionRetentionScopeSql } from "../storage/data_connection_retention_policy.mjs";

const NOW = new Date("2026-06-19T00:00:00.000Z");
const scriptPath = fileURLToPath(new URL("./archive_foundry_platform_db_retention.mjs", import.meta.url));
const DATABASE_IDENTITY = {
  systemIdentifier: "7665008774116286502",
  databaseOid: "16384",
  databaseName: "foundry_fixture",
  schemaName: "fixture_schema"
};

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

function archiveFixtureClient(definition, rowImages, options = {}) {
  const parseText = pg.types.getTypeParser(pg.types.builtins.TEXT);
  const scope = options.scopePolicy && dataConnectionRetentionScopeSql(definition.id, options.scopePolicy, 2);
  let nextRow = 0;
  let parentBatch = [];
  let dependentBatch = [];
  return {
    fetchSizes: [],
    dependentFetchSizes: [],
    dependentParentCounts: [],
    commands: [],
    async query(sql, values) {
      this.commands.push(sql);
      if (sql === "show transaction_isolation") {
        return { rows: [{ transaction_isolation: options.isolation ?? "read committed" }] };
      }
      if (sql.startsWith("set local time zone")) {
        return { rows: [] };
      }
      if (sql.startsWith("with watched(table_name)")) {
        return { rows: [{ table_name: definition.table, present: true, row_estimate: String(rowImages.length) }] };
      }
      if (sql.includes("to_regprocedure('public.platform_dataset_kernel_dataset_scope(jsonb)')")) {
        return { rows: [{ available: options.projectionScopeAvailable ?? true }] };
      }
      if (sql === retentionFamilyProbeSql(definition, true, scope?.predicate)) {
        assert.deepEqual(values, [
          retentionEnforcementCutoff(NOW, options.retentionDays ?? definition.retentionDays).toISOString(),
          ...(options.scopeValues ?? [])
        ]);
        return { rows: [{ stale_rows: String(rowImages.length) }] };
      }
      if (sql.includes("pg_catalog.pg_control_system()")) {
        return { rows: [{
          system_identifier: DATABASE_IDENTITY.systemIdentifier,
          database_oid: DATABASE_IDENTITY.databaseOid,
          database_name: DATABASE_IDENTITY.databaseName,
          schema_name: DATABASE_IDENTITY.schemaName
        }] };
      }
      if (sql.includes("pg_catalog.pg_index")) {
        const dependentTables = options.mirror ? retentionMirrorDependents.map(({ table }) => table) : [];
        assert.deepEqual(values, [[definition.table, ...dependentTables]]);
        assert.match(sql, /order by key_column\.ordinality/u);
        assert.match(sql, /ordinality <= idx\.indnkeyatts/u);
        return { rows: options.missingPrimaryKey ? [] : [{
          table_name: definition.table,
          key_columns: options.keyColumns ?? ["job_id"]
        }, ...dependentTables.map((table) => ({
          table_name: table,
          key_columns: [...mirrorGenerationKeyColumns, retentionMirrorDependents.find((item) => item.table === table).idColumn]
        }))] };
      }
      if (sql.startsWith("declare foundry_retention_archive_dependents ")) {
        const dependent = retentionMirrorDependents.find((item) =>
          sql === `declare foundry_retention_archive_dependents no scroll cursor for ${retentionMirrorDependentSelectSql(
            item, DATABASE_IDENTITY.schemaName, { includeRowJson: true }
          )}`
        );
        assert.ok(dependent);
        assert.deepEqual(values, [retentionMirrorParentParameters(parentBatch)]);
        const parents = JSON.parse(values[0]);
        this.dependentParentCounts.push(parents.length);
        dependentBatch = parents.flatMap((parent) => options.mirror.children[dependent.kind]
          .filter(({ key }) => mirrorGenerationKeyColumns.every((column) => key[column] === parent[column]))
          .map(({ rowJson, rowSha256 }) => ({
            parent_ordinal: parent.ordinal,
            row_json: rowJson,
            row_sha256: rowSha256 ?? createHash("sha256").update(rowJson, "utf8").digest("hex")
          })));
        return { rows: [] };
      }
      const dependentFetch = /^fetch forward (\d+) from foundry_retention_archive_dependents$/u.exec(sql);
      if (dependentFetch) {
        const count = Number(dependentFetch[1]);
        this.dependentFetchSizes.push(count);
        return { rows: dependentBatch.splice(0, count) };
      }
      if (sql.startsWith("declare ")) {
        const select = retentionArchiveSelectSql(definition, { dataConnectionScopePolicy: options.scopePolicy });
        assert.equal(sql, `declare foundry_retention_archive_rows no scroll cursor for ${select}`);
        assert.deepEqual(values, [
          retentionEnforcementCutoff(NOW, options.retentionDays ?? definition.retentionDays).toISOString(),
          Math.min(rowImages.length, options.limitRows ?? Infinity),
          ...(options.scopeValues ?? [])
        ]);
        return { rows: [] };
      }
      const fetch = /^fetch forward (\d+) from foundry_retention_archive_rows$/u.exec(sql);
      if (fetch) {
        const count = Number(fetch[1]);
        this.fetchSizes.push(count);
        const images = rowImages.slice(nextRow, nextRow + count);
        parentBatch = images.map((_, index) => ({
          ordinal: nextRow + index,
          row_key: options.mirror?.parentKeys[nextRow + index]
        }));
        const rows = images.map((rowJson, index) => ({
          row_json: parseText(rowJson),
          row_sha256: createHash("sha256").update(rowJson, "utf8").digest("hex"),
          row_key: parentBatch[index].row_key
        }));
        nextRow += rows.length;
        return { rows };
      }
      if (sql === "commit") await options.onCommit?.();
      assert.match(sql, /^(begin |commit$|rollback$|close |savepoint |select set_config\(|release savepoint )/u);
      return { rows: [] };
    }
  };
}

test("retention archive fetches bounded batches and keeps exact PostgreSQL row bytes", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "foundry-retention-lossless-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const archiveRoot = join(root, "archive");
  await mkdir(archiveRoot);
  const definition = retentionWatchFamilies.find((family) => family.id === "agent-terminal-jobs");
  assert.ok(definition);
  const rowImages = Array.from({ length: 35 }, (_, index) =>
    String.raw`{"job_id": "job-${index}", "metadata": {"note": "归档\n,\"row\":", "probe": "retention-archive-probe", "n": 9007199254740993, "d": 0.12345678901234567890}}`
  );
  const client = archiveFixtureClient(definition, rowImages, {
    onCommit: async () => assert.deepEqual(await readdir(archiveRoot), [])
  });

  const archive = await archivePostgresRetention(client, { archiveRoot, now: NOW, dryRun: false });
  assert.equal(archive.status, "ok");
  assert.equal(archive.schema, "foundry_retention_archive_manifest_v4");
  assert.equal(archive.rowEncoding, "postgres-jsonb-text-utf8");
  assert.deepEqual(archive.databaseIdentity, DATABASE_IDENTITY);
  assert.equal(archive.exportedRows, rowImages.length);
  assert.deepEqual(client.fetchSizes, [16, 16, 3]);
  assert.equal(client.commands[0], "begin isolation level repeatable read, read only");
  for (const setting of [
    "time zone 'UTC'", "datestyle = 'ISO, YMD'", "intervalstyle = 'iso_8601'",
    "bytea_output = 'hex'", "extra_float_digits = 3", "lc_numeric = 'C'",
    "lc_monetary = 'C'", "row_security = off"
  ]) {
    assert.ok(client.commands[1].includes(`set local ${setting}`), setting);
  }
  const declareIndex = client.commands.findIndex((sql) => sql.startsWith("declare "));
  for (const catalog of ["pg_catalog.pg_control_system()", "pg_catalog.pg_index"]) {
    const catalogIndex = client.commands.findIndex((sql) => sql.includes(catalog));
    assert.ok(catalogIndex > 1 && catalogIndex < declareIndex, catalog);
  }
  assert.deepEqual(client.commands.slice(-2), ["close foundry_retention_archive_rows", "commit"]);
  assert.deepEqual(await readdir(root), ["archive"]);
  const [entry] = archive.exports;
  assert.deepEqual(entry.keyColumns, ["job_id"]);
  const content = await readFile(entry.file, "utf8");
  assert.match(content, /"n": 9007199254740993/u);
  assert.ok(content.endsWith(`,"row":${rowImages.at(-1)}}\n`));
  const manifest = JSON.parse(await readFile(archive.manifestPath, "utf8"));
  assert.deepEqual(manifest.databaseIdentity, DATABASE_IDENTITY);
  assert.deepEqual(manifest.exports[0].keyColumns, ["job_id"]);
  assert.equal(manifest.exports[0].sha256, createHash("sha256").update(content, "utf8").digest("hex"));
  assert.deepEqual(content.trimEnd().split("\n").map((line) => JSON.parse(line).rowSha256),
    rowImages.map((rowJson) => createHash("sha256").update(rowJson, "utf8").digest("hex")));
  const [probe] = await readRetentionArchiveProbeExports(archive.exports);
  assert.equal(probe.exportedProbeRows, rowImages.length);
});

test("retention archive cleans staged files and publishes no manifest when the transaction fails", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "foundry-retention-failed-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const archiveRoot = join(root, "archive");
  const definition = retentionWatchFamilies.find((family) => family.id === "agent-terminal-jobs");
  assert.ok(definition);
  const client = archiveFixtureClient(definition, ['{"job_id": "job-1"}'], {
    async onCommit() {
      const [stage] = await readdir(root);
      assert.match(stage, /^\.retention-archive-/u);
      assert.deepEqual(await readdir(join(root, stage)), ["agent-terminal-jobs.jsonl"]);
      throw new Error("simulated commit failure");
    }
  });

  await assert.rejects(archivePostgresRetention(client, { archiveRoot, now: NOW, dryRun: false }), /simulated commit failure/u);
  assert.equal(client.commands.at(-1), "rollback");
  assert.deepEqual(await readdir(root), []);
});

function mirrorParentKey(index, organizationId = "org-one") {
  return {
    organization_id: organizationId,
    space_id: "space-one",
    namespace: "namespace-one",
    mirror_id: "mirror-one",
    generation_id: `generation-${index}`
  };
}

function mirrorDependentRow(key, idColumn, id) {
  return {
    key,
    rowJson: `${JSON.stringify({ ...key, [idColumn]: id }).slice(0, -1)}, "payload": {"count": 9007199254740993, "text": "归档"}}`
  };
}

test("retention archive exports only selected Mirror parents' dependents in bounded batches", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "foundry-retention-mirror-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const archiveRoot = join(root, "archive");
  const definition = retentionWatchFamilies.find(({ id }) => id === "data-connection-mirror-retired-generations");
  const parentKeys = Array.from({ length: 18 }, (_, index) => mirrorParentKey(index));
  const selectedRows = [
    ...Array.from({ length: 18 }, (_, index) => mirrorDependentRow(parentKeys[0], "row_id", `row-${index}`)),
    mirrorDependentRow(parentKeys[16], "row_id", "last-selected")
  ];
  const selectedEvents = [mirrorDependentRow(parentKeys[16], "event_id", "selected-event")];
  const children = {
    rows: [
      ...selectedRows,
      mirrorDependentRow(parentKeys[17], "row_id", "beyond-limit"),
      mirrorDependentRow(mirrorParentKey(0, "another-org"), "row_id", "other-tenant")
    ],
    events: [...selectedEvents, mirrorDependentRow(parentKeys[17], "event_id", "beyond-limit-event")]
  };
  const client = archiveFixtureClient(definition, parentKeys.map((key) => JSON.stringify(key)), {
    keyColumns: mirrorGenerationKeyColumns,
    mirror: { parentKeys, children },
    limitRows: 17,
    scopePolicy: SCOPED_POLICY,
    scopeValues: ["org-one", "space-one", "namespace-one", "dataset-one", "source-one"],
    onCommit: async () => {
      const [stage] = await readdir(root);
      assert.deepEqual((await readdir(join(root, stage))).sort(), [
        `${definition.id}.events.jsonl`, `${definition.id}.jsonl`, `${definition.id}.rows.jsonl`
      ]);
    }
  });
  const archive = await archivePostgresRetention(client, {
    archiveRoot, now: NOW, dryRun: false, limitRows: 17, familyIds: [definition.id],
    dataConnectionScopePolicy: SCOPED_POLICY, dataConnectionScopeProof: LIVE_DATABASE_PROOF
  });
  assert.equal(archive.status, "partial");
  assert.equal(archive.exportedRows, 17);
  assert.deepEqual(client.fetchSizes, [16, 1]);
  assert.deepEqual(client.dependentFetchSizes, [16, 16, 16, 16, 16]);
  assert.deepEqual(client.dependentParentCounts, [16, 16, 1, 1]);
  assert.equal(client.commands.at(-1), "commit");
  const [entry] = archive.exports;
  assert.equal(entry.exportedRows, 17);
  assert.equal(entry.bytes, (await readFile(entry.file)).length);
  let exportedBytes = entry.bytes;
  for (const [index, selected] of [selectedRows, selectedEvents].entries()) {
    const { kind, table, idColumn } = retentionMirrorDependents[index];
    const fileName = `${definition.id}.${kind}.jsonl`;
    const content = await readFile(join(archiveRoot, fileName), "utf8");
    const expected = selected.map(({ rowJson }) => {
      const rowSha256 = createHash("sha256").update(rowJson, "utf8").digest("hex");
      const envelope = JSON.stringify({ familyId: definition.id, table, cutoffAt: entry.cutoffAt, archivedAt: NOW.toISOString(), rowSha256 });
      return `${envelope.slice(0, -1)},"row":${rowJson}}\n`;
    }).join("");
    assert.equal(content, expected);
    assert.deepEqual(entry.dependentExports[index], {
      kind, table, fileName, keyColumns: [...mirrorGenerationKeyColumns, idColumn],
      bytes: Buffer.byteLength(content), sha256: createHash("sha256").update(content, "utf8").digest("hex"),
      exportedRows: selected.length
    });
    exportedBytes += Buffer.byteLength(content);
  }
  assert.equal(archive.exportedBytes, exportedBytes);
  const manifest = JSON.parse(await readFile(archive.manifestPath, "utf8"));
  assert.deepEqual(manifest.exports[0].dependentExports, entry.dependentExports);
  assert.equal(manifest.dataConnectionScope.projectId, null);
});

test("retention archive publishes both empty Mirror sidecars and discards a failed dependent export", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "foundry-retention-mirror-empty-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const definition = retentionWatchFamilies.find(({ id }) => id === "data-connection-mirror-incomplete-generations");
  const parentKeys = [mirrorParentKey(0)];
  const rowImages = parentKeys.map((key) => JSON.stringify(key));
  const options = { now: NOW, dryRun: false, familyIds: [definition.id] };
  const failedEvent = { ...mirrorDependentRow(parentKeys[0], "event_id", "bad-digest"), rowSha256: "bad" };
  const failedClient = archiveFixtureClient(definition, rowImages, {
    keyColumns: mirrorGenerationKeyColumns,
    mirror: { parentKeys, children: { rows: [], events: [failedEvent] } }
  });
  await assert.rejects(archivePostgresRetention(failedClient, { ...options, archiveRoot: join(root, "failed") }),
    /\.events\.jsonl' row 1 PostgreSQL row SHA-256 mismatch/u);
  assert.equal(failedClient.commands.at(-1), "rollback");
  assert.deepEqual(await readdir(root), []);

  const client = archiveFixtureClient(definition, rowImages, {
    keyColumns: mirrorGenerationKeyColumns,
    mirror: { parentKeys, children: { rows: [], events: [] } }
  });
  const archive = await archivePostgresRetention(client, { ...options, archiveRoot: join(root, "archive") });
  assert.equal(archive.status, "ok");
  assert.equal(archive.exportedRows, 1);
  const [entry] = archive.exports;
  assert.equal(archive.exportedBytes, entry.bytes);
  assert.deepEqual(entry.dependentExports, retentionMirrorDependents.map(({ kind, table, idColumn }) => ({
    kind, table, fileName: `${definition.id}.${kind}.jsonl`, keyColumns: [...mirrorGenerationKeyColumns, idColumn],
    bytes: 0, sha256: createHash("sha256").digest("hex"), exportedRows: 0
  })));
  for (const { fileName } of entry.dependentExports) {
    assert.equal(await readFile(join(archive.archiveRoot, fileName), "utf8"), "");
  }
});

const mirrorTestPgBin = process.env.FOUNDRY_RETENTION_TEST_PG_BIN;

test("Mirror archives preserve canonical bytes across storage formats and inline restores", {
  skip: mirrorTestPgBin ? false : "Set FOUNDRY_RETENTION_TEST_PG_BIN to run against a disposable PostgreSQL cluster."
}, async (t) => {
  const baseline = fileURLToPath(new URL("../../apps/api/schema/baseline/", import.meta.url));
  const [governance, finalization, provenanceMigration, payloadMigration] = await Promise.all([
    loadSchemaBaselinePhaseSql(baseline, 50),
    loadSchemaBaselinePhaseSql(baseline, 60),
    loadBaselineSourceSql(baseline, "97_data_connection_mirror_shared_provenance_public_v1.sql"),
    loadBaselineSourceSql(baseline, "98_data_connection_mirror_shared_row_payload_public_v1.sql")
  ]);
  const legacyTables = governance.match(
    /create table if not exists platform_data_connection_mirror_generations\s*\([\s\S]*?(?=-- One-time, non-destructive migration)/u
  )?.[0];
  const legacyGuards = finalization.split(/-- Consolidated source module: 99_data_connection_mirror_generation_seal_guard\.sql\r?\n/u)[1]
    ?.split("-- Consolidated source module:")[0];
  assert.ok(legacyTables);
  assert.ok(legacyGuards);

  const temp = await realpath(tmpdir());
  const prefix = "foundry-mirror-archive-test-";
  const root = await mkdtemp(join(temp, prefix));
  const data = join(root, "pg-data");
  const owner = "retention_fixture_owner";
  const exec = promisify(execFile);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/iu.test(name)));
  const run = (binary, args) => exec(join(mirrorTestPgBin, process.platform === "win32" ? `${binary}.exe` : binary), args, {
    cwd: root, env, timeout: 45_000, windowsHide: true
  });
  let client;
  let started = false;
  t.after(async () => {
    if (client) await client.end().catch(() => {});
    if (started) await run("pg_ctl", ["-D", data, "-w", "-t", "15", "-m", "fast", "stop"]);
    const resolvedRoot = await realpath(root);
    assert.ok(resolvedRoot.startsWith(temp + sep) && basename(resolvedRoot).startsWith(prefix));
    await rm(resolvedRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
  });
  await run("initdb", ["-D", data, `--username=${owner}`, "--auth=trust", "--locale=C", "--encoding=UTF8", "--no-sync"]);
  const listener = createServer();
  const port = await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", () => resolve(listener.address().port));
  });
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  try {
    await run("pg_ctl", ["-D", data, "-l", join(root, "postgres.log"), "-w", "-t", "20",
      "-o", `-F -h 127.0.0.1 -p ${port} -c unix_socket_directories=`, "start"]);
  } finally {
    started = await readFile(join(data, "postmaster.pid")).then(() => true, (error) => {
      if (error.code === "ENOENT") return false;
      throw error;
    });
  }
  client = new pg.Client({ host: "127.0.0.1", port, user: owner, database: "postgres", ssl: false, connectionTimeoutMillis: 3000 });
  await client.connect();
  const identity = await client.query("show data_directory");
  assert.equal(await realpath(identity.rows[0].data_directory), await realpath(data));

  const familyId = "data-connection-mirror-incomplete-generations";
  const { table: generations } = retentionWatchFamilies.find(({ id }) => id === familyId);
  const [{ table: rows }, { table: events }] = retentionMirrorDependents;
  const keys = mirrorGenerationKeyColumns.join(", ");
  const scope = "organization_id text, space_id text, namespace text";
  await client.query(`set time zone 'UTC';
    ${legacyTables}
    create table platform_dataset_kernel_primitives (${scope}, primitive_type text, primitive_id text, payload jsonb,
      payload_source_provider text, payload_dataset_id text, payload_transaction_id text);
    create table platform_dataset_kernel_projection_heads (${scope}, dataset_id text, dataset_transaction_id text);
    create table platform_record_summary (${scope}, area text, record_type text, records bigint, refreshed_at timestamptz);
    ${legacyGuards}
    insert into ${generations} (${keys}, run_id, target_dataset_id, mode, status, created_at, expires_at,
      expected_row_count, staged_row_count)
    select ${mirrorGenerationKeyColumns.map((key, index) => `case when n = ${index + 1} then 'other-${key}' else '${key}' end`).join(",\n           ")},
           'run-' || n, 'dataset', 'snapshot', 'staging', timestamptz '1999-01-01 UTC',
           timestamptz '2000-01-01 UTC' + n * interval '1 second', 9007199254740993, 4
    from generate_series(0, 5) fixture(n);
    insert into ${rows} (${keys}, row_id, source_id, source_primary_key, target_dataset_id,
      content_digest, row_payload, provenance, latest_event_id, last_run_id, first_seen_at, updated_at, row_digest)
    select ${keys}, row_id, 'source', row_id, target_dataset_id, repeat('c', 64),
           case row_id when 'json-null' then 'null'::jsonb else jsonb_build_object(
             'runId', run_id, 'count', 9007199254740997, 'scale', 1.2300, 'label', '資料'
           ) end,
           case row_id when 'json-null' then 'null'::jsonb else jsonb_build_object(
             'source', run_id, 'metadata', jsonb_build_object(
               'count', 9007199254740995, 'scale', case row_id when 'inline' then 1.23 else 1.2300 end, 'label', '鏡像'
             )
           ) end,
           'event-' || row_id, run_id, created_at, created_at, encode(sha256(convert_to(row_id, 'UTF8')), 'hex')
    from ${generations} cross join (values ('inherited-a'), ('inherited-b'), ('inline'), ('json-null')) as row_kind(row_id);
    insert into ${events} (${keys}, event_id, row_id, run_id, source_id, source_primary_key, operation,
      target_dataset_id, content_digest, event_digest, event_payload, committed_at, ingested_at)
    select ${keys}, latest_event_id, row_id, last_run_id, source_id, source_primary_key, 'upsert',
           target_dataset_id, content_digest, row_digest, jsonb_build_object(
             'eventId', latest_event_id, 'rowId', row_id, 'runId', last_run_id, 'sourceId', source_id,
             'sourcePrimaryKey', source_primary_key, 'targetDatasetId', target_dataset_id, 'operation', 'upsert',
             'mirrorId', mirror_id, 'contentDigest', content_digest, 'committedAt', updated_at, 'ingestedAt', updated_at,
             'provenance', provenance, 'diagnostics', diagnostics, 'payload', case row_id
               when 'inline' then jsonb_set(row_payload, '{scale}', '1.23'::jsonb)
               when 'json-null' then '{"eventOnly":true}'::jsonb
               else row_payload end
           ), updated_at, updated_at
    from ${rows} where row_id <> 'inherited-b'`);

  const archive = async (name) => {
    const result = await archivePostgresRetention(client, {
      archiveRoot: join(root, name), now: NOW, dryRun: false, familyIds: [familyId]
    });
    assert.equal(result.status, "ok", JSON.stringify(result.plan));
    return result;
  };
  const legacy = await archive("legacy");
  const [entry] = legacy.exports;
  assert.equal(entry.exportedRows, 6);
  const rowMarker = ',"row":';
  const readArchiveBodies = (contents) => contents.trimEnd().split("\n")
    .map((line) => line.slice(line.indexOf(rowMarker) + rowMarker.length, -1));
  const legacyEntries = [entry, ...entry.dependentExports];
  const archiveBodies = [];
  for (const { table, fileName } of legacyEntries) {
    const contents = await readFile(join(legacy.archiveRoot, fileName), "utf8");
    const physical = await client.query(`select to_jsonb(source)::text as row_json from ${table} source`);
    assert.deepEqual(readArchiveBodies(contents).toSorted(), physical.rows.map(({ row_json }) => row_json).toSorted());
    archiveBodies.push({ table, fileName, contents });
  }
  const assertArchiveBytes = async (result) => {
    const [actual] = result.exports;
    assert.deepEqual([actual, ...actual.dependentExports].map(({ sha256 }) => sha256), legacyEntries.map(({ sha256 }) => sha256));
    for (const { fileName, contents } of archiveBodies) {
      assert.equal(await readFile(join(result.archiveRoot, fileName), "utf8"), contents, fileName);
    }
  };

  await client.query(provenanceMigration);
  assert.equal((await client.query(`select 1 from ${rows} where provenance is null`)).rowCount, 12);
  await assertArchiveBytes(await archive("shared-provenance"));

  await client.query(payloadMigration);
  const sharedRows = await client.query(`select row_id, count(*)::int as total from ${rows}
    where row_payload is null and payload_event_id = latest_event_id group by row_id`);
  const producingEvents = await client.query(`select row_id, count(*)::int as total from ${events}
    where row_payload_canonical group by row_id`);
  assert.deepEqual(sharedRows.rows, [{ row_id: "inherited-a", total: 6 }]);
  assert.deepEqual(producingEvents.rows, sharedRows.rows);
  const countInlineJsonNulls = async () => (await client.query(`select 1 from ${rows}
    where row_payload = 'null'::jsonb and provenance = 'null'::jsonb and payload_event_id is null`)).rowCount;
  assert.equal(await countInlineJsonNulls(), 6);
  const compacted = await archive("shared-payload");
  await assertArchiveBytes(compacted);

  const enforceLegacy = () => enforcePostgresRetention(client, { dryRun: false, archiveManifestPath: legacy.manifestPath });
  const setProducerProof = async (canonical, digest) => {
    // Simulate invalid stored evidence in the isolated cluster.
    const guard = "platform_dc_mirror_row_payload_event_guard";
    await client.query(`alter table ${events} disable trigger ${guard}`);
    try {
      const result = await client.query(`update ${events} set row_payload_canonical = $1, content_digest = repeat($2, 64)
        where run_id = 'run-0' and row_id = 'inherited-a'`, [canonical, digest]);
      assert.equal(result.rowCount, 1);
    } finally {
      await client.query(`alter table ${events} enable trigger ${guard}`);
    }
  };
  for (const [name, canonical, digest] of [["unmarked-producer", false, "c"], ["mismatched-content", true, "d"]]) {
    await setProducerProof(canonical, digest);
    await assert.rejects(archive(name), /rows\.jsonl' row \d+ did not return PostgreSQL JSON object text/u);
    await assert.rejects(readFile(join(root, name, "manifest.json")), { code: "ENOENT" });
    await assert.rejects(enforceLegacy, /Mirror retention could not resolve a shared payload/u);
    assert.equal((await client.query(`select 1 from ${generations}`)).rowCount, 6);
  }
  await setProducerProof(true, "c");

  const setChildProvenance = (provenance) => client.query(`update ${rows} set provenance = $1::jsonb
    where last_run_id = 'run-0' and row_id = 'inherited-a'`, [provenance]);
  const setChildPayload = (payload) => client.query(`update ${rows} set row_payload = $1::jsonb,
    payload_event_id = case when $1::jsonb is null then latest_event_id end
    where last_run_id = 'run-1' and row_id = 'inherited-a'`, [payload]);
  assert.equal((await setChildProvenance('{"source":"changed"}')).rowCount, 1);
  assert.equal((await setChildPayload('{"payload":"changed"}')).rowCount, 1);
  const partial = await enforceLegacy();
  assert.equal(partial.status, "partial");
  assert.equal(partial.deletions[0].deletedRows, 4);
  assert.equal(partial.deletions[0].changedDependentGenerations, 2);
  assert.deepEqual((await client.query(`select run_id from ${generations} order by run_id`)).rows,
    [{ run_id: "run-0" }, { run_id: "run-1" }]);
  assert.equal((await setChildProvenance(null)).rowCount, 1);
  assert.equal((await setChildPayload(null)).rowCount, 1);
  const resumed = await enforceLegacy();
  assert.equal(resumed.status, "ok");
  assert.equal(resumed.deletions[0].deletedRows, 2);
  assert.equal((await client.query(`select 1 from ${rows}`)).rowCount, 0);
  assert.equal((await client.query(`select 1 from ${events}`)).rowCount, 0);

  for (const { table, fileName } of archiveBodies) {
    const bodies = readArchiveBodies(await readFile(join(compacted.archiveRoot, fileName), "utf8"));
    // Keep the archived JSONB nulls inline and let storage-only columns take their defaults.
    const columns = Object.keys(JSON.parse(bodies[0]));
    const values = columns.map((column) => table === rows && ["provenance", "row_payload"].includes(column)
      ? `body -> '${column}'`
      : `restored.${column}`);
    const restored = await client.query(`insert into ${table} (${columns.join(", ")})
      select ${values.join(", ")} from jsonb_array_elements($1::jsonb) as images(body)
      cross join lateral jsonb_populate_record(null::${table}, body) as restored`, [`[${bodies.join(",")}]`]);
    assert.equal(restored.rowCount, bodies.length);
  }
  assert.equal((await client.query(`select 1 from ${rows}
    where provenance is null or row_payload is null or payload_event_id is not null`)).rowCount, 0);
  assert.equal(await countInlineJsonNulls(), 6);
  assert.equal((await client.query(`select 1 from ${events} where row_payload_canonical`)).rowCount, 0);
  assert.equal((await client.query(`select 1 from ${generations} where row_provenance_default is not null`)).rowCount, 0);
  await assertArchiveBytes(await archive("restored"));
});

test("retention archive rejects a family without a stable primary key before writing files", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "foundry-retention-missing-key-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const definition = retentionWatchFamilies.find((family) => family.id === "agent-terminal-jobs");
  const client = archiveFixtureClient(definition, ['{"job_id": "job-1"}'], { missingPrimaryKey: true });
  await assert.rejects(
    archivePostgresRetention(client, { archiveRoot: join(root, "archive"), now: NOW, dryRun: false }),
    /requires a valid PostgreSQL primary key for: platform_agent_job_terminal_history/u
  );
  assert.equal(client.commands.at(-1), "rollback");
  assert.deepEqual(client.fetchSizes, []);
  assert.deepEqual(await readdir(root), []);
});

test("retention archive rejects a caller-managed read committed transaction", async () => {
  const definition = retentionWatchFamilies.find((family) => family.id === "agent-terminal-jobs");
  const client = archiveFixtureClient(definition, []);
  await assert.rejects(
    archivePostgresRetention(client, { dryRun: false, readOnlyTransaction: false }),
    /requires a caller-managed REPEATABLE READ or SERIALIZABLE transaction/u
  );
  assert.deepEqual(client.commands, ["show transaction_isolation"]);
});

test("scoped v4 archive records the resolved tenant, approval, and catalog key order", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "foundry-retention-scope-v4-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const definition = retentionWatchFamilies.find((family) => family.id === "data-connection-mirror-schema-snapshots");
  const scopePolicy = {
    ...SCOPED_POLICY,
    organizationId: " org-one ",
    projectId: " project-a ",
    transactionId: " run-one ",
    approval: { ...SCOPED_POLICY.approval, approvalId: " approval-one " }
  };
  const keyColumns = ["snapshot_id", "organization_id", "space_id", "namespace"];
  const client = archiveFixtureClient(definition, ['{"snapshot_id": "snapshot-1"}'], {
    isolation: "repeatable read",
    keyColumns,
    scopePolicy,
    retentionDays: scopePolicy.governanceRetentionDays,
    scopeValues: ["org-one", "space-one", "namespace-one", "dataset-one", "source-one", "project-a", "run-one"]
  });
  const archive = await archivePostgresRetention(client, {
    archiveRoot: join(root, "archive"),
    now: NOW,
    dryRun: false,
    readOnlyTransaction: false,
    dataConnectionScopePolicy: scopePolicy,
    dataConnectionScopeProof: LIVE_DATABASE_PROOF
  });
  const manifest = JSON.parse(await readFile(archive.manifestPath, "utf8"));
  const { dataConnectionScope } = manifest;
  assert.deepEqual(dataConnectionScope, {
    status: "ready",
    archiveEligible: true,
    organizationId: "org-one",
    spaceId: "space-one",
    namespace: "namespace-one",
    projectId: "project-a",
    policyId: "policy-dataset-one",
    targetDatasetId: "dataset-one",
    sourceId: "source-one",
    transactionId: "run-one",
    generationRetentionDays: 30,
    governanceRetentionDays: 365,
    approvalId: "approval-one",
    reasons: [],
    proof: { activeHeadVerified: true, cascadeOwnershipVerified: true }
  });
  assert.deepEqual(manifest.exports[0].keyColumns, keyColumns);
  assert.equal(client.commands[0], "show transaction_isolation");
  assert.equal(client.commands.at(-1), "close foundry_retention_archive_rows");
});

test("retentionArchiveSelectSql exports bounded stale rows with PostgreSQL SHA-256", () => {
  const definition = retentionWatchFamilies.find((family) => family.id === "agent-terminal-jobs");
  assert.ok(definition);
  const sql = retentionArchiveSelectSql(definition);

  assert.match(sql, /select archived\.row_json::text as row_json/);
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
  assert.match(sql, /select archived\.row_json::text as row_json/);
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

  assert.deepEqual(guardedRetentionFamilyIds, ["events-ledger", "agent-unused-session-detail", "transaction-ledger"]);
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

test("archive planning blocks selected timeouts without applying them to other families", () => {
  const timedOut = { ...familyStatus("tool-results", 0), probeStatus: "timed_out", staleRows: undefined };
  const healthy = familyStatus("agent-terminal-jobs", 2);
  const requested = buildRetentionArchivePlan({ families: [timedOut, healthy] }, { familyIds: ["tool-results"] });
  assert.equal(requested.status, "blocked");
  assert.equal(requested.skippedFamilies[0].reason, "retention_probe_timed_out");
  const other = buildRetentionArchivePlan({ families: [timedOut, healthy] }, { familyIds: ["agent-terminal-jobs"] });
  assert.equal(other.status, "ready");
});

test("archive planning cannot select legacy dataset projection ledger candidates", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "foundry-retention-unscoped-ledger-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const definition = retentionWatchFamilies.find((family) => family.id === "transaction-ledger");
  assert.ok(definition);
  const client = archiveFixtureClient(definition, ["{}"], { projectionScopeAvailable: false });
  const archive = await archivePostgresRetention(client, {
    dryRun: false, now: NOW, archiveRoot: join(root, "archive"),
    familyIds: [definition.id], includeCoreLedgers: true
  });
  assert.equal(archive.status, "blocked");
  assert.equal(archive.plan.skippedFamilies[0].missingRequiredMigration, "40_base_database_storage_and_queries_public_v1.sql");
  assert.equal(client.commands.some((sql) => sql.startsWith("declare ")), false);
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
