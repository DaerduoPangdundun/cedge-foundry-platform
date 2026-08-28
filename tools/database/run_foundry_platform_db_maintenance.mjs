import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";
import { readPostgresCapacityStatus } from "./check_foundry_platform_db_capacity.mjs";
import { readPostgresLockStatus } from "./check_foundry_platform_db_locks.mjs";
import { readPostgresMaterializationQueueStatus } from "./check_foundry_platform_db_materializations.mjs";
import { readPostgresProjectionHealthStatus } from "./check_foundry_platform_db_projections.mjs";
import { readPostgresQueryPlanStatus } from "./check_foundry_platform_db_query_plans.mjs";
import { readPostgresStorageStatus } from "./check_foundry_platform_db_storage.mjs";
import {
  defaultRetentionEnforcementOptions,
  enforcePostgresRetention
} from "./enforce_foundry_platform_db_retention.mjs";
import {
  defaultExecutionPayloadBlobGcOptions,
  maintainExecutionPayloadBlobs
} from "./maintain_foundry_platform_execution_payload_blobs.mjs";
import {
  defaultArchivedProjectResourcePurgeOptions,
  purgeArchivedProjectResources
} from "../maintenance/purge_archived_project_resources.mjs";
import {
  applyPostgresPartitionMaintenance,
  defaultPartitionMaintenanceOptions,
  readPostgresPartitionMaintenancePlan
} from "./maintain_foundry_platform_db_partitions.mjs";
import { runDbMaintenancePhysicalStorage } from "./run_foundry_platform_db_maintenance_physical_storage.mjs";
import {
  enqueueProjectResourceFileBlobCleanupJobs,
  enqueueProjectResourceFileCompactionJobs,
  planProjectResourceFileBlobCleanupJobs,
  planProjectResourceFileCompactionJobs,
  projectResourceFileCompactionCandidates
} from "./run_foundry_platform_db_maintenance_project_resources.mjs";
import {
  enqueueProjectionCompactionJobs,
  planProjectionCompactionJobs
} from "./run_foundry_platform_db_maintenance_projections.mjs";
import { summarizeDbMaintenanceRun } from "./run_foundry_platform_db_maintenance_summary.mjs";

export * from "./run_foundry_platform_db_maintenance_project_resources.mjs";
export * from "./run_foundry_platform_db_maintenance_projections.mjs";
export { summarizeDbMaintenanceRun } from "./run_foundry_platform_db_maintenance_summary.mjs";

const { Pool } = pg;

const DEFAULT_PLATFORM_ORGANIZATION_ID = "platform";
const DEFAULT_PLATFORM_SPACE_ID = "platform-default";
const DEFAULT_PLATFORM_NAMESPACE = "foundry";

