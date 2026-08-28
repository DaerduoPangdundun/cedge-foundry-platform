import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { once } from "node:events";
import { createInterface } from "node:readline";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";

const { Pool } = pg;

export const PIPELINE_RESOURCE_HISTORY_ARCHIVE_SCHEMA = "foundry-pipeline-resource-history-archive/v1";
export const PIPELINE_RESOURCE_KIND = "platform.project-resource";
export const defaultPipelineResourceHistoryOptions = Object.freeze({
  limit: 1_000,
  scanLimit: 5_000,
  batchSize: 100,
  batchBytes: 32 * 1024 * 1024,
  maxBatches: 100,
  lockTimeoutMs: 5_000,
  idleTimeoutMs: 15_000,
  outputDir: "artifacts/db-pipeline-resource-history-archive"
});

function boundedInteger(value, fallback, max) {
  const parsed = Number(value);
  return Math.min(max, Math.max(1, Number.isFinite(parsed) ? Math.floor(parsed) : fallback));
}

function normalizeTenantScope(scope) {
  if (!scope) return undefined;
  const organizationId = String(scope.organizationId ?? "").trim();
  const spaceId = String(scope.spaceId ?? "").trim();
  const namespace = String(scope.namespace ?? "").trim();
  if (!organizationId || !spaceId || !namespace) {
    throw new Error("Pipeline history tenant scope requires organizationId, spaceId, and namespace together.");
  }
  return { organizationId, spaceId, namespace };
}

function appendTenantPredicate(params, alias, tenantScope) {
  if (!tenantScope) return "true";
  const start = params.length + 1;
  params.push(tenantScope.organizationId, tenantScope.spaceId, tenantScope.namespace);
  return `${alias}.organization_id = $${start} and ${alias}.space_id = $${start + 1} and ${alias}.namespace = $${start + 2}`;
}

