import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { createPlatformBlobStore } from "../../apps/api/src/core/persistence/platform_blob_store.js";
import {
  platformBlobBackendConfig,
  platformBlobObjectStoreConfig
} from "../../apps/api/src/core/runtime/runtime_env.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../apps/api/src/platform/tenancy/platform_tenant_scope.js";
import {
  applyMarketplaceProductBlobRetention,
  MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_GRACE_DAYS,
  MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_MAX_BLOBS,
  MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_MAX_PAGES,
  MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_PAGE_LIMIT,
  planMarketplaceProductBlobRetention,
  daysToMilliseconds
} from "../../apps/api/src/marketplace/products/marketplace_product_blob_retention.js";
import { marketplaceProductBlobCollection } from "../../apps/api/src/marketplace/packages/marketplace_product_blob_package.js";
import { withPostgresTenantClient } from "../../apps/api/src/core/persistence/postgres/platform_persistence_postgres_tenant.js";
import { resolveRepoRoot } from "../database/check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "../database/foundry_platform_db_connection.mjs";

const { Pool } = pg;

export const MARKETPLACE_PRODUCT_BLOB_REFERENCE_QUERY = `
with refs(blob_ref) as (
  select body #>> '{payload,marketplaceProductPackageRef,blobRef}'
  from platform_resources
  where organization_id = $1
    and space_id = $2
    and kind_id = any($3::text[])
    and body #>> '{payload,marketplaceProductPackageRef,blobRef}' is not null
  union all
  select body #>> '{payload,marketplaceProductPackageRef,blobRef}'
  from platform_resource_versions
  where organization_id = $1
    and space_id = $2
    and kind_id = any($3::text[])
    and body #>> '{payload,marketplaceProductPackageRef,blobRef}' is not null
  union all
  select payload #>> '{draft,payload,marketplaceProductPackageRef,blobRef}'
  from platform_foundry_config_audit_events
  where organization_id = $1
    and space_id = $2
    and payload #>> '{draft,payload,marketplaceProductPackageRef,blobRef}' is not null
  union all
  select payload #>> '{payload,marketplaceProductPackageRef,blobRef}'
  from platform_foundry_config_audit_events
  where organization_id = $1
    and space_id = $2
    and payload #>> '{payload,marketplaceProductPackageRef,blobRef}' is not null
  union all
  select payload #>> '{marketplaceProductPackageRef,blobRef}'
  from platform_foundry_config_overlay_approvals
  where organization_id = $1
    and space_id = $2
    and payload #>> '{marketplaceProductPackageRef,blobRef}' is not null
)
select distinct blob_ref
from refs
where blob_ref ~ '^(local|s3|oss)://platform-blobs/'`;

const MARKETPLACE_PRODUCT_RESOURCE_KINDS = [
  "platform.foundry-config.draft",
  "platform.foundry-config.published-draft"
];

const DEFAULT_ORGANIZATION_ID = "platform";
const DEFAULT_SPACE_ID = "platform-default";
const DEFAULT_BLOB_NAMESPACE = "foundry-platform";

export interface MarketplaceProductBlobRetentionCliOptions {
  execute: boolean;
  organizationId?: string;
  spaceId?: string;
  blobNamespace: string;
  graceDays: number;
  pageLimit: number;
  maxPages: number;
  maxBlobs: number;
  lockTimeoutMs: number;
  idleInTransactionSessionTimeoutMs: number;
  explicitOrganizationId: boolean;
  explicitSpaceId: boolean;
  explicitBlobNamespace: boolean;
}

export const defaultMarketplaceProductBlobRetentionCliOptions = Object.freeze({
  graceDays: MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_GRACE_DAYS,
  pageLimit: MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_PAGE_LIMIT,
  maxPages: MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_MAX_PAGES,
  maxBlobs: MARKETPLACE_PRODUCT_BLOB_RETENTION_DEFAULT_MAX_BLOBS,
  lockTimeoutMs: 5_000,
  idleInTransactionSessionTimeoutMs: 30_000
});

