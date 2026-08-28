import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import pg from "pg";

import {
  bootstrapFoundryPlatformRuntimeRole,
  ensureFoundryPlatformSchemaGrantRole
} from "./foundry_platform_db_roles.mjs";
import {
  assertSafeSchemaBootstrapState,
  readSchemaBootstrapState
} from "./foundry_platform_db_schema_safety.mjs";
import {
  lockAndVerifyCurrentRebuildState,
  verifySchemaRebuildProtection
} from "./foundry_platform_db_schema_rebuild_protection.mjs";
import { resolveMigrationDatabaseConfig } from "./foundry_platform_db_secret_config.mjs";

const { Pool } = pg;
const root = resolve(process.cwd());
const SCHEMA_FILE_PATTERN = /^[a-z0-9][a-z0-9_-]*\.sql$/;
const SCHEMA_CHECKSUM_PATTERN = /^[a-f0-9]{64}$/;
const SCHEMA_RETIREMENT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SCHEMA_MANIFEST_FILENAME = "manifest.json";
const SCHEMA_LOCK_KEY = 2051700526;
const SCHEMA_ERROR_LIMIT = 4000;
// Tables that need explicit reset coverage are removed only during an explicit rebuild.
// Normal additive applies must preserve their data for the convergence module.
export const REBUILD_ONLY_DROP_TABLES = [
  "platform_governed_write_outbox_alerts",
  "platform_ontology_generated_join_edge_candidate_mutations",
  "platform_ontology_generated_join_edge_candidates",
  "platform_ontology_generated_join_edges",
  "platform_ontology_generated_join_edge_heads",
  "platform_object_index_snapshot_link_refs",
  "platform_object_index_snapshot_provider_refs",
  "platform_data_connection_mirror_heads",
  "platform_data_connection_mirror_generation_events",
  "platform_data_connection_mirror_generation_rows",
  "platform_data_connection_mirror_generations",
  "platform_project_ontology_resource_access_grants",
  "platform_project_ontology_resource_access_policies",
  "platform_pipeline_replay_sweep_alerts",
  "platform_pipeline_replay_sweep_statuses",
  "platform_pipeline_replay_sweep_resources",
  "platform_pipeline_replay_sweeps",
  "platform_pipeline_replay_resources",
  "platform_dataset_kernel_projection_heads",
  "platform_simulation_worker_fleet_alert_events",
  "platform_simulation_worker_fleet_alert_states",
  "platform_simulation_worker_fleet_observations",
  "platform_simulation_worker_registrations",
  "platform_agent_runtime_session_files",
  "platform_agent_runtime_sessions",
  "platform_admin_contact_requests",
  "platform_indexed_object_spatial_points",
  "platform_indexed_object_spatial_tracks",
  "platform_marketplace_catalog_projection_state",
  "platform_marketplace_catalog_projection",
  "platform_pipeline_version_control_heads",
  "platform_pipeline_version_control_workspaces",
  "platform_pipeline_version_control_revisions",
  "platform_pipeline_version_control_branches",
  "platform_pipeline_version_control_proposals",
  "platform_pipeline_version_control_fallbacks"
];

