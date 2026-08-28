import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

const DEFAULT_ORGANIZATION_ID = "platform";
const DEFAULT_SPACE_ID = "platform-default";
const DEFAULT_NAMESPACE = "foundry-platform";

export function parsePipelineWorkspaceGcArgs(args) {
  const value = (name, fallback) => {
    const index = args.indexOf(name);
    return (index >= 0 ? args[index + 1] : undefined)?.trim() || fallback;
  };
  const integer = (name, fallback, minimum, maximum) => {
    const parsed = Number(value(name, String(fallback)));
    if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
      throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
    }
    return parsed;
  };
  return {
    execute: args.includes("--yes"),
    organizationId: value("--organization-id", DEFAULT_ORGANIZATION_ID),
    spaceId: value("--space-id", DEFAULT_SPACE_ID),
    namespace: value("--namespace", DEFAULT_NAMESPACE),
    minimumAgeHours: integer("--minimum-age-hours", 24, 1, 24 * 365),
    batchSize: integer("--batch-size", 100, 1, 500),
    maxBatches: integer("--max-batches", 10, 1, 100)
  };
}

export function pipelineWorkspaceGcCandidateSql() {
  return `select workspace.workspace_digest, workspace.logical_bytes, workspace.created_at
from platform_pipeline_version_control_workspaces workspace
where workspace.organization_id = $1 and workspace.space_id = $2 and workspace.namespace = $3
  and workspace.created_at < $4::timestamptz
  and not exists (
    select 1 from platform_pipeline_version_control_revisions revision
    where revision.organization_id = workspace.organization_id
      and revision.space_id = workspace.space_id
      and revision.namespace = workspace.namespace
      and revision.workspace_digest = workspace.workspace_digest
  )
  and not exists (
    select 1 from platform_pipeline_version_control_branches branch
    where branch.organization_id = workspace.organization_id
      and branch.space_id = workspace.space_id
      and branch.namespace = workspace.namespace
      and branch.workspace_digest = workspace.workspace_digest
  )
order by workspace.created_at asc, workspace.workspace_digest asc
limit $5`;
}

function pipelineWorkspaceGcDeleteSql() {
  return `with candidates as materialized (
  select workspace.workspace_digest
  from platform_pipeline_version_control_workspaces workspace
  where workspace.organization_id = $1 and workspace.space_id = $2 and workspace.namespace = $3
    and workspace.created_at < $4::timestamptz
    and not exists (
      select 1 from platform_pipeline_version_control_revisions revision
      where revision.organization_id = workspace.organization_id
        and revision.space_id = workspace.space_id
        and revision.namespace = workspace.namespace
        and revision.workspace_digest = workspace.workspace_digest
    )
    and not exists (
      select 1 from platform_pipeline_version_control_branches branch
      where branch.organization_id = workspace.organization_id
        and branch.space_id = workspace.space_id
        and branch.namespace = workspace.namespace
        and branch.workspace_digest = workspace.workspace_digest
    )
  order by workspace.created_at asc, workspace.workspace_digest asc
  for update skip locked
  limit $5
), deleted as (
  delete from platform_pipeline_version_control_workspaces workspace
  using candidates
  where workspace.organization_id = $1 and workspace.space_id = $2 and workspace.namespace = $3
    and workspace.workspace_digest = candidates.workspace_digest
    and not exists (
      select 1 from platform_pipeline_version_control_revisions revision
      where revision.organization_id = workspace.organization_id
        and revision.space_id = workspace.space_id
        and revision.namespace = workspace.namespace
        and revision.workspace_digest = workspace.workspace_digest
    )
    and not exists (
      select 1 from platform_pipeline_version_control_branches branch
      where branch.organization_id = workspace.organization_id
        and branch.space_id = workspace.space_id
        and branch.namespace = workspace.namespace
        and branch.workspace_digest = workspace.workspace_digest
    )
  returning workspace.logical_bytes
)
select count(*)::int as deleted_count, coalesce(sum(logical_bytes), 0)::bigint as deleted_logical_bytes
from deleted`;
}