export function parseMarketplaceProductBlobRetentionArgs(
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): MarketplaceProductBlobRetentionCliOptions {
  const organizationArg = stringArg(args, "--organization-id");
  const spaceArg = stringArg(args, "--space-id");
  const blobNamespaceArg = stringArg(args, "--blob-namespace");
  return {
    execute: args.includes("--yes"),
    organizationId: organizationArg,
    spaceId: spaceArg,
    blobNamespace: blobNamespaceArg
      ?? env.PLATFORM_FOUNDRY_RUNTIME_ID?.trim()
      ?? env.PLATFORM_PRESET_ID?.trim()
      ?? DEFAULT_BLOB_NAMESPACE,
    graceDays: positiveIntegerArg(args, "--grace-days", defaultMarketplaceProductBlobRetentionCliOptions.graceDays, 3650),
    pageLimit: positiveIntegerArg(args, "--page-limit", defaultMarketplaceProductBlobRetentionCliOptions.pageLimit, 1000),
    maxPages: positiveIntegerArg(args, "--max-pages", defaultMarketplaceProductBlobRetentionCliOptions.maxPages, 100_000),
    maxBlobs: positiveIntegerArg(args, "--max-blobs", defaultMarketplaceProductBlobRetentionCliOptions.maxBlobs, 100_000),
    lockTimeoutMs: positiveIntegerArg(args, "--lock-timeout-ms", defaultMarketplaceProductBlobRetentionCliOptions.lockTimeoutMs, 120_000),
    idleInTransactionSessionTimeoutMs: positiveIntegerArg(
      args,
      "--idle-in-transaction-timeout-ms",
      defaultMarketplaceProductBlobRetentionCliOptions.idleInTransactionSessionTimeoutMs,
      300_000
    ),
    explicitOrganizationId: Boolean(organizationArg),
    explicitSpaceId: Boolean(spaceArg),
    explicitBlobNamespace: Boolean(blobNamespaceArg)
  };
}

export async function readMarketplaceProductBlobReferences(
  client: Pick<pg.PoolClient, "query">,
  scope: PlatformTenantScope
): Promise<Set<string>> {
  const tenant = platformTenantScope(scope);
  const result = await client.query<{ blob_ref: string }>(
    MARKETPLACE_PRODUCT_BLOB_REFERENCE_QUERY,
    [tenant.organizationId, tenant.spaceId, MARKETPLACE_PRODUCT_RESOURCE_KINDS]
  );
  return new Set(result.rows.map((row) => row.blob_ref).filter((ref): ref is string => Boolean(ref?.trim())));
}

function printHelp(): void {
  console.log([
    "Marketplace product Blob retention",
    "",
    "Usage:",
    "  npm run marketplace:blobs:retention",
    "  npm run marketplace:blobs:retention -- --yes --organization-id platform --space-id platform-default --blob-namespace foundry-platform",
    "  npm run marketplace:blobs:retention -- --grace-days 7 --page-limit 500 --max-pages 100 --max-blobs 500",
    "",
    "Behavior:",
    "  Defaults to dry-run. --yes is the only mode that deletes Blob objects.",
    "  The scan is restricted to the tenant-derived Marketplace collection.",
    "  References are read from current resources, all Foundry Config resource versions, and audit/approval payloads.",
    "  Blobs without storage age evidence, young blobs, and referenced blobs are never candidates.",
    "  --yes requires explicit --organization-id, --space-id, and --blob-namespace.",
    "  Every apply run rechecks the tenant-scoped reference set immediately before deletion.",
    "",
    "Requires FOUNDRY_MIGRATION_DATABASE_URL, FOUNDRY_DATABASE_URL, or DATABASE_URL."
  ].join("\n"));
}

