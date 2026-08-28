import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import pg from "pg";

import { readPlatformPostgresBackupInventory } from "../../apps/api/src/platform/governed-tasks/platform_postgres_backup_inventory.js";
import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";
import {
  assertOntologyResourceAccessMigrationAudit,
  assertOntologyResourceAccessMigrationProtection,
  ontologyResourceAccessMigrationApplySql,
  ontologyResourceAccessMigrationAudit,
  ontologyResourceAccessMigrationAuditSql,
  parseOntologyResourceAccessMigrationArgs
} from "./platform_ontology_resource_access_migration.mjs";

const { Pool } = pg;
const MIGRATION_LOCK_NAME = "foundry:ontology-resource-access-migration:v1";

async function loadDotEnv(path: string): Promise<void> {
  try {
    const source = await readFile(path, "utf8");
    for (const line of source.split(/\r?\n/u)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const separator = trimmed.indexOf("=");
      if (separator <= 0) continue;
      const key = trimmed.slice(0, separator).trim();
      if (!process.env[key]) process.env[key] = trimmed.slice(separator + 1).trim();
    }
  } catch {
    // Runtime environments may inject database configuration without a local .env file.
  }
}

function help(): void {
  console.log([
    "Foundry Ontology resource ACL normalization migration (read-only by default)",
    "",
    "Usage:",
    "  npm run db:ontology-resource-access:migrate",
    "  npm run db:ontology-resource-access:migrate -- --apply --expect-backup-sha256 SHA256 --acknowledge-maintenance-window",
    "",
    "Options:",
    "  --policy PATH   Backup policy path relative to the repository root",
    "",
    "Read-only mode audits embedded project ACLs and normalized-table convergence.",
    "Apply requires FOUNDRY_MIGRATION_DATABASE_URL, BYPASSRLS or superuser scope,",
    "a matching encrypted and isolated-restore verified backup, verified continuity anchors,",
    "and explicit maintenance-window acknowledgement.",
    "The migration copies policies and exact capability grants; it never updates or deletes project JSON."
  ].join("\n"));
}

async function schemaState(client: pg.PoolClient) {
  const result = await client.query<{
    policies: string | null;
    grants: string | null;
    resource_key_columns: string;
  }>(`select to_regclass('platform_project_ontology_resource_access_policies')::text as policies,
            to_regclass('platform_project_ontology_resource_access_grants')::text as grants,
            (select count(*) from information_schema.columns
              where table_schema = current_schema()
                and ((table_name = 'platform_project_ontology_resource_access_policies' and column_name = 'resource_id_key')
                  or (table_name = 'platform_project_ontology_resource_access_grants' and column_name = 'resource_id_key')))::text
              as resource_key_columns`);
  const row = result.rows[0];
  return {
    policiesTable: row?.policies ?? null,
    grantsTable: row?.grants ?? null,
    normalizedResourceKeys: Number(row?.resource_key_columns ?? 0) === 2,
    ready: Boolean(row?.policies && row.grants && Number(row.resource_key_columns) === 2)
  };
}

async function migrationAudit(client: pg.PoolClient) {
  const result = await client.query(ontologyResourceAccessMigrationAuditSql);
  return ontologyResourceAccessMigrationAudit(result.rows[0]);
}

async function assertMigrationRole(client: pg.PoolClient): Promise<void> {
  const result = await client.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
    "select role.rolsuper, role.rolbypassrls from pg_roles role where role.rolname = current_user"
  );
  if (!result.rows[0]?.rolsuper && !result.rows[0]?.rolbypassrls) {
    throw new Error("Ontology resource ACL migration apply requires a PostgreSQL role with BYPASSRLS or superuser scope");
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();
  const options = parseOntologyResourceAccessMigrationArgs(args);
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  const target = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!target) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  if (options.apply && target.source !== "FOUNDRY_MIGRATION_DATABASE_URL") {
    throw new Error("Ontology resource ACL migration apply requires FOUNDRY_MIGRATION_DATABASE_URL; runtime URL fallbacks are read-only");
  }
  const protection = options.apply
    ? assertOntologyResourceAccessMigrationProtection(
        await readPlatformPostgresBackupInventory(root, options.policyPath),
        options.expectedBackupSha256
      )
    : null;
  const pool = new Pool({ connectionString: target.connectionString, max: 1 });
  const client = await pool.connect();
  let locked = false;
  let transactionOpen = false;
  try {
    const schema = await schemaState(client);
    const before = schema.ready ? await migrationAudit(client) : null;
    console.log(JSON.stringify({
      kind: "platform_ontology_resource_access_migration_plan",
      mode: options.apply ? "apply" : "read_only",
      databaseUrlSource: target.source,
      protection,
      schema,
      before
    }, null, 2));
    if (!options.apply) return;
    if (!schema.ready) throw new Error("Ontology resource ACL normalized schema migration is not applied");
    assertOntologyResourceAccessMigrationAudit(before);
    await assertMigrationRole(client);
    const lock = await client.query<{ locked: boolean }>(
      "select pg_try_advisory_lock(hashtext($1)) as locked",
      [MIGRATION_LOCK_NAME]
    );
    locked = lock.rows[0]?.locked === true;
    if (!locked) throw new Error("Another Ontology resource ACL migration is already running");

    await client.query("begin");
    transactionOpen = true;
    await client.query("set local lock_timeout = '5s'");
    await client.query("set local statement_timeout = '10min'");
    await client.query("lock table platform_projects in share mode");
    await client.query("lock table platform_project_ontology_resource_access_policies in share row exclusive mode");
    await client.query("lock table platform_project_ontology_resource_access_grants in share row exclusive mode");
    const lockedBefore = await migrationAudit(client);
    assertOntologyResourceAccessMigrationAudit(lockedBefore);
    const migrated = await client.query<{ inserted_policies: number; inserted_grants: number }>(
      ontologyResourceAccessMigrationApplySql
    );
    const after = await migrationAudit(client);
    assertOntologyResourceAccessMigrationAudit(after);
    if (after.policiesNotMaterialized !== 0) {
      throw new Error(`Ontology resource ACL migration left ${after.policiesNotMaterialized} embedded policies unmaterialized`);
    }
    await client.query("commit");
    transactionOpen = false;
    console.log(JSON.stringify({
      kind: "platform_ontology_resource_access_migration_result",
      status: "migrated",
      copied: {
        policies: Number(migrated.rows[0]?.inserted_policies ?? 0),
        grants: Number(migrated.rows[0]?.inserted_grants ?? 0)
      },
      after,
      embeddedProjectJsonRetained: true
    }, null, 2));
  } finally {
    if (transactionOpen) await client.query("rollback").catch(() => undefined);
    if (locked) await client.query("select pg_advisory_unlock(hashtext($1))", [MIGRATION_LOCK_NAME]).catch(() => undefined);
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