export function buildPipelineResourceHistoryQuery(options = {}) {
  const params = [PIPELINE_RESOURCE_KIND];
  const tenant = appendTenantPredicate(params, "version", normalizeTenantScope(options.tenantScope));
  params.push(boundedInteger(options.resultLimit, defaultPipelineResourceHistoryOptions.scanLimit + 1, 50_001));
  const limitParameter = params.length;
  return {
    params,
    sql: `with legacy_versions as materialized (
      select version.*, current_resource.revision as current_revision,
        current_resource.body as current_body,
        version.body ->> 'resourceId' as pipeline_resource_id,
        version.body -> 'metadata' -> 'pipelineVersionControl' as legacy_state,
        row_number() over (
          partition by version.organization_id, version.space_id, version.namespace, version.resource_id
          order by version.revision desc
        ) as legacy_rank
      from platform_resource_versions version
      join platform_resources current_resource
        on current_resource.organization_id = version.organization_id
       and current_resource.space_id = version.space_id
       and current_resource.namespace = version.namespace
       and current_resource.resource_id = version.resource_id
       and current_resource.kind_id = version.kind_id
      where version.kind_id = $1
        and version.body ->> 'resourceType' = 'data-pipeline'
        and version.body -> 'metadata' ? 'pipelineVersionControl'
        and version.revision < current_resource.revision
        and ${tenant}
    ), readiness as materialized (
      select latest.organization_id, latest.space_id, latest.namespace, latest.project_id,
        latest.resource_id, latest.pipeline_resource_id, latest.current_revision,
        not (latest.current_body -> 'metadata' ? 'pipelineVersionControl') as current_head_normalized,
        head.kernel_resource_id = latest.resource_id as normalized_head_matches,
        coalesce(jsonb_typeof(latest.legacy_state -> 'revisions') = 'array', false)
          and coalesce(jsonb_typeof(latest.legacy_state -> 'branches') = 'array', false)
          and coalesce(jsonb_typeof(latest.legacy_state -> 'proposals') = 'array', false) as legacy_shape_valid,
        (select count(*) from jsonb_array_elements(coalesce(latest.legacy_state -> 'revisions', '[]'::jsonb))) =
          (select count(*) from platform_pipeline_version_control_revisions normalized
           where normalized.organization_id=latest.organization_id and normalized.space_id=latest.space_id
             and normalized.namespace=latest.namespace and normalized.project_id=latest.project_id
             and normalized.resource_id=latest.pipeline_resource_id) as revision_count_matches,
        not exists (
          select 1 from jsonb_array_elements(coalesce(latest.legacy_state -> 'revisions', '[]'::jsonb)) item
          where not exists (select 1 from platform_pipeline_version_control_revisions normalized
            where normalized.organization_id=latest.organization_id and normalized.space_id=latest.space_id
              and normalized.namespace=latest.namespace and normalized.project_id=latest.project_id
              and normalized.resource_id=latest.pipeline_resource_id
              and normalized.revision_id=item ->> 'revisionId')
        ) as revision_ids_match,
        (select count(*) from jsonb_array_elements(coalesce(latest.legacy_state -> 'branches', '[]'::jsonb))) =
          (select count(*) from platform_pipeline_version_control_branches normalized
           where normalized.organization_id=latest.organization_id and normalized.space_id=latest.space_id
             and normalized.namespace=latest.namespace and normalized.project_id=latest.project_id
             and normalized.resource_id=latest.pipeline_resource_id) as branch_count_matches,
        not exists (
          select 1 from jsonb_array_elements(coalesce(latest.legacy_state -> 'branches', '[]'::jsonb)) item
          where not exists (select 1 from platform_pipeline_version_control_branches normalized
            where normalized.organization_id=latest.organization_id and normalized.space_id=latest.space_id
              and normalized.namespace=latest.namespace and normalized.project_id=latest.project_id
              and normalized.resource_id=latest.pipeline_resource_id
              and normalized.branch_name=item ->> 'name')
        ) as branch_ids_match,
        (select count(*) from jsonb_array_elements(coalesce(latest.legacy_state -> 'proposals', '[]'::jsonb))) =
          (select count(*) from platform_pipeline_version_control_proposals normalized
           where normalized.organization_id=latest.organization_id and normalized.space_id=latest.space_id
             and normalized.namespace=latest.namespace and normalized.project_id=latest.project_id
             and normalized.resource_id=latest.pipeline_resource_id) as proposal_count_matches,
        not exists (
          select 1 from jsonb_array_elements(coalesce(latest.legacy_state -> 'proposals', '[]'::jsonb)) item
          where not exists (select 1 from platform_pipeline_version_control_proposals normalized
            where normalized.organization_id=latest.organization_id and normalized.space_id=latest.space_id
              and normalized.namespace=latest.namespace and normalized.project_id=latest.project_id
              and normalized.resource_id=latest.pipeline_resource_id
              and normalized.proposal_id=item ->> 'proposalId')
        ) as proposal_ids_match
      from legacy_versions latest
      left join platform_pipeline_version_control_heads head
        on head.organization_id=latest.organization_id and head.space_id=latest.space_id
       and head.namespace=latest.namespace and head.project_id=latest.project_id
       and head.resource_id=latest.pipeline_resource_id
      where latest.legacy_rank=1
    )
    select to_jsonb(version) - 'current_body' - 'legacy_state' - 'legacy_rank' - 'current_revision' - 'pipeline_resource_id' as version_json,
      version.organization_id, version.space_id, version.namespace, version.project_id,
      version.resource_id, version.pipeline_resource_id, version.revision, version.current_revision,
      octet_length(version.body::text) as logical_bytes,
      readiness.current_head_normalized, readiness.normalized_head_matches, readiness.legacy_shape_valid,
      readiness.revision_count_matches, readiness.revision_ids_match,
      readiness.branch_count_matches, readiness.branch_ids_match,
      readiness.proposal_count_matches, readiness.proposal_ids_match
    from legacy_versions version
    join readiness using (organization_id, space_id, namespace, project_id, resource_id, pipeline_resource_id, current_revision)
    order by version.organization_id, version.space_id, version.namespace, version.resource_id, version.revision
    limit $${limitParameter}`
  };
}

function rowIsReady(row) {
  return ["current_head_normalized", "normalized_head_matches", "legacy_shape_valid",
    "revision_count_matches", "revision_ids_match", "branch_count_matches", "branch_ids_match",
    "proposal_count_matches", "proposal_ids_match"].every((key) => row[key] === true);
}