async function setTenant(client, options) {
  await client.query("select set_config('app.organization_id', $1, true), set_config('app.space_id', $2, true)", [
    options.organizationId,
    options.spaceId
  ]);
}

async function dryRun(client, options, cutoff) {
  await client.query("begin transaction read only");
  try {
    await setTenant(client, options);
    const limit = options.batchSize * options.maxBatches + 1;
    const result = await client.query(pipelineWorkspaceGcCandidateSql(), [
      options.organizationId,
      options.spaceId,
      options.namespace,
      cutoff,
      limit
    ]);
    await client.query("commit");
    const bounded = result.rows.slice(0, limit - 1);
    return {
      candidateCount: bounded.length,
      candidateLogicalBytes: bounded.reduce((total, row) => total + Number(row.logical_bytes), 0),
      truncated: result.rows.length === limit,
      sampleDigests: bounded.slice(0, 10).map((row) => row.workspace_digest)
    };
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  }
}

async function execute(client, options, cutoff) {
  let deletedCount = 0;
  let deletedLogicalBytes = 0;
  let batches = 0;
  for (; batches < options.maxBatches; batches += 1) {
    await client.query("begin");
    try {
      await setTenant(client, options);
      const result = await client.query(pipelineWorkspaceGcDeleteSql(), [
        options.organizationId,
        options.spaceId,
        options.namespace,
        cutoff,
        options.batchSize
      ]);
      await client.query("commit");
      const count = Number(result.rows[0]?.deleted_count ?? 0);
      deletedCount += count;
      deletedLogicalBytes += Number(result.rows[0]?.deleted_logical_bytes ?? 0);
      if (count < options.batchSize) break;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    }
  }
  return { deletedCount, deletedLogicalBytes, batches: Math.min(batches + 1, options.maxBatches) };
}

async function loadDotEnv(path) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      if (!process.env[key]) process.env[key] = trimmed.slice(index + 1).trim();
    }
  } catch {
    // Database configuration can be injected by the runtime.
  }
}

function repoRoot(start) {
  let current = start;
  for (;;) {
    if (existsSync(join(current, "package.json")) && existsSync(join(current, "apps", "api"))) return current;
    const parent = dirname(current);
    if (parent === current) throw new Error("Could not resolve repository root");
    current = parent;
  }
}

function help() {
  console.log([
    "Pipeline content-addressed workspace garbage collector (dry-run by default)",
    "",
    "Usage:",
    "  npm run db:pipeline-version-control:gc",
    "  npm run db:pipeline-version-control:gc -- --yes",
    "",
    "Options: --minimum-age-hours, --batch-size, --max-batches, --organization-id, --space-id, --namespace",
    "",
    "Only workspaces older than the cutoff with zero revision and zero branch references are eligible."
  ].join("\n"));
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();
  const options = parsePipelineWorkspaceGcArgs(args);
  const root = repoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  const connectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL
    || process.env.FOUNDRY_DATABASE_URL
    || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("FOUNDRY_MIGRATION_DATABASE_URL, FOUNDRY_DATABASE_URL, or DATABASE_URL is required");
  }
  const cutoff = new Date(Date.now() - options.minimumAgeHours * 60 * 60 * 1000).toISOString();
  const pool = new pg.Pool({ connectionString });
  const client = await pool.connect();
  try {
    const plan = await dryRun(client, options, cutoff);
    console.log(JSON.stringify({
      kind: "pipeline_version_control_workspace_gc_plan",
      mode: options.execute ? "execute" : "dry-run",
      cutoff,
      tenant: { organizationId: options.organizationId, spaceId: options.spaceId },
      namespace: options.namespace,
      bounds: { batchSize: options.batchSize, maxBatches: options.maxBatches },
      ...plan
    }, null, 2));
    if (!options.execute) return;
    console.log(JSON.stringify({
      kind: "pipeline_version_control_workspace_gc_result",
      status: "compacted",
      ...(await execute(client, options, cutoff))
    }, null, 2));
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
