import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { createPlatformBlobStore } from "../../apps/api/src/core/persistence/platform_blob_store.js";
import { withPostgresTenantClient } from "../../apps/api/src/core/persistence/postgres/platform_persistence_postgres_tenant.js";
import {
  platformBlobBackendConfig,
  platformBlobObjectStoreConfig
} from "../../apps/api/src/core/runtime/runtime_env.js";
import {
  DATA_CONNECTION_STREAM_ARCHIVE_RETENTION_DAYS,
  DATA_CONNECTION_STREAM_ARCHIVE_RETENTION_LIMIT,
  planDataConnectionStreamArchiveRetention,
  retireDataConnectionStreamArchive
} from "../../apps/api/src/data_connection/streaming/stream_archive_retention.js";
import { dataConnectionStreamArchiveCollection } from "../../apps/api/src/data_connection/streaming/stream_kernel.js";
import { resolveRepoRoot } from "../database/check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "../database/foundry_platform_db_connection.mjs";

const { Pool } = pg;
const DEFAULT_ORGANIZATION_ID = "platform";
const DEFAULT_SPACE_ID = "platform-default";
const DEFAULT_NAMESPACE = "foundry-platform";

export interface DataConnectionStreamArchiveRetentionCliOptions {
  execute: boolean;
  organizationId: string;
  spaceId: string;
  namespace: string;
  blobNamespace: string;
  retentionDays: number;
  limit: number;
  explicitOrganizationId: boolean;
  explicitSpaceId: boolean;
  explicitNamespace: boolean;
  explicitBlobNamespace: boolean;
}

export function parseDataConnectionStreamArchiveRetentionArgs(
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): DataConnectionStreamArchiveRetentionCliOptions {
  const organizationId = stringArg(args, "--organization-id");
  const spaceId = stringArg(args, "--space-id");
  const namespace = stringArg(args, "--namespace");
  const blobNamespace = stringArg(args, "--blob-namespace");
  const runtimeNamespace = env.PLATFORM_FOUNDRY_RUNTIME_ID?.trim()
    || env.PLATFORM_PRESET_ID?.trim()
    || DEFAULT_NAMESPACE;
  return {
    execute: args.includes("--yes"),
    organizationId: organizationId ?? DEFAULT_ORGANIZATION_ID,
    spaceId: spaceId ?? DEFAULT_SPACE_ID,
    namespace: namespace ?? runtimeNamespace,
    blobNamespace: blobNamespace ?? runtimeNamespace,
    retentionDays: positiveIntegerArg(args, "--retention-days", DATA_CONNECTION_STREAM_ARCHIVE_RETENTION_DAYS, 3_650),
    limit: positiveIntegerArg(args, "--limit", DATA_CONNECTION_STREAM_ARCHIVE_RETENTION_LIMIT, 1_000),
    explicitOrganizationId: Boolean(organizationId),
    explicitSpaceId: Boolean(spaceId),
    explicitNamespace: Boolean(namespace),
    explicitBlobNamespace: Boolean(blobNamespace)
  };
}

export function assertDataConnectionStreamArchiveRetentionApplyScope(
  options: DataConnectionStreamArchiveRetentionCliOptions
): void {
  if (
    options.execute
    && (!options.explicitOrganizationId
      || !options.explicitSpaceId
      || !options.explicitNamespace
      || !options.explicitBlobNamespace)
  ) {
    throw new Error(
      "Stream archive retention --yes requires explicit --organization-id, --space-id, --namespace, and --blob-namespace."
    );
  }
}

async function run(options: DataConnectionStreamArchiveRetentionCliOptions, root: string) {
  assertDataConnectionStreamArchiveRetentionApplyScope(options);
  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  const tenant = { organizationId: options.organizationId, spaceId: options.spaceId };
  const scope = { ...tenant, namespace: options.namespace };
  const collection = dataConnectionStreamArchiveCollection(tenant, options.namespace);
  const cutoffAt = new Date(Date.now() - options.retentionDays * 86_400_000).toISOString();
  const backend = platformBlobBackendConfig();
  const blobStore = createPlatformBlobStore(root, {
    namespace: options.blobNamespace,
    blobBackend: backend,
    blobObjectStore: platformBlobObjectStoreConfig(backend)
  });
  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  try {
    return await withPostgresTenantClient(pool, tenant, async (client) => {
      const candidates = await planDataConnectionStreamArchiveRetention(
        client,
        scope,
        cutoffAt,
        options.limit
      );
      const results = [];
      if (options.execute) {
        for (const candidate of candidates) {
          results.push(await retireDataConnectionStreamArchive(
            client,
            blobStore,
            scope,
            candidate,
            options.blobNamespace,
            collection
          ));
        }
      }
      return {
        checkedAt: new Date().toISOString(),
        mode: options.execute ? "apply" : "dry-run",
        databaseSource: databaseTarget.source,
        tenant,
        namespace: options.namespace,
        blobBackend: backend,
        blobNamespace: options.blobNamespace,
        collection,
        retentionDays: options.retentionDays,
        cutoffAt,
        candidateCount: candidates.length,
        truncated: candidates.length >= options.limit,
        candidates,
        ...(options.execute ? { results } : {})
      };
    });
  } finally {
    await pool.end();
  }
}

function printHelp(): void {
  console.log([
    "Data Connection Stream archive retention",
    "",
    "Usage:",
    "  npm run data-connection:stream-archives:retention",
    "  npm run data-connection:stream-archives:retention -- --yes --organization-id platform --space-id platform-default --namespace foundry-platform --blob-namespace foundry-platform",
    "",
    "Behavior:",
    "  Dry-run is the default. Candidates must be older than the retention window and have no remaining Stream record references.",
    "  Apply locks one exact manifest, rechecks references, deletes its Blob, then deletes the manifest in the same bounded transaction.",
    "  Legacy shared collections are reported but never deleted; only tenant-and-namespace-scoped collections are eligible.",
    "  --yes requires every tenant, persistence namespace, and Blob namespace component explicitly."
  ].join("\n"));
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
    // Deployments may provide configuration entirely through process environment variables.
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
  console.log(JSON.stringify(await run(parseDataConnectionStreamArchiveRetentionArgs(args), root), null, 2));
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