function itemFromRow(row, archivedAt) {
  return {
    schema: PIPELINE_RESOURCE_HISTORY_ARCHIVE_SCHEMA,
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    projectId: row.project_id,
    resourceId: row.resource_id,
    pipelineResourceId: row.pipeline_resource_id,
    revision: Number(row.revision),
    currentRevisionAtArchive: Number(row.current_revision),
    logicalBytes: Number(row.logical_bytes),
    archivedAt,
    version: row.version_json
  };
}

export async function writePipelineResourceHistoryArchive(path, items) {
  const output = createWriteStream(path, { encoding: "utf8", flags: "wx" });
  const hash = createHash("sha256");
  let bytes = 0;
  try {
    for (const item of items) {
      const line = `${JSON.stringify(item)}\n`;
      bytes += Buffer.byteLength(line);
      hash.update(line);
      if (!output.write(line)) await once(output, "drain");
    }
    output.end();
    await once(output, "finish");
    return { bytes, sha256: hash.digest("hex") };
  } catch (error) {
    output.destroy();
    throw error;
  }
}

async function withReadOnlyTransaction(client, callback) {
  await client.query("begin isolation level repeatable read read only");
  try {
    const result = await callback();
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

export async function archivePipelineResourceHistory(client, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const limit = boundedInteger(options.limit, defaultPipelineResourceHistoryOptions.limit, 50_000);
  const scanLimit = Math.max(limit, boundedInteger(options.scanLimit, defaultPipelineResourceHistoryOptions.scanLimit, 50_000));
  const mode = options.mode === "export" ? "export" : "dry-run";
  return withReadOnlyTransaction(client, async () => {
    const query = buildPipelineResourceHistoryQuery({ tenantScope: options.tenantScope, resultLimit: scanLimit + 1 });
    const result = await client.query(query.sql, query.params);
    const truncated = result.rows.length > scanLimit;
    const inspected = result.rows.slice(0, scanLimit);
    const blocked = inspected.filter((row) => !rowIsReady(row));
    const eligible = inspected.filter(rowIsReady);
    const complete = !truncated && blocked.length === 0 && eligible.length <= limit;
    const plan = {
      inspectedRows: inspected.length,
      eligibleRows: eligible.length,
      blockedRows: blocked.length,
      logicalBytes: eligible.reduce((sum, row) => sum + Number(row.logical_bytes), 0),
      truncated,
      complete,
      resources: new Set(eligible.map((row) => `${row.organization_id}/${row.space_id}/${row.namespace}/${row.resource_id}`)).size,
      blockers: blocked.slice(0, 25).map((row) => ({
        resourceId: row.resource_id,
        revision: Number(row.revision),
        failedChecks: ["current_head_normalized", "normalized_head_matches", "legacy_shape_valid",
          "revision_count_matches", "revision_ids_match", "branch_count_matches", "branch_ids_match",
          "proposal_count_matches", "proposal_ids_match"].filter((key) => row[key] !== true)
      }))
    };
    if (mode === "dry-run") return { mode, status: complete ? (eligible.length ? "planned" : "noop") : "partial", dryRun: true, checkedAt: now.toISOString(), plan };

    const archiveRoot = resolve(options.archiveRoot ?? join(
      options.outputDir ?? defaultPipelineResourceHistoryOptions.outputDir,
      now.toISOString().replace(/[:.]/g, "-")
    ));
    await mkdir(archiveRoot, { recursive: true });
    const items = complete ? eligible.map((row) => itemFromRow(row, now.toISOString())) : [];
    const dataPath = join(archiveRoot, "pipeline-resource-versions.jsonl");
    const content = items.length
      ? await writePipelineResourceHistoryArchive(dataPath, items)
      : { bytes: 0, sha256: undefined };
    const manifestPath = join(archiveRoot, "manifest.json");
    const status = complete ? (items.length ? "ok" : "noop") : "partial";
    const manifest = {
      schema: PIPELINE_RESOURCE_HISTORY_ARCHIVE_SCHEMA,
      mode: "export", status, dryRun: false, checkedAt: now.toISOString(), archiveRoot,
      policy: { resourceKind: PIPELINE_RESOURCE_KIND, resourceType: "data-pipeline", embeddedStateKey: "metadata.pipelineVersionControl" },
      plan, exportedRows: items.length,
      ...(items.length ? { archive: { file: dataPath, fileName: "pipeline-resource-versions.jsonl", exportedRows: items.length, bytes: content.bytes, sha256: content.sha256, complete: true } } : {})
    };
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    return { mode, status, dryRun: false, checkedAt: now.toISOString(), plan, manifestPath, archive: manifest.archive };
  });
}

function archivePath(manifestPath, manifest) {
  if (!manifest.archive) return undefined;
  const configured = manifest.archive.file || join(manifest.archiveRoot || dirname(manifestPath), manifest.archive.fileName);
  return isAbsolute(configured) ? configured : resolve(dirname(manifestPath), configured);
}

function validateArchiveItem(item, lineNumber) {
  if (item.schema !== PIPELINE_RESOURCE_HISTORY_ARCHIVE_SCHEMA || !item.organizationId || !item.spaceId || !item.namespace || !item.resourceId || !Number.isInteger(item.revision) || !item.version) {
    throw new Error(`Pipeline history archive line ${lineNumber} has invalid identity or evidence.`);
  }
  if (item.version.organization_id !== item.organizationId || item.version.space_id !== item.spaceId || item.version.namespace !== item.namespace || item.version.resource_id !== item.resourceId || Number(item.version.revision) !== item.revision || item.version.kind_id !== PIPELINE_RESOURCE_KIND) {
    throw new Error(`Pipeline history archive line ${lineNumber} does not match its version image.`);
  }
}

async function readPipelineResourceHistoryArchive(dataPath, options = {}) {
  const hash = createHash("sha256");
  const keys = new Set();
  const items = options.collect === false ? undefined : [];
  let rows = 0;
  let bytes = 0;
  let batch = [];
  let batchBytes = 0;
  const flush = async () => {
    if (!batch.length || !options.onBatch) return;
    await options.onBatch(batch);
    batch = [];
    batchBytes = 0;
  };
  const input = createReadStream(dataPath, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line) continue;
    const encoded = `${line}\n`;
    const lineBytes = Buffer.byteLength(encoded);
    hash.update(encoded);
    bytes += lineBytes;
    const item = JSON.parse(line);
    rows += 1;
    validateArchiveItem(item, rows);
    const key = `${item.organizationId}\0${item.spaceId}\0${item.namespace}\0${item.resourceId}\0${item.revision}`;
    if (keys.has(key)) throw new Error(`Pipeline history archive contains duplicate version authority at line ${rows}.`);
    keys.add(key);
    if (items) items.push(item);
    if (options.onBatch) {
      if (batch.length && (batch.length >= options.batchSize || batchBytes + lineBytes > options.batchBytes)) await flush();
      batch.push(item);
      batchBytes += lineBytes;
    }
  }
  await flush();
  return { items, rows, bytes, sha256: hash.digest("hex") };
}

export async function loadPipelineResourceHistoryAuthority(manifestPath, options = {}) {
  if (!manifestPath) throw new Error("--archive-manifest is required for Pipeline history apply mode.");
  const resolvedManifest = resolve(manifestPath);
  const manifest = JSON.parse(await readFile(resolvedManifest, "utf8"));
  if (manifest.schema !== PIPELINE_RESOURCE_HISTORY_ARCHIVE_SCHEMA || manifest.dryRun !== false || !["ok", "noop"].includes(manifest.status)) {
    throw new Error("Pipeline history manifest is not a complete governed export.");
  }
  if (manifest.plan?.complete !== true || manifest.archive?.complete !== (Number(manifest.exportedRows) > 0)) {
    throw new Error("Pipeline history manifest cannot authorize an incomplete archive.");
  }
  if (manifest.policy?.resourceKind !== PIPELINE_RESOURCE_KIND || manifest.policy?.resourceType !== "data-pipeline") {
    throw new Error("Pipeline history manifest has an unexpected resource boundary.");
  }
  const expectedRows = Number(manifest.exportedRows ?? 0);
  if (!expectedRows) return { manifestPath: resolvedManifest, items: [], sha256: undefined };
  const dataPath = archivePath(resolvedManifest, manifest);
  if (!dataPath) throw new Error("Pipeline history manifest has no archive file.");
  const fileStats = await stat(dataPath);
  if (fileStats.size !== Number(manifest.archive.bytes)) {
    throw new Error("Pipeline history archive failed size or SHA-256 verification.");
  }
  const evidence = await readPipelineResourceHistoryArchive(dataPath, { collect: options.collectItems !== false });
  if (evidence.sha256 !== manifest.archive.sha256) throw new Error("Pipeline history archive failed size or SHA-256 verification.");
  if (evidence.rows !== expectedRows || Number(manifest.archive.exportedRows) !== expectedRows) throw new Error("Pipeline history archive row count does not match its manifest.");
  return { manifestPath: resolvedManifest, dataPath, expectedRows, items: evidence.items, sha256: evidence.sha256 };
}

export function pipelineResourceHistoryPreflightSql() {
  return `with authority as (
    select * from jsonb_to_recordset($1::jsonb) as item(
      organization_id text, space_id text, namespace text, project_id text, resource_id text,
      pipeline_resource_id text, revision bigint, current_revision_at_archive bigint, version_json jsonb
    )
  )
  select item.resource_id, item.revision
  from authority item
  join platform_resource_versions version
    on version.organization_id=item.organization_id and version.space_id=item.space_id and version.namespace=item.namespace
   and version.resource_id=item.resource_id and version.revision=item.revision
  join platform_resources current_resource
    on current_resource.organization_id=item.organization_id and current_resource.space_id=item.space_id
   and current_resource.namespace=item.namespace and current_resource.resource_id=item.resource_id
  join platform_pipeline_version_control_heads head
    on head.organization_id=item.organization_id and head.space_id=item.space_id and head.namespace=item.namespace
   and head.project_id=item.project_id and head.resource_id=item.pipeline_resource_id
   and head.kernel_resource_id=item.resource_id
  where version.kind_id=$2 and version.body->>'resourceType'='data-pipeline'
    and version.body->'metadata'?'pipelineVersionControl'
    and version.revision < current_resource.revision
    and not (current_resource.body->'metadata'?'pipelineVersionControl')
    and to_jsonb(version)=item.version_json
  for update of version, current_resource, head`;
}

export function pipelineResourceHistoryDeleteSql() {
  return `with authority as (
    select * from jsonb_to_recordset($1::jsonb) as item(organization_id text, space_id text, namespace text, resource_id text, revision bigint)
  ), batch as (
    select version.ctid
    from platform_resource_versions version join authority item
      on version.organization_id=item.organization_id and version.space_id=item.space_id and version.namespace=item.namespace
     and version.resource_id=item.resource_id and version.revision=item.revision
    order by version.organization_id, version.space_id, version.namespace, version.resource_id, version.revision
    limit $2
    for update of version
  ) delete from platform_resource_versions version using batch where version.ctid=batch.ctid returning version.resource_id, version.revision`;
}

export async function enforcePipelineResourceHistory(client, options = {}) {
  const authority = await loadPipelineResourceHistoryAuthority(options.archiveManifestPath, { collectItems: false });
  if (!authority.expectedRows) return { mode: "apply", status: "noop", dryRun: false, deletedRows: 0, residualRows: 0 };
  const batchSize = boundedInteger(options.batchSize, defaultPipelineResourceHistoryOptions.batchSize, 1_000);
  const maxBatches = boundedInteger(options.maxBatches, defaultPipelineResourceHistoryOptions.maxBatches, 100);
  const batchBytes = boundedInteger(options.batchBytes, defaultPipelineResourceHistoryOptions.batchBytes, 128 * 1024 * 1024);
  if (authority.expectedRows > batchSize * maxBatches) throw new Error(`Pipeline history apply bounds allow ${batchSize * maxBatches} rows but the archive has ${authority.expectedRows}.`);
  await client.query("begin");
  try {
    await client.query(`set local lock_timeout='${boundedInteger(options.lockTimeoutMs, 5_000, 120_000)}ms'`);
    await client.query(`set local idle_in_transaction_session_timeout='${boundedInteger(options.idleTimeoutMs, 15_000, 120_000)}ms'`);
    let deletedRows = 0;
    const batches = [];
    const secondPass = await readPipelineResourceHistoryArchive(authority.dataPath, {
      collect: false, batchSize, batchBytes,
      onBatch: async (archiveItems) => {
        if (batches.length >= maxBatches) throw new Error("Pipeline history apply exceeded maxBatches.");
        const items = archiveItems.map((item) => ({
          organization_id: item.organizationId, space_id: item.spaceId, namespace: item.namespace,
          project_id: item.projectId, resource_id: item.resourceId, pipeline_resource_id: item.pipelineResourceId,
          revision: item.revision, current_revision_at_archive: item.currentRevisionAtArchive, version_json: item.version
        }));
        const json = JSON.stringify(items);
        const preflight = await client.query(pipelineResourceHistoryPreflightSql(), [json, PIPELINE_RESOURCE_KIND]);
        if (preflight.rowCount !== items.length) throw new Error(`Pipeline history preflight expected ${items.length} exact safe rows, found ${preflight.rowCount}.`);
        const result = await client.query(pipelineResourceHistoryDeleteSql(), [json, items.length]);
        if (result.rowCount !== items.length) throw new Error(`Pipeline history batch deleted ${result.rowCount ?? 0} of ${items.length} authorized rows.`);
        deletedRows += result.rowCount;
        batches.push({ batch: batches.length + 1, deletedRows: result.rowCount });
      }
    });
    if (secondPass.sha256 !== authority.sha256 || secondPass.rows !== authority.expectedRows) throw new Error("Pipeline history archive changed during apply; rolling back.");
    if (deletedRows !== authority.expectedRows) throw new Error(`Pipeline history apply deleted ${deletedRows} of ${authority.expectedRows} authorized rows.`);
    const residualRows = 0;
    await client.query("commit");
    return { mode: "apply", status: "ok", dryRun: false, archiveManifestPath: authority.manifestPath, archiveSha256: authority.sha256, deletedRows, batches, residualRows };
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

function stringArg(args, name) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1]?.trim() ? args[index + 1].trim() : undefined;
}

function tenantScopeArgs(args) {
  const organizationId = stringArg(args, "--organization-id");
  const spaceId = stringArg(args, "--space-id");
  const namespace = stringArg(args, "--namespace");
  return organizationId || spaceId || namespace ? normalizeTenantScope({ organizationId, spaceId, namespace }) : undefined;
}

async function loadDotEnv(path) {
  try {
    for (const line of (await readFile(path, "utf8")).split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index > 0 && !process.env[trimmed.slice(0, index).trim()]) process.env[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim();
    }
  } catch { /* optional */ }
}

function printHelp() {
  console.log(`Pipeline Resource Kernel legacy history governance

Default mode is read-only. --export writes complete JSONL evidence plus a SHA-256 manifest.
--yes requires that manifest, locks and rechecks every exact row, preserves current heads and normalized Pipeline VC state, then deletes only archived legacy version rows.
Incomplete scans, mismatched normalized state, changed rows, and missing heads fail closed.

Usage:
  npm run db:pipeline-resource-history:retention
  npm run db:pipeline-resource-history:retention -- --export
  npm run db:pipeline-resource-history:retention -- --yes --archive-manifest path/to/manifest.json

Options: --limit N --scan-limit N --batch-size N --max-batches N
         --organization-id ID --space-id ID --namespace NS --strict`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return printHelp();
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  const target = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!target) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  const apply = args.includes("--yes");
  const exportMode = args.includes("--export");
  if (apply && exportMode) throw new Error("Choose either --export or --yes.");
  const pool = new Pool({ connectionString: target.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    const result = apply
      ? await enforcePipelineResourceHistory(client, {
        archiveManifestPath: stringArg(args, "--archive-manifest"),
        batchSize: stringArg(args, "--batch-size"), maxBatches: stringArg(args, "--max-batches")
      })
      : await archivePipelineResourceHistory(client, {
        mode: exportMode ? "export" : "dry-run", tenantScope: tenantScopeArgs(args),
        limit: stringArg(args, "--limit"), scanLimit: stringArg(args, "--scan-limit"),
        outputDir: resolve(stringArg(args, "--output-dir") ?? join(root, defaultPipelineResourceHistoryOptions.outputDir))
      });
    if (args.includes("--strict") && result.status === "partial") throw new Error("Pipeline history strict mode rejected an incomplete or blocked scan.");
    console.log(JSON.stringify({ databaseSource: target.source, ...result }, null, 2));
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error instanceof Error ? error.stack ?? error.message : error); process.exitCode = 1; });
}