function printHelp() {
  console.log([
    "Foundry PostgreSQL schema baseline apply",
    "",
    "Usage:",
    "  npm run db:schema:apply",
    "  node tools/database/apply_foundry_platform_db_schema.mjs --acknowledge-maintenance-window --migration-protection-evidence <path>",
    "  node tools/database/apply_foundry_platform_db_schema.mjs --rebuild --acknowledge-data-reset --rebuild-protection-evidence <path>",
    "",
    "Behavior:",
    "  Applies manifest-ordered apps/api/schema/baseline/*.sql modules.",
    "  Validates retiredModules provenance but never executes retired module SQL.",
    "  Without --rebuild, already-applied module checksums must match platform_schema_baseline.",
    "  A non-empty database with pending modules requires a maintenance-window acknowledgement plus fresh encrypted-backup",
    "  and isolated full-table restore evidence; all pending modules then run under one transaction and write fence.",
    "  With --rebuild and verified protection, every baseline module is executed from the beginning; the first module resets platform-owned tables.",
    "  A non-empty --rebuild requires explicit data-reset acknowledgement plus fresh encrypted-backup and isolated full-table restore evidence.",
    "  Use npm run db:schema:rebuild for the safe rebuild plan and orchestrated apply command.",
    "  Empty bootstrap uses per-module transactions; protected upgrades and rebuilds use one atomic transaction with an all-table write fence.",
    "",
    "Prefers FOUNDRY_MIGRATION_DATABASE_URL; FOUNDRY_DATABASE_URL and DATABASE_URL remain development fallbacks.",
    "Container deployments use PLATFORM_POSTGRES_PASSWORD_FILE and PLATFORM_POSTGRES_APP_PASSWORD_FILE.",
    "When PLATFORM_POSTGRES_APP_USER and a runtime-role password source are set, the least-privilege runtime role is reconciled after migration."
  ].join("\n"));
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
      const value = trimmed.slice(index + 1).trim();
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  } catch {
    return;
  }
}

function parseOptions(args) {
  const options = {
    rebuild: false,
    acknowledgeDataReset: false,
    acknowledgeMaintenanceWindow: false,
    rebuildProtectionEvidence: undefined,
    migrationProtectionEvidence: undefined
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--rebuild") options.rebuild = true;
    else if (arg === "--acknowledge-data-reset") options.acknowledgeDataReset = true;
    else if (arg === "--acknowledge-maintenance-window") options.acknowledgeMaintenanceWindow = true;
    else if (arg === "--rebuild-protection-evidence") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) throw new Error("--rebuild-protection-evidence requires a path.");
      if (options.rebuildProtectionEvidence) throw new Error("--rebuild-protection-evidence may be specified only once.");
      options.rebuildProtectionEvidence = value;
      index += 1;
    } else if (arg === "--migration-protection-evidence") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) throw new Error("--migration-protection-evidence requires a path.");
      if (options.migrationProtectionEvidence) throw new Error("--migration-protection-evidence may be specified only once.");
      options.migrationProtectionEvidence = value;
      index += 1;
    } else {
      throw new Error(`Unknown schema apply option: ${arg}`);
    }
  }
  if (!options.rebuild && (options.acknowledgeDataReset || options.rebuildProtectionEvidence)) {
    throw new Error("Schema rebuild protection options require --rebuild.");
  }
  if (options.rebuild && (options.acknowledgeMaintenanceWindow || options.migrationProtectionEvidence)) {
    throw new Error("Schema migration protection options cannot be combined with --rebuild.");
  }
  if (!options.migrationProtectionEvidence && options.acknowledgeMaintenanceWindow) {
    throw new Error("--acknowledge-maintenance-window requires --migration-protection-evidence.");
  }
  if (options.migrationProtectionEvidence && !options.acknowledgeMaintenanceWindow) {
    throw new Error("--migration-protection-evidence requires --acknowledge-maintenance-window.");
  }
  return options;
}

const rawArgs = process.argv.slice(2);
if (rawArgs.includes("--help") || rawArgs.includes("-h")) {
  printHelp();
  process.exit(0);
}
const options = parseOptions(rawArgs);
const {
  rebuild,
  acknowledgeDataReset,
  acknowledgeMaintenanceWindow,
  rebuildProtectionEvidence,
  migrationProtectionEvidence
} = options;
const rebuildProtection = rebuildProtectionEvidence
  ? await verifySchemaRebuildProtection({ root, evidencePath: rebuildProtectionEvidence })
  : undefined;
const migrationProtection = migrationProtectionEvidence
  ? await verifySchemaRebuildProtection({ root, evidencePath: migrationProtectionEvidence })
  : undefined;

await loadDotEnv(join(root, ".env"));