export const defaultDbMaintenanceOptions = {
  candidateLimit: 25,
  capacityIndexLimit: 50,
  capacitySlowQueryLimit: 20,
  materializationLimit: 50,
  projectionLimit: 50,
  lockDetailLimit: 50,
  monthsBack: defaultPartitionMaintenanceOptions.monthsBack,
  monthsAhead: defaultPartitionMaintenanceOptions.monthsAhead,
  batchSize: defaultRetentionEnforcementOptions.batchSize,
  maxBatches: defaultRetentionEnforcementOptions.maxBatches,
  lockTimeoutMs: defaultRetentionEnforcementOptions.lockTimeoutMs,
  idleInTransactionSessionTimeoutMs: defaultRetentionEnforcementOptions.idleInTransactionSessionTimeoutMs,
  projectResourceCompactionPriority: 0,
  projectResourceCompactionCreatedBy: "db-maintenance",
  projectResourceBlobCleanupPriority: 0,
  projectResourceBlobCleanupCreatedBy: "db-maintenance",
  projectionCompactionPriority: 0,
  projectionCompactionCreatedBy: "db-maintenance",
  archivedProjectResourceRetentionDays: defaultArchivedProjectResourcePurgeOptions.retentionDays,
  archivedProjectResourcePurgeBatchSize: defaultArchivedProjectResourcePurgeOptions.batchSize,
  executionPayloadBlobGracePeriodHours:
    defaultExecutionPayloadBlobGcOptions.gracePeriodMs / (60 * 60 * 1000),
  executionPayloadBlobGcBatchSize: defaultExecutionPayloadBlobGcOptions.batchSize,
  executionPayloadBlobGcMaxBatches: defaultExecutionPayloadBlobGcOptions.maxBatches
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL scheduled maintenance runner",
    "",
    "Usage:",
    "  npm run db:maintenance:run",
    "  npm run db:maintenance:run -- --yes --strict",
    "  npm run db:maintenance:run -- --yes --archive-manifest artifacts/db-retention-archive/<run>/manifest.json",
    "  npm run db:maintenance:run -- --yes --enqueue-project-resource-compactions",
    "  npm run db:maintenance:run -- --yes --enqueue-project-resource-blob-cleanups",
    "  npm run db:maintenance:run -- --yes --enqueue-projection-compactions",
    "  npm run db:maintenance:run -- --yes --maintain-physical-storage",
    "  npm run db:maintenance:run -- --family agent-terminal-jobs --months-ahead 12",
    "  npm run db:maintenance:run -- --include-all-parent-rebuild-reviews",
    "  npm run db:maintenance:run -- --namespace foundry --skip-storage --skip-retention",
    "  npm run db:maintenance:run -- --yes --execution-payload-blob-grace-hours 24 --execution-payload-blob-gc-batch-size 1000",
    "  npm run db:maintenance:run -- --yes --archived-project-resource-retention-days 20",
    "  npm run db:maintenance:run:help",
    "  npm run db:maintenance:run:test",
    "",
    "Behavior:",
    "  Defaults to dry-run. It is safe to schedule as a read/plan-only health pass.",
    "  With --yes, retention deletion requires --archive-manifest and removes only exact archived row images.",
    "  Parent rebuilds below their row threshold remain deferred unless --include-all-parent-rebuild-reviews is supplied.",
    "  With --yes, purges archived project resources older than the configured retention window.",
    "  Execution payload blob GC is always planned and, with --yes, removes only unreferenced blobs older than its grace window in bounded locked batches.",
    "  With --yes --enqueue-project-resource-compactions, queues storage-pressure compaction jobs.",
    "  With --yes --enqueue-project-resource-blob-cleanups, queues project-resource blob orphan cleanup jobs.",
    "  With --yes --enqueue-projection-compactions, queues storage-pressure projection compaction jobs.",
    "  Physical storage candidates are diagnosed by default; --yes --maintain-physical-storage applies empty reclaim, heap/TOAST compaction, and B-tree/GIN rebuild.",
    "  Includes read-only capacity, stale-statistics, index-usage, and optional slow-query diagnostics unless --skip-capacity is supplied.",
    "  Includes read-only materialization queue pressure diagnostics unless --skip-materializations is supplied.",
    "  Includes read-only projection checkpoint, stream-lag, and lease diagnostics unless --skip-projections is supplied.",
    "  Includes read-only lock, long-transaction, and idle-in-transaction diagnostics unless --skip-locks is supplied.",
    "  Includes read-only hot query-plan diagnostics unless --skip-query-plans is supplied.",
    "  Reuses db:storage:status, db:capacity:status, db:materializations:status, db:projections:status, db:locks:status, db:query-plans:status, db:retention:enforce, and db:partition:maintain logic.",
    "  Does not rebuild parent tables, detach partitions, drop partitions, or delete core ledgers unless opted in.",
    "  Use --include-core-ledgers only when root event/transaction ledger pruning has been reviewed.",
    "",
    "Exit codes:",
    "  0  Maintenance run completed; with --strict, no attention findings were reported.",
    "  1  The run failed, or --strict found storage, capacity, materialization, projection, lock, query-plan, retention, or partition attention.",
    "",
    "Prefers FOUNDRY_MIGRATION_DATABASE_URL; FOUNDRY_DATABASE_URL and DATABASE_URL are development fallbacks."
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

function positiveIntegerArg(args, name, fallback, max = 100_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), max) : fallback;
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function stringListArgs(args, name) {
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== name) continue;
    const raw = args[index + 1] ?? "";
    for (const value of raw.split(",")) {
      const trimmed = value.trim();
      if (trimmed) values.push(trimmed);
    }
  }
  return values;
}