async function run(options: MarketplaceProductBlobRetentionCliOptions, root: string) {
  if (options.execute && (!options.explicitOrganizationId || !options.explicitSpaceId || !options.explicitBlobNamespace)) {
    throw new Error("Marketplace product Blob retention --yes requires explicit --organization-id, --space-id, and --blob-namespace.");
  }
  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  const tenant = platformTenantScope({
    organizationId: options.organizationId ?? DEFAULT_ORGANIZATION_ID,
    spaceId: options.spaceId ?? DEFAULT_SPACE_ID
  });
  const backend = platformBlobBackendConfig();
  const blobStore = createPlatformBlobStore(root, {
    namespace: options.blobNamespace,
    blobBackend: backend,
    blobObjectStore: platformBlobObjectStoreConfig(backend)
  });
  const collection = marketplaceProductBlobCollection(tenant);
  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  try {
    return await withPostgresTenantClient(pool, tenant, async (client) => {
      return withMaintenanceSession(client, options, async () => {
        const protectedBlobRefs = await readMarketplaceProductBlobReferences(client, tenant);
        const plan = await planMarketplaceProductBlobRetention(
          blobStore,
          collection,
          protectedBlobRefs,
          {
            gracePeriodMs: daysToMilliseconds(options.graceDays),
            pageLimit: options.pageLimit,
            maxPages: options.maxPages,
            maxBlobs: options.maxBlobs
          }
        );
        const applied = options.execute
          ? await applyMarketplaceProductBlobRetention(
            blobStore,
            plan,
            async () => readMarketplaceProductBlobReferences(client, tenant)
          )
          : undefined;
        return {
          checkedAt: plan.checkedAt,
          mode: options.execute ? "apply" : "dry-run",
          databaseSource: databaseTarget.source,
          tenant,
          blobBackend: backend,
          blobNamespace: options.blobNamespace,
          collection,
          graceDays: options.graceDays,
          protectedReferenceCount: protectedBlobRefs.size,
          plan,
          ...(applied ? { applied } : {})
        };
      });
    });
  } finally {
    await pool.end();
  }
}

async function withMaintenanceSession<T>(
  client: Pick<pg.PoolClient, "query">,
  options: MarketplaceProductBlobRetentionCliOptions,
  task: () => Promise<T>
): Promise<T> {
  const previous = await client.query<{
    lock_timeout: string;
    idle_in_transaction_session_timeout: string;
  }>("select current_setting('lock_timeout') as lock_timeout, current_setting('idle_in_transaction_session_timeout') as idle_in_transaction_session_timeout");
  await client.query(
    "select set_config('lock_timeout', $1, false), set_config('idle_in_transaction_session_timeout', $2, false)",
    [`${options.lockTimeoutMs}ms`, `${options.idleInTransactionSessionTimeoutMs}ms`]
  );
  try {
    return await task();
  } finally {
    const row = previous.rows[0];
    if (row) {
      await client.query(
        "select set_config('lock_timeout', $1, false), set_config('idle_in_transaction_session_timeout', $2, false)",
        [row.lock_timeout, row.idle_in_transaction_session_timeout]
      );
    }
  }
}

async function loadDotEnv(path: string): Promise<void> {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (key && !process.env[key]) process.env[key] = value.replace(/^("|')|("|')$/gu, "");
    }
  } catch {
    // External deployments may provide all configuration through the process environment.
  }
}

function positiveIntegerArg(args: readonly string[], name: string, fallback: number, max: number): number {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isSafeInteger(value) || value <= 0 || value > max) {
    throw new Error(`${name} must be an integer between 1 and ${max}.`);
  }
  return value;
}

function stringArg(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isMainModule(): boolean {
  return Boolean(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  await loadDotEnv(join(root, "apps", "api", ".env"));
  const options = parseMarketplaceProductBlobRetentionArgs(args);
  console.log(JSON.stringify(await run(options, root), null, 2));
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