const {
  connectionString,
  runtimeRole,
  runtimePassword
} = await resolveMigrationDatabaseConfig(process.env);

const schemaDir = join(root, "apps", "api", "schema", "baseline");
const files = await loadSchemaBaselineModuleFilenames(schemaDir);
const schemas = await Promise.all(files.map(async (filename) => {
  const sql = await readFile(join(schemaDir, filename), "utf8");
  return { filename, version: schemaVersion(filename), checksum: schemaChecksum(sql), sql };
}));

async function loadSchemaBaselineModuleFilenames(schemaDir) {
  const manifest = JSON.parse(await readFile(join(schemaDir, SCHEMA_MANIFEST_FILENAME), "utf8"));
  if (manifest.kind !== "postgres_schema_baseline_manifest" || manifest.version !== 1) {
    throw new Error(`Invalid PostgreSQL schema baseline manifest in ${schemaDir}.`);
  }
  if (!Array.isArray(manifest.modules) || !manifest.modules.length || manifest.modules.some((file) => !SCHEMA_FILE_PATTERN.test(file))) {
    throw new Error(`PostgreSQL schema baseline manifest in ${schemaDir} must list ordered SQL modules.`);
  }
  const sqlFiles = (await readdir(schemaDir)).filter((file) => SCHEMA_FILE_PATTERN.test(file)).sort();
  if (sqlFiles.join("|") !== manifest.modules.join("|")) {
    throw new Error(
      `PostgreSQL schema baseline module mismatch in ${schemaDir}; manifest has ${manifest.modules.join(", ")}, directory has ${sqlFiles.join(", ")}.`
    );
  }
  await validateActiveModuleChecksums(schemaDir, manifest);
  const retiredModules = manifest.retiredModules ?? [];
  if (!Array.isArray(retiredModules)) {
    throw new Error(`PostgreSQL schema baseline manifest in ${schemaDir} must list retiredModules as an array.`);
  }
  const activeVersions = new Set(manifest.modules.map(schemaVersion));
  const retiredVersions = new Set();
  for (const retirement of retiredModules) {
    const valid = retirement
      && typeof retirement === "object"
      && typeof retirement.version === "string"
      && typeof retirement.filename === "string"
      && schemaVersion(retirement.filename) === retirement.version
      && SCHEMA_FILE_PATTERN.test(retirement.filename)
      && SCHEMA_CHECKSUM_PATTERN.test(retirement.checksum)
      && SCHEMA_RETIREMENT_DATE_PATTERN.test(retirement.retiredAt)
      && typeof retirement.reason === "string"
      && retirement.reason.trim().length > 0;
    if (!valid || activeVersions.has(retirement.version) || retiredVersions.has(retirement.version)) {
      throw new Error(`Invalid retired PostgreSQL schema baseline module in ${schemaDir}.`);
    }
    retiredVersions.add(retirement.version);
  }
  if (retiredModules.map((item) => item.version).join("|") !== [...retiredModules].sort((left, right) => left.version.localeCompare(right.version)).map((item) => item.version).join("|")) {
    throw new Error(`Retired PostgreSQL schema baseline modules in ${schemaDir} must be ordered by version.`);
  }
  return manifest.modules;
}

async function validateActiveModuleChecksums(schemaDir, manifest) {
  const checksums = manifest.moduleChecksums;
  if (
    !checksums
    || typeof checksums !== "object"
    || Array.isArray(checksums)
    || Object.keys(checksums).join("|") !== manifest.modules.join("|")
  ) {
    throw new Error(`PostgreSQL schema baseline manifest in ${schemaDir} must pin every active module checksum in module order.`);
  }
  for (const filename of manifest.modules) {
    const expected = checksums[filename];
    const actual = schemaChecksum(await readFile(join(schemaDir, filename), "utf8"));
    if (!SCHEMA_CHECKSUM_PATTERN.test(expected) || expected !== actual) {
      throw new Error(`PostgreSQL schema baseline immutable module checksum mismatch: ${filename}. Add a new convergence module instead of editing an active module.`);
    }
  }
}