export function parseDbMaintenanceArgs(args) {
  return {
    execute: args.includes("--yes"),
    strict: args.includes("--strict"),
    includeCoreLedgers: args.includes("--include-core-ledgers"),
    recommendedOnly: args.includes("--recommended-only"),
    includeAllParentRebuildReviews: args.includes("--include-all-parent-rebuild-reviews"),
    skipStorage: args.includes("--skip-storage"),
    skipCapacity: args.includes("--skip-capacity"),
    skipRetention: args.includes("--skip-retention"),
    skipExecutionPayloadBlobGc: args.includes("--skip-execution-payload-blob-gc"),
    skipArchivedProjectResourcePurge: args.includes("--skip-archived-project-resource-purge"),
    skipPartitions: args.includes("--skip-partitions"),
    skipMaterializations: args.includes("--skip-materializations"),
    skipProjections: args.includes("--skip-projections"),
    skipLocks: args.includes("--skip-locks"),
    skipQueryPlans: args.includes("--skip-query-plans"),
    allowQueryPlanSeqscan: args.includes("--allow-query-plan-seqscan"),
    organizationId: stringArg(args, "--organization-id", DEFAULT_PLATFORM_ORGANIZATION_ID),
    spaceId: stringArg(args, "--space-id", DEFAULT_PLATFORM_SPACE_ID),
    namespace: stringArg(args, "--namespace", DEFAULT_PLATFORM_NAMESPACE),
    archiveManifestPath: stringArg(args, "--archive-manifest", undefined),
    familyIds: stringListArgs(args, "--family"),
    enqueueProjectResourceCompactions: args.includes("--enqueue-project-resource-compactions"),
    enqueueProjectResourceBlobCleanups: args.includes("--enqueue-project-resource-blob-cleanups"),
    enqueueProjectionCompactions: args.includes("--enqueue-projection-compactions"),
    maintainPhysicalStorage: args.includes("--maintain-physical-storage"),
    candidateLimit: positiveIntegerArg(args, "--limit", defaultDbMaintenanceOptions.candidateLimit, 250),
    capacityIndexLimit: positiveIntegerArg(args, "--capacity-index-limit", defaultDbMaintenanceOptions.capacityIndexLimit, 500),
    capacitySlowQueryLimit: positiveIntegerArg(args, "--capacity-slow-query-limit", defaultDbMaintenanceOptions.capacitySlowQueryLimit, 100),
    capacityRequirePgStatStatements: args.includes("--require-pg-stat-statements"),
    materializationLimit: positiveIntegerArg(args, "--materialization-limit", defaultDbMaintenanceOptions.materializationLimit, 500),
    projectionLimit: positiveIntegerArg(args, "--projection-limit", defaultDbMaintenanceOptions.projectionLimit, 500),
    lockDetailLimit: positiveIntegerArg(args, "--lock-detail-limit", defaultDbMaintenanceOptions.lockDetailLimit, 500),
    projectResourceCompactionPriority: positiveIntegerArg(
      args,
      "--project-resource-compaction-priority",
      defaultDbMaintenanceOptions.projectResourceCompactionPriority,
      1_000
    ),
    projectResourceBlobCleanupPriority: positiveIntegerArg(
      args,
      "--project-resource-blob-cleanup-priority",
      defaultDbMaintenanceOptions.projectResourceBlobCleanupPriority,
      1_000
    ),
    projectionCompactionPriority: positiveIntegerArg(
      args,
      "--projection-compaction-priority",
      defaultDbMaintenanceOptions.projectionCompactionPriority,
      1_000
    ),
    monthsBack: positiveIntegerArg(args, "--months-back", defaultDbMaintenanceOptions.monthsBack, 120),
    monthsAhead: positiveIntegerArg(args, "--months-ahead", defaultDbMaintenanceOptions.monthsAhead, 120),
    batchSize: positiveIntegerArg(args, "--batch-size", defaultDbMaintenanceOptions.batchSize),
    maxBatches: positiveIntegerArg(args, "--max-batches", defaultDbMaintenanceOptions.maxBatches, 1_000),
    archivedProjectResourceRetentionDays: positiveIntegerArg(
      args,
      "--archived-project-resource-retention-days",
      defaultDbMaintenanceOptions.archivedProjectResourceRetentionDays,
      3650
    ),
    archivedProjectResourcePurgeBatchSize: positiveIntegerArg(
      args,
      "--archived-project-resource-purge-batch-size",
      defaultDbMaintenanceOptions.archivedProjectResourcePurgeBatchSize,
      10000
    ),
    executionPayloadBlobGracePeriodHours: positiveIntegerArg(
      args,
      "--execution-payload-blob-grace-hours",
      defaultDbMaintenanceOptions.executionPayloadBlobGracePeriodHours,
      24 * 365
    ),
    executionPayloadBlobGcBatchSize: positiveIntegerArg(
      args,
      "--execution-payload-blob-gc-batch-size",
      defaultDbMaintenanceOptions.executionPayloadBlobGcBatchSize,
      100_000
    ),
    executionPayloadBlobGcMaxBatches: positiveIntegerArg(
      args,
      "--execution-payload-blob-gc-max-batches",
      defaultDbMaintenanceOptions.executionPayloadBlobGcMaxBatches,
      1_000
    ),
    lockTimeoutMs: positiveIntegerArg(args, "--lock-timeout-ms", defaultDbMaintenanceOptions.lockTimeoutMs),
    idleInTransactionSessionTimeoutMs: positiveIntegerArg(
      args,
      "--idle-in-transaction-timeout-ms",
      defaultDbMaintenanceOptions.idleInTransactionSessionTimeoutMs
    )
  };
}