function schemaVersion(filename) {
  return filename.replace(/\.sql$/, "");
}

function schemaChecksum(sql) {
  return createHash("sha256").update(sql).digest("hex");
}

function schemaErrorMessage(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, SCHEMA_ERROR_LIMIT);
}

async function ensureSchemaBaselineTable(client) {
  await client.query(
    `create table if not exists platform_schema_baseline (
       version text primary key,
       filename text not null,
       checksum text not null,
       status text not null default 'applied',
       started_at timestamptz not null default now(),
       applied_at timestamptz,
       completed_at timestamptz,
       error text
     )`
  );
}

async function countPendingSchemas(client, schemas, baselineExists) {
  if (!baselineExists) return schemas.length;
  const result = await client.query(
    `select version, checksum, status
       from platform_schema_baseline
      where version = any($1::text[])`,
    [schemas.map((schema) => schema.version)]
  );
  const applied = new Map(result.rows.map((row) => [row.version, row]));
  return schemas.filter((schema) => {
    const row = applied.get(schema.version);
    return row?.status !== "applied" || row.checksum !== schema.checksum;
  }).length;
}

async function applySchemaFile(client, schema, options = {}) {
  const existing = await client.query(
    `select version, filename, checksum, status
     from platform_schema_baseline
     where version = $1`,
    [schema.version]
  );
  const row = existing.rows[0];
  if (!options.rebuild && row?.status === "applied") {
    if (row.checksum && row.checksum !== schema.checksum) {
      throw new Error(
        `Schema baseline checksum mismatch for ${schema.filename}; database has ${row.checksum}, file has ${schema.checksum}.`
      );
    }
    await client.query(
      `update platform_schema_baseline
       set filename = $2,
           checksum = $3,
           status = 'applied',
           started_at = coalesce(started_at, now()),
           applied_at = coalesce(applied_at, now()),
           completed_at = coalesce(completed_at, applied_at, now()),
           error = null
       where version = $1`,
      [schema.version, schema.filename, schema.checksum]
    );
    console.log(row.checksum ? `verified ${schema.filename}` : `baselined ${schema.filename}`);
    return;
  }

  if (!options.transactionManaged) await client.query("begin");
  try {
    await client.query(
      `insert into platform_schema_baseline
         (version, filename, checksum, status, started_at, applied_at, completed_at, error)
       values ($1, $2, $3, 'running', now(), null, null, null)
       on conflict (version)
       do update set filename = excluded.filename,
                     checksum = excluded.checksum,
                     status = 'running',
                     started_at = now(),
                     applied_at = null,
                     completed_at = null,
                     error = null`,
      [schema.version, schema.filename, schema.checksum]
    );
    await client.query(schema.sql);
    await client.query(
      `insert into platform_schema_baseline
         (version, filename, checksum, status, started_at, applied_at, completed_at, error)
       values ($1, $2, $3, 'applied', now(), now(), now(), null)
       on conflict (version)
       do update set filename = excluded.filename,
                     checksum = excluded.checksum,
                     status = 'applied',
                     started_at = coalesce(platform_schema_baseline.started_at, excluded.started_at),
                     applied_at = excluded.applied_at,
                     completed_at = excluded.completed_at,
                     error = null`,
      [schema.version, schema.filename, schema.checksum]
    );
    if (!options.transactionManaged) await client.query("commit");
    console.log(`applied ${schema.filename}`);
  } catch (error) {
    if (options.transactionManaged) throw error;
    try {
      await client.query("rollback");
      await client.query(
        `insert into platform_schema_baseline
           (version, filename, checksum, status, started_at, applied_at, completed_at, error)
         values ($1, $2, $3, 'failed', now(), null, now(), $4)
         on conflict (version)
         do update set filename = excluded.filename,
                       checksum = excluded.checksum,
                       status = 'failed',
                       completed_at = now(),
                       error = excluded.error`,
        [schema.version, schema.filename, schema.checksum, schemaErrorMessage(error)]
      );
    } catch {
      // Preserve the original schema application error.
    }
    throw error;
  }
}

const pool = new Pool({ connectionString, max: 1, application_name: "foundry-db-migrator" });
const client = await pool.connect();
let locked = false;
let protectedTransactionOpen = false;
try {
  await client.query("select pg_advisory_lock($1)", [SCHEMA_LOCK_KEY]);
  locked = true;
  const bootstrapState = await readSchemaBootstrapState(client);
  const pendingSchemaCount = await countPendingSchemas(client, schemas, bootstrapState.baselineExists);
  assertSafeSchemaBootstrapState({
    rebuild,
    acknowledgeDataReset,
    acknowledgeMaintenanceWindow,
    rebuildProtection,
    migrationProtection,
    pendingSchemaCount,
    ...bootstrapState
  });
  if (rebuild) {
    await client.query("begin");
    protectedTransactionOpen = true;
    try {
      if (bootstrapState.platformRelationCount > 0) {
        await lockAndVerifyCurrentRebuildState(client, rebuildProtection);
      }
      for (const table of REBUILD_ONLY_DROP_TABLES) {
        await client.query(`drop table if exists ${table} cascade`);
      }
      await ensureFoundryPlatformSchemaGrantRole(client);
      await ensureSchemaBaselineTable(client);
      for (const schema of schemas) await applySchemaFile(client, schema, { rebuild: true, transactionManaged: true });
      if (runtimeRole && runtimePassword) {
        const posture = await bootstrapFoundryPlatformRuntimeRole(client, { runtimeRole, runtimePassword });
        console.log(`reconciled least-privilege runtime role ${posture.rolname}`);
      }
      await client.query("commit");
      protectedTransactionOpen = false;
    } catch (error) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the rebuild failure; releasing the client closes the transaction.
      }
      protectedTransactionOpen = false;
      throw error;
    }
  } else if (pendingSchemaCount > 0 && bootstrapState.platformRelationCount > 0) {
    await client.query("begin");
    protectedTransactionOpen = true;
    try {
      await lockAndVerifyCurrentRebuildState(client, migrationProtection);
      await ensureFoundryPlatformSchemaGrantRole(client);
      await ensureSchemaBaselineTable(client);
      for (const schema of schemas) await applySchemaFile(client, schema, { rebuild: false, transactionManaged: true });
      if (runtimeRole && runtimePassword) {
        const posture = await bootstrapFoundryPlatformRuntimeRole(client, { runtimeRole, runtimePassword });
        console.log(`reconciled least-privilege runtime role ${posture.rolname}`);
      }
      await client.query("commit");
      protectedTransactionOpen = false;
    } catch (error) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the protected migration failure; releasing the client closes the transaction.
      }
      protectedTransactionOpen = false;
      throw error;
    }
  } else {
    if (pendingSchemaCount > 0) await ensureFoundryPlatformSchemaGrantRole(client);
    await ensureSchemaBaselineTable(client);
    for (const schema of schemas) await applySchemaFile(client, schema, { rebuild: false });
    if (runtimeRole && runtimePassword) {
      const posture = await bootstrapFoundryPlatformRuntimeRole(client, { runtimeRole, runtimePassword });
      console.log(`reconciled least-privilege runtime role ${posture.rolname}`);
    }
  }
} finally {
  if (protectedTransactionOpen) {
    try {
      await client.query("rollback");
    } catch {
      // Releasing the client closes the failed transaction.
    }
  }
  if (locked) {
    try {
      await client.query("select pg_advisory_unlock($1)", [SCHEMA_LOCK_KEY]);
    } catch {
      // Releasing the client will close the session if unlock fails.
    }
  }
  client.release();
  await pool.end();
}