async function withReadOnlyTransaction(client, callback) {
  let transactionStarted = false;
  try {
    await client.query("begin transaction read only");
    transactionStarted = true;
    const result = await callback();
    await client.query("commit");
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original maintenance error.
      }
    }
    throw error;
  }
}

export async function runPostgresDbMaintenance(client, options = {}) {
  const execute = Boolean(options.execute);
  const result = {
    execute,
    storage: undefined,
    physicalStorage: undefined,
    capacity: undefined,
    projectResourceFileCompactions: undefined,
    projectResourceFileBlobCleanups: undefined,
    projectionCompactions: undefined,
    materializations: undefined,
    projections: undefined,
    locks: undefined,
    queryPlans: undefined,
    retention: undefined,
    executionPayloadBlobGc: undefined,
    archivedProjectResourcePurge: undefined,
    partitions: undefined,
    partitionExecutedStatements: 0
  };

  if (!options.skipStorage) {
    result.storage = await withReadOnlyTransaction(client, () =>
      readPostgresStorageStatus(client, { candidateLimit: options.candidateLimit })
    );
    result.projectResourceFileCompactions = execute && options.enqueueProjectResourceCompactions
      ? await enqueueProjectResourceFileCompactionJobs(client, projectResourceFileCompactionCandidates(result.storage), {
          now: options.now,
          priority: options.projectResourceCompactionPriority,
          createdBy: options.projectResourceCompactionCreatedBy
        })
      : planProjectResourceFileCompactionJobs(result.storage, {
          enabled: options.enqueueProjectResourceCompactions,
          execute,
          now: options.now,
          priority: options.projectResourceCompactionPriority,
          createdBy: options.projectResourceCompactionCreatedBy
        });
    result.projectResourceFileBlobCleanups = execute && options.enqueueProjectResourceBlobCleanups
      ? await enqueueProjectResourceFileBlobCleanupJobs(client, projectResourceFileCompactionCandidates(result.storage), {
          now: options.now,
          priority: options.projectResourceBlobCleanupPriority,
          createdBy: options.projectResourceBlobCleanupCreatedBy
        })
      : planProjectResourceFileBlobCleanupJobs(result.storage, {
          enabled: options.enqueueProjectResourceBlobCleanups,
          execute,
          now: options.now,
          priority: options.projectResourceBlobCleanupPriority,
          createdBy: options.projectResourceBlobCleanupCreatedBy
        });
    result.projectionCompactions = execute && options.enqueueProjectionCompactions
      ? await enqueueProjectionCompactionJobs(client, result.storage, {
          organizationId: options.organizationId,
          spaceId: options.spaceId,
          namespace: options.namespace,
          now: options.now,
          priority: options.projectionCompactionPriority,
          createdBy: options.projectionCompactionCreatedBy
        })
      : planProjectionCompactionJobs(result.storage, {
          enabled: options.enqueueProjectionCompactions,
          execute,
          organizationId: options.organizationId,
          spaceId: options.spaceId,
          namespace: options.namespace,
          now: options.now,
          priority: options.projectionCompactionPriority,
          createdBy: options.projectionCompactionCreatedBy
        });
    result.physicalStorage = await runDbMaintenancePhysicalStorage(client, {
      enabled: options.maintainPhysicalStorage,
      execute,
      lockTimeoutMs: options.lockTimeoutMs
    });
  }

  if (!options.skipCapacity) {
    result.capacity = await withReadOnlyTransaction(client, () =>
      readPostgresCapacityStatus(client, {
        indexLimit: options.capacityIndexLimit,
        slowQueryLimit: options.capacitySlowQueryLimit,
        requirePgStatStatements: options.capacityRequirePgStatStatements
      })
    );
  }

  if (!options.skipMaterializations) {
    result.materializations = await withReadOnlyTransaction(client, () =>
      readPostgresMaterializationQueueStatus(client, {
        organizationId: options.organizationId,
        spaceId: options.spaceId,
        namespace: options.namespace,
        limit: options.materializationLimit,
        now: options.now
      })
    );
  }

  if (!options.skipProjections) {
    result.projections = await withReadOnlyTransaction(client, () =>
      readPostgresProjectionHealthStatus(client, {
        organizationId: options.organizationId,
        spaceId: options.spaceId,
        namespace: options.namespace,
        limit: options.projectionLimit,
        now: options.now
      })
    );
  }

  if (!options.skipLocks) {
    result.locks = await withReadOnlyTransaction(client, () =>
      readPostgresLockStatus(client, { detailLimit: options.lockDetailLimit })
    );
  }

  if (!options.skipQueryPlans) {
    result.queryPlans = await withReadOnlyTransaction(client, () =>
      readPostgresQueryPlanStatus(client, { allowSeqscan: options.allowQueryPlanSeqscan })
    );
  }

  if (!options.skipRetention) {
    result.retention = await enforcePostgresRetention(client, {
      dryRun: !execute,
      archiveManifestPath: options.archiveManifestPath,
      includeCoreLedgers: options.includeCoreLedgers,
      familyIds: options.familyIds,
      batchSize: options.batchSize,
      maxBatches: options.maxBatches,
      lockTimeoutMs: options.lockTimeoutMs,
      idleInTransactionSessionTimeoutMs: options.idleInTransactionSessionTimeoutMs
    });
  }

  if (!options.skipExecutionPayloadBlobGc) {
    result.executionPayloadBlobGc = await maintainExecutionPayloadBlobs(client, {
      dryRun: !execute,
      now: options.now,
      gracePeriodMs: options.executionPayloadBlobGracePeriodHours * 60 * 60 * 1000,
      batchSize: options.executionPayloadBlobGcBatchSize,
      maxBatches: options.executionPayloadBlobGcMaxBatches,
      lockTimeoutMs: options.lockTimeoutMs,
      idleInTransactionSessionTimeoutMs: options.idleInTransactionSessionTimeoutMs
    });
  }

  if (!options.skipArchivedProjectResourcePurge) {
    result.archivedProjectResourcePurge = await purgeArchivedProjectResources(client, {
      dryRun: !execute,
      organizationId: options.organizationId,
      spaceId: options.spaceId,
      namespace: options.namespace,
      retentionDays: options.archivedProjectResourceRetentionDays,
      batchSize: options.archivedProjectResourcePurgeBatchSize,
      lockTimeoutMs: options.lockTimeoutMs,
      idleInTransactionSessionTimeoutMs: options.idleInTransactionSessionTimeoutMs,
      now: options.now
    });
  }

  if (!options.skipPartitions) {
    result.partitions = await withReadOnlyTransaction(client, () =>
      readPostgresPartitionMaintenancePlan(client, {
        recommendedOnly: options.recommendedOnly,
        includeAllParentRebuildReviews: options.includeAllParentRebuildReviews,
        familyIds: options.familyIds,
        monthsBack: options.monthsBack,
        monthsAhead: options.monthsAhead,
        dryRun: !execute
      })
    );
    if (execute && result.partitions.maintenance.statementCount > 0) {
      result.partitionExecutedStatements = await applyPostgresPartitionMaintenance(
        client,
        result.partitions.maintenance
      );
    }
  }

  return {
    ...result,
    summary: summarizeDbMaintenanceRun(result)
  };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const options = parseDbMaintenanceArgs(args);
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) {
    throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  }

  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    const run = await runPostgresDbMaintenance(client, options);
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      strict: options.strict,
      ...run
    }, null, 2));
    if (options.strict && run.summary.status !== "ok") {
      process.exitCode = 1;
    }
  } finally {
    client.release();
    await pool.end();
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
