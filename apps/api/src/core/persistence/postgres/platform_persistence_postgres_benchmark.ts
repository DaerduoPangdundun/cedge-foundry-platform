import { performance } from "node:perf_hooks";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { PostgresPlatformPersistenceService, platformDatabaseUrl } from "./platform_persistence_postgres.js";
import { writeBatchTransactionGuardStatements } from "./platform_persistence_postgres_model.js";
import { setPostgresTenantContext } from "./platform_persistence_postgres_tenant.js";
import { applyPostgresBulkWriteBatch } from "./platform_persistence_postgres_write_batch_dispatch.js";
import { applyPostgresWriteOperation } from "./platform_persistence_postgres_write_operation_dispatch.js";
import type { PlatformPersistenceWriteOperation } from "../platform_persistence_service.js";

export type BenchmarkProfile =
  | "control-plane"
  | "control-plane-100k"
  | "control-plane-1m"
  | "mixed-object-file";

const BENCHMARK_PROFILE_DEFAULTS: Record<BenchmarkProfile, { batches: number; batchSize: number }> = {
  "control-plane": { batches: 3, batchSize: 1000 },
  "control-plane-100k": { batches: 25, batchSize: 1000 },
  "control-plane-1m": { batches: 250, batchSize: 1000 },
  "mixed-object-file": { batches: 3, batchSize: 100 }
};

export interface BenchmarkOptions {
  assumeSchemaCurrent: boolean;
  batches: number;
  batchSize: number;
  concurrency: number;
  cleanup: boolean;
  dryRun: boolean;
  namespace: string;
  organizationId: string;
  profile: BenchmarkProfile;
  spaceId: string;
  yes: boolean;
}

type BenchmarkScope = Pick<BenchmarkOptions, "namespace" | "organizationId" | "spaceId">;

interface BenchmarkResult {
  batch: number;
  worker: number;
  operations: number;
  estimatedRows: number;
  estimatedPayloadBytes: number;
  impactStatus: BenchmarkWriteImpactStatus;
  impactReasons: string[];
  durationMs: number;
  operationsPerSecond: number;
}

export type BenchmarkWriteImpactStatus = "ok" | "attention" | "critical";

export interface BenchmarkWriteImpactThresholds {
  warnOperationsPerBatch: number;
  criticalOperationsPerBatch: number;
  warnEstimatedRowsPerBatch: number;
  criticalEstimatedRowsPerBatch: number;
  warnEstimatedPayloadBytesPerBatch: number;
  criticalEstimatedPayloadBytesPerBatch: number;
}

export interface BenchmarkBatchWriteImpact {
  batch?: number;
  status: BenchmarkWriteImpactStatus;
  reasons: string[];
  operations: number;
  estimatedRows: number;
  estimatedPayloadBytes: number;
  operationKinds: Record<string, number>;
}

export interface BenchmarkWriteImpactSummary {
  status: BenchmarkWriteImpactStatus;
  thresholds: BenchmarkWriteImpactThresholds;
  batches: number;
  totalEstimatedRows: number;
  totalEstimatedPayloadBytes: number;
  maxOperationsPerBatch: number;
  maxEstimatedRowsPerBatch: number;
  maxEstimatedPayloadBytesPerBatch: number;
  attentionBatches: number;
  criticalBatches: number;
  sampledBatches: BenchmarkBatchWriteImpact[];
  findingBatches: BenchmarkBatchWriteImpact[];
}

export interface BenchmarkConcurrencySummary {
  batches: number;
  requestedConcurrency: number;
  workerCount: number;
  workerBatches: number[][];
}

const DEFAULT_BENCHMARK_WRITE_IMPACT_THRESHOLDS: BenchmarkWriteImpactThresholds = {
  warnOperationsPerBatch: 5_000,
  criticalOperationsPerBatch: 20_000,
  warnEstimatedRowsPerBatch: 25_000,
  criticalEstimatedRowsPerBatch: 100_000,
  warnEstimatedPayloadBytesPerBatch: 16 * 1024 * 1024,
  criticalEstimatedPayloadBytesPerBatch: 64 * 1024 * 1024
};

export const benchmarkCleanupVacuumTables = [
  "platform_projects",
  "platform_resources",
  "platform_project_resource_search_projection",
  "platform_project_resource_files",
  "platform_project_resource_file_branches",
  "platform_project_resource_file_transaction_refs",
  "platform_project_resource_file_transactions",
  "platform_project_resource_file_manifests",
  "platform_object_index_snapshot_object_refs",
  "platform_object_index_snapshot_provider_refs",
  "platform_object_index_snapshot_link_refs",
  "platform_active_indexed_objects",
  "platform_active_object_links",
  "platform_active_object_providers",
  "platform_object_index_snapshots",
  "platform_indexed_objects",
  "platform_object_links",
  "platform_object_providers",
  "platform_events",
  "platform_transactions"
];

export async function main(args: string[] = process.argv.slice(2)): Promise<void> {
  if (args.includes("--help") || args.includes("-h")) {
    printBenchmarkHelp();
    return;
  }

  const options = parseBenchmarkOptions(args);
  const runId = `run-${Date.now().toString(36)}`;
  const appRoot = resolveAppRoot(process.cwd());
  await loadDotEnv(join(appRoot, ".env"));

  if (options.cleanup) {
    const databaseTarget = resolveBenchmarkCleanupDatabaseTarget();
    if (!databaseTarget) {
      throw new Error("FOUNDRY_MIGRATION_DATABASE_URL, FOUNDRY_DATABASE_URL, or DATABASE_URL is required for benchmark cleanup.");
    }
    await runCleanup(databaseTarget.connectionString, databaseTarget.source, options);
  } else if (options.dryRun) {
    const summary = summarizeBenchmarkOperationGeneration(options, runId);
    console.log(JSON.stringify({
      dryRun: true,
      batches: options.batches,
      batchSize: options.batchSize,
      concurrency: options.concurrency,
      profile: options.profile,
      namespace: options.namespace,
      appRoot,
      totalOperations: summary.totalOperations,
      operationKinds: summary.operationKinds,
      concurrencyPlan: summarizeBenchmarkConcurrency(options),
      writeImpact: summary.writeImpact
    }, null, 2));
  } else {
    const connectionString = platformDatabaseUrl();
    if (!connectionString) {
      throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required. Use --dry-run to validate benchmark operation generation without PostgreSQL.");
    }
    if (options.assumeSchemaCurrent) {
      await runBenchmarkAgainstCurrentSchema(connectionString, options, runId);
    } else {
      await runBenchmark(connectionString, options, runId, appRoot);
    }
  }
}

async function runBenchmark(
  connectionString: string,
  options: BenchmarkOptions,
  runId: string,
  appRoot: string
): Promise<void> {
  const persistence = new PostgresPlatformPersistenceService(appRoot, connectionString);
  const results: BenchmarkResult[] = [];
  let totalWallClockMs = 0;
  try {
    await persistence.ready();
    const startedAt = performance.now();
    const workerResults = await Promise.all(benchmarkWorkerBatchIndexes(options).map(async (batches, worker) => {
      const batchResults: BenchmarkResult[] = [];
      for (const batch of batches) {
        const operations = benchmarkOperations(options, batch, runId);
        batchResults.push(await writeBenchmarkBatch({
          batch,
          operations,
          worker,
          write: () => persistence.writeBatch(operations)
        }));
      }
      return batchResults;
    }));
    totalWallClockMs = performance.now() - startedAt;
    results.push(...workerResults.flat());
  } finally {
    await closePostgresPersistence(persistence);
  }

  results.sort((left, right) => left.batch - right.batch || left.worker - right.worker);
  const totalOperations = results.reduce((sum, result) => sum + result.operations, 0);
  const totalDurationMs = results.reduce((sum, result) => sum + result.durationMs, 0);
  console.log(JSON.stringify({
    dryRun: false,
    batches: options.batches,
    batchSize: options.batchSize,
    concurrency: options.concurrency,
    concurrencyPlan: summarizeBenchmarkConcurrency(options),
    profile: options.profile,
    namespace: options.namespace,
    runId,
    totalOperations,
    totalDurationMs,
    totalWallClockMs,
    operationsPerSecond: totalOperations / (Math.max(totalWallClockMs, 0.001) / 1000),
    sequentialOperationsPerSecond: totalOperations / (Math.max(totalDurationMs, 0.001) / 1000),
    batchesDetail: results
  }, null, 2));
}

async function runBenchmarkAgainstCurrentSchema(
  connectionString: string,
  options: BenchmarkOptions,
  runId: string
): Promise<void> {
  const workerCount = benchmarkWorkerBatchIndexes(options).length;
  const pool = new pg.Pool({ connectionString, max: workerCount });
  const results: BenchmarkResult[] = [];
  let totalWallClockMs = 0;
  try {
    const startedAt = performance.now();
    const workerResults = await Promise.all(benchmarkWorkerBatchIndexes(options).map(async (batches, worker) => {
      const client = await pool.connect();
      const batchResults: BenchmarkResult[] = [];
      try {
        await setPostgresTenantContext(client, options);
        for (const batch of batches) {
          const operations = benchmarkOperations(options, batch, runId);
          batchResults.push(await writeBenchmarkBatch({
            batch,
            operations,
            worker,
            write: () => writeOperationsWithClient(client, operations)
          }));
        }
      } finally {
        client.release();
      }
      return batchResults;
    }));
    totalWallClockMs = performance.now() - startedAt;
    results.push(...workerResults.flat());
  } finally {
    await pool.end();
  }

  results.sort((left, right) => left.batch - right.batch || left.worker - right.worker);
  const totalOperations = results.reduce((sum, result) => sum + result.operations, 0);
  const totalDurationMs = results.reduce((sum, result) => sum + result.durationMs, 0);
  console.log(JSON.stringify({
    dryRun: false,
    assumeSchemaCurrent: true,
    batches: options.batches,
    batchSize: options.batchSize,
    concurrency: options.concurrency,
    concurrencyPlan: summarizeBenchmarkConcurrency(options),
    profile: options.profile,
    namespace: options.namespace,
    runId,
    totalOperations,
    totalDurationMs,
    totalWallClockMs,
    operationsPerSecond: totalOperations / (Math.max(totalWallClockMs, 0.001) / 1000),
    sequentialOperationsPerSecond: totalOperations / (Math.max(totalDurationMs, 0.001) / 1000),
    batchesDetail: results
  }, null, 2));
}

async function writeBenchmarkBatch(args: {
  batch: number;
  operations: PlatformPersistenceWriteOperation[];
  worker: number;
  write: () => Promise<void>;
}): Promise<BenchmarkResult> {
  const startedAt = performance.now();
  await args.write();
  const durationMs = performance.now() - startedAt;
  const impact = estimateBenchmarkWriteImpact(args.operations);
  return {
    batch: args.batch,
    worker: args.worker,
    operations: args.operations.length,
    estimatedRows: impact.estimatedRows,
    estimatedPayloadBytes: impact.estimatedPayloadBytes,
    impactStatus: impact.status,
    impactReasons: impact.reasons,
    durationMs,
    operationsPerSecond: args.operations.length / (durationMs / 1000)
  };
}

async function writeOperationsWithClient(
  client: pg.PoolClient,
  operations: PlatformPersistenceWriteOperation[]
): Promise<void> {
  await client.query("begin");
  try {
    for (const statement of writeBatchTransactionGuardStatements()) {
      await client.query(statement);
    }
    for (let index = 0; index < operations.length;) {
      const nextIndex = await applyPostgresBulkWriteBatch(client, operations, index);
      if (nextIndex !== index) {
        index = nextIndex;
        continue;
      }
      const operation = operations[index];
      if (!operation) break;
      await applyPostgresWriteOperation(client, operation);
      index += 1;
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

async function runCleanup(
  connectionString: string,
  databaseSource: string,
  options: BenchmarkOptions
): Promise<void> {
  if (!options.dryRun && !options.yes) {
    throw new Error("Benchmark cleanup is destructive and requires --yes. Use --cleanup --dry-run to inspect counts.");
  }
  const pool = new pg.Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  try {
    await setPostgresTenantContext(client, options);
    const existingCleanupTables = await existingBenchmarkCleanupTables(client);
    const before = await countBenchmarkRows(client, options);
    let vacuumedTables: string[] | undefined;
    if (!options.dryRun) {
      await client.query("begin");
      await setPostgresTenantContext(client, options);
      await deleteBenchmarkRows(client, options);
      await client.query("commit");
      vacuumedTables = await vacuumBenchmarkCleanupTables(client, existingCleanupTables);
    }
    const after = options.dryRun ? before : await countBenchmarkRows(client, options);
    console.log(JSON.stringify({
      cleanup: true,
      dryRun: options.dryRun,
      profile: options.profile,
      databaseSource,
      namespace: options.namespace,
      organizationId: options.organizationId,
      spaceId: options.spaceId,
      before,
      after,
      vacuumPlan: options.dryRun ? existingCleanupTables : undefined,
      vacuumedTables
    }, null, 2));
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // Ignore rollback failures when no transaction was active.
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

async function existingBenchmarkCleanupTables(client: pg.PoolClient): Promise<string[]> {
  const tables: string[] = [];
  for (const table of benchmarkCleanupVacuumTables) {
    if (await postgresTableExists(client, table)) tables.push(table);
  }
  return tables;
}

async function vacuumBenchmarkCleanupTables(
  client: pg.PoolClient,
  tables: string[]
): Promise<string[]> {
  for (const table of tables) {
    await client.query(`vacuum (analyze) ${table}`);
  }
  return tables;
}

async function postgresTableExists(client: pg.PoolClient, table: string): Promise<boolean> {
  const result = await client.query(
    "select to_regclass($1) is not null as exists",
    [`public.${table}`]
  );
  return result.rows[0]?.exists === true;
}

export function benchmarkOperations(
  options: BenchmarkOptions,
  batch: number,
  runId: string
): PlatformPersistenceWriteOperation[] {
  if (options.profile === "mixed-object-file") {
    return mixedObjectFileBenchmarkOperations(options, batch, runId);
  }
  return controlPlaneBenchmarkOperations(options, batch, runId);
}

export function summarizeBenchmarkOperationGeneration(
  options: BenchmarkOptions,
  runId: string
): { totalOperations: number; operationKinds: Record<string, number>; writeImpact: BenchmarkWriteImpactSummary } {
  const operationKinds: Record<string, number> = {};
  const batchImpacts: BenchmarkBatchWriteImpact[] = [];
  let totalOperations = 0;
  for (let batch = 0; batch < options.batches; batch += 1) {
    const operations = benchmarkOperations(options, batch, runId);
    const impact = estimateBenchmarkWriteImpact(operations);
    batchImpacts.push({ ...impact, batch });
    totalOperations += operations.length;
    for (const [kind, count] of Object.entries(impact.operationKinds)) {
      operationKinds[kind] = (operationKinds[kind] ?? 0) + count;
    }
  }
  return {
    totalOperations,
    operationKinds,
    writeImpact: summarizeBenchmarkWriteImpact(batchImpacts)
  };
}

export function benchmarkWorkerBatchIndexes(
  options: Pick<BenchmarkOptions, "batches" | "concurrency">
): number[][] {
  const workerCount = Math.max(1, Math.min(options.concurrency, options.batches));
  return Array.from({ length: workerCount }, (_, worker) => {
    const batches = [];
    for (let batch = worker; batch < options.batches; batch += workerCount) {
      batches.push(batch);
    }
    return batches;
  });
}

export function summarizeBenchmarkConcurrency(
  options: Pick<BenchmarkOptions, "batches" | "concurrency">
): BenchmarkConcurrencySummary {
  const workerBatches = benchmarkWorkerBatchIndexes(options);
  return {
    batches: options.batches,
    requestedConcurrency: options.concurrency,
    workerCount: workerBatches.length,
    workerBatches
  };
}

export function estimateBenchmarkWriteImpact(
  operations: PlatformPersistenceWriteOperation[],
  thresholds: BenchmarkWriteImpactThresholds = DEFAULT_BENCHMARK_WRITE_IMPACT_THRESHOLDS
): BenchmarkBatchWriteImpact {
  const estimatedRows = operations.reduce((total, operation) => total + estimateBenchmarkOperationRows(operation), 0);
  const estimatedPayloadBytes = operations.reduce((total, operation) => total + estimateBenchmarkOperationPayloadBytes(operation), 0);
  const reasons = [];

  if (operations.length >= thresholds.criticalOperationsPerBatch) {
    reasons.push("critical_batch_operations");
  } else if (operations.length >= thresholds.warnOperationsPerBatch) {
    reasons.push("large_batch_operations");
  }

  if (estimatedRows >= thresholds.criticalEstimatedRowsPerBatch) {
    reasons.push("critical_batch_estimated_rows");
  } else if (estimatedRows >= thresholds.warnEstimatedRowsPerBatch) {
    reasons.push("large_batch_estimated_rows");
  }

  if (estimatedPayloadBytes >= thresholds.criticalEstimatedPayloadBytesPerBatch) {
    reasons.push("critical_batch_payload_bytes");
  } else if (estimatedPayloadBytes >= thresholds.warnEstimatedPayloadBytesPerBatch) {
    reasons.push("large_batch_payload_bytes");
  }

  return {
    status: reasons.some((reason) => reason.startsWith("critical_"))
      ? "critical"
      : reasons.length
        ? "attention"
        : "ok",
    reasons,
    operations: operations.length,
    estimatedRows,
    estimatedPayloadBytes,
    operationKinds: countOperationKinds(operations)
  };
}

function summarizeBenchmarkWriteImpact(
  batchImpacts: BenchmarkBatchWriteImpact[],
  thresholds: BenchmarkWriteImpactThresholds = DEFAULT_BENCHMARK_WRITE_IMPACT_THRESHOLDS
): BenchmarkWriteImpactSummary {
  const attentionBatches = batchImpacts.filter((impact) => impact.status === "attention").length;
  const criticalBatches = batchImpacts.filter((impact) => impact.status === "critical").length;
  const findingBatches = batchImpacts.filter((impact) => impact.status !== "ok").slice(0, 25);
  return {
    status: criticalBatches ? "critical" : attentionBatches ? "attention" : "ok",
    thresholds,
    batches: batchImpacts.length,
    totalEstimatedRows: batchImpacts.reduce((total, impact) => total + impact.estimatedRows, 0),
    totalEstimatedPayloadBytes: batchImpacts.reduce((total, impact) => total + impact.estimatedPayloadBytes, 0),
    maxOperationsPerBatch: Math.max(0, ...batchImpacts.map((impact) => impact.operations)),
    maxEstimatedRowsPerBatch: Math.max(0, ...batchImpacts.map((impact) => impact.estimatedRows)),
    maxEstimatedPayloadBytesPerBatch: Math.max(0, ...batchImpacts.map((impact) => impact.estimatedPayloadBytes)),
    attentionBatches,
    criticalBatches,
    sampledBatches: batchImpacts.slice(0, 5),
    findingBatches
  };
}

function estimateBenchmarkOperationRows(operation: PlatformPersistenceWriteOperation): number {
  if (operation.kind === "project-resource-files.append" || operation.kind === "project-resource-files.replace") {
    return 2 + operation.files.length * 2;
  }
  if (operation.kind === "object-index.replace") {
    return 1 + operation.providers.length + operation.objects.length + operation.links.length;
  }
  if (operation.kind === "project-resource-files.delete" || operation.kind === "project-resource-files.compact") {
    return 1;
  }
  return 1;
}

function estimateBenchmarkOperationPayloadBytes(operation: PlatformPersistenceWriteOperation): number {
  try {
    return Buffer.byteLength(JSON.stringify(operation) ?? "", "utf8");
  } catch {
    return 0;
  }
}

function controlPlaneBenchmarkOperations(
  options: BenchmarkOptions,
  batch: number,
  runId: string
): PlatformPersistenceWriteOperation[] {
  const operations: PlatformPersistenceWriteOperation[] = [];
  const scope = {
    namespace: options.namespace,
    organizationId: options.organizationId,
    spaceId: options.spaceId
  };
  const baseIndex = batch * options.batchSize;
  for (let index = 0; index < options.batchSize; index += 1) {
    const id = `${runId}-${baseIndex + index}`;
    operations.push(projectUpsert(scope, id));
  }
  for (let index = 0; index < options.batchSize; index += 1) {
    const id = `${runId}-${baseIndex + index}`;
    operations.push(projectResourceUpsert(scope, id));
  }
  for (let index = 0; index < options.batchSize; index += 1) {
    const id = `${runId}-${baseIndex + index}`;
    operations.push(eventAppend(scope, id));
  }
  for (let index = 0; index < options.batchSize; index += 1) {
    const id = `${runId}-${baseIndex + index}`;
    operations.push(transactionAppend(scope, id));
  }
  return operations;
}

function mixedObjectFileBenchmarkOperations(
  options: BenchmarkOptions,
  batch: number,
  runId: string
): PlatformPersistenceWriteOperation[] {
  const operations: PlatformPersistenceWriteOperation[] = [];
  const scope = {
    namespace: options.namespace,
    organizationId: options.organizationId,
    spaceId: options.spaceId
  };
  const baseIndex = batch * options.batchSize;
  for (let index = 0; index < options.batchSize; index += 1) {
    const id = `${runId}-${baseIndex + index}`;
    operations.push(projectUpsert(scope, id));
  }
  for (let index = 0; index < options.batchSize; index += 1) {
    const id = `${runId}-${baseIndex + index}`;
    operations.push(projectResourceUpsert(scope, id));
  }
  for (let index = 0; index < options.batchSize; index += 1) {
    const id = `${runId}-${baseIndex + index}`;
    operations.push(projectResourceFilesAppend(scope, id, runId, baseIndex + index));
  }
  operations.push(objectIndexReplace(scope, batch, runId, baseIndex, options.batchSize));
  for (let index = 0; index < options.batchSize; index += 1) {
    const id = `${runId}-${baseIndex + index}`;
    operations.push(eventAppend(scope, id));
  }
  for (let index = 0; index < options.batchSize; index += 1) {
    const id = `${runId}-${baseIndex + index}`;
    operations.push(transactionAppend(scope, id));
  }
  return operations;
}

function projectUpsert(
  scope: BenchmarkScope,
  id: string
): PlatformPersistenceWriteOperation {
  return {
    kind: "project.upsert",
    ...scope,
    project: {
      projectId: `benchmark-project-${id}`,
      name: `Benchmark Project ${id}`,
      portfolio: "Benchmark",
      role: "owner",
      status: "active",
      icon: "folder",
      createdAt: "2026-06-14T00:00:00.000Z",
      createdBy: "postgres-benchmark",
      updatedAt: "2026-06-14T00:00:00.000Z",
      updatedBy: "postgres-benchmark",
      tags: ["benchmark"],
      members: [],
      metadata: { benchmark: true, id }
    }
  };
}

function projectResourceUpsert(
  scope: BenchmarkScope,
  id: string
): PlatformPersistenceWriteOperation {
  return {
    kind: "project-resource.upsert",
    ...scope,
    resource: {
      projectId: `benchmark-project-${id}`,
      resourceId: `benchmark-resource-${id}`,
      name: `Benchmark Resource ${id}`,
      kind: "workspace",
      resourceType: "dataset",
      status: "active",
      icon: "database",
      section: "Benchmark",
      fileCount: 2,
      fileNames: ["a.csv", "b.csv"],
      tags: ["benchmark"],
      metadata: { benchmark: true, id },
      createdAt: "2026-06-14T00:00:00.000Z",
      createdBy: "postgres-benchmark",
      updatedAt: "2026-06-14T00:00:00.000Z",
      updatedBy: "postgres-benchmark"
    }
  };
}

function eventAppend(
  scope: BenchmarkScope,
  id: string
): PlatformPersistenceWriteOperation {
  return {
    kind: "event.append",
    event: {
      ...scope,
      area: "benchmark",
      eventType: "postgres.write_batch.benchmark",
      recordId: `benchmark-resource-${id}`,
      payload: { benchmark: true, id }
    }
  };
}

function transactionAppend(
  scope: BenchmarkScope,
  id: string
): PlatformPersistenceWriteOperation {
  return {
    kind: "transaction.append",
    transaction: {
      ...scope,
      area: "benchmark",
      stream: "write-batch",
      transactionId: `benchmark-transaction-${id}`,
      transactionType: "APPEND",
      subjectId: `benchmark-resource-${id}`,
      payload: { benchmark: true, id },
      createdAt: "2026-06-14T00:00:00.000Z",
      createdBy: "postgres-benchmark"
    }
  };
}

function projectResourceFilesAppend(
  scope: BenchmarkScope,
  id: string,
  runId: string,
  ordinal: number
): PlatformPersistenceWriteOperation {
  const projectId = `benchmark-project-${id}`;
  const resourceId = `benchmark-resource-${id}`;
  const createdAt = benchmarkTimestamp(ordinal);
  return {
    kind: "project-resource-files.append",
    ...scope,
    projectId,
    resourceId,
    transactionId: `benchmark-file-transaction-${id}`,
    committedAt: createdAt,
    files: [{
      projectId,
      resourceId,
      fileId: `benchmark-file-${id}`,
      fileName: `benchmark-${id}.jsonl`,
      mimeType: "application/jsonl",
      sizeBytes: 128,
      sha256: `benchmark-sha-${id}`,
      content: Buffer.from("{}\n"),
      storage: {
        kind: "blob-ref",
        blobRef: `benchmark://project-resource-files/${id}`,
        metadata: {
          benchmark: true,
          profile: "mixed-object-file",
          runId,
          ordinal
        }
      },
      createdAt,
      createdBy: "postgres-benchmark"
    }]
  };
}

function objectIndexReplace(
  scope: BenchmarkScope,
  batch: number,
  runId: string,
  baseIndex: number,
  count: number
): PlatformPersistenceWriteOperation {
  const indexedAt = benchmarkTimestamp(baseIndex);
  const objects = Array.from({ length: count }, (_, index) => {
    const ordinal = baseIndex + index;
    const id = `${runId}-${ordinal}`;
    return {
      objectTypeId: "BenchmarkRequest",
      objectId: `benchmark-object-${id}`,
      displayName: `Benchmark Request ${id}`,
      properties: {
        benchmark: true,
        batch,
        ordinal,
        projectId: `benchmark-project-${id}`,
        resourceId: `benchmark-resource-${id}`,
        status: ordinal % 2 === 0 ? "open" : "closed"
      },
      source: {
        sourceSystem: "postgres-benchmark",
        dataSourceId: "benchmark:mixed-object-file",
        recordId: `benchmark-object-${id}`,
        providerId: "benchmark-provider"
      },
      updatedAt: benchmarkTimestamp(ordinal)
    };
  });
  const links = objects.slice(0, -1).map((object, index) => {
    const target = objects[index + 1];
    return {
      sourceObjectTypeId: object.objectTypeId,
      sourceObjectId: object.objectId,
      linkTypeId: "next",
      targetObjectId: target?.objectId ?? object.objectId,
      targetObjectTypeId: target?.objectTypeId ?? object.objectTypeId,
      updatedAt: benchmarkTimestamp(baseIndex + index)
    };
  });
  return {
    kind: "object-index.replace",
    ...scope,
    indexedAt,
    providers: [{
      id: "benchmark-provider",
      objectTypeId: "BenchmarkRequest",
      dataSourceId: "benchmark:mixed-object-file",
      mode: "dataset",
      primaryKey: "objectId",
      displayField: "displayName",
      lineage: {
        providerVersion: runId
      },
      links: [{ linkTypeId: "next" }]
    }],
    objects,
    links,
    snapshot: {
      snapshotId: `benchmark-object-index:${runId}:${batch}`,
      indexedAt,
      totalObjects: objects.length,
      totalLinks: links.length,
      objectTypes: { BenchmarkRequest: objects.length }
    }
  };
}

function benchmarkTimestamp(offsetSeconds: number): string {
  return new Date(Date.UTC(2026, 5, 14, 0, 0, 0) + offsetSeconds * 1000).toISOString();
}

export function parseBenchmarkOptions(args: string[]): BenchmarkOptions {
  const options = {
    assumeSchemaCurrent: false,
    concurrency: 1,
    cleanup: false,
    dryRun: false,
    namespace: "postgres-benchmark",
    organizationId: "benchmark",
    spaceId: "postgres",
    yes: false
  };
  let profile: BenchmarkProfile = "control-plane";
  let batches: number | undefined;
  let batchSize: number | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--assume-schema-current") {
      options.assumeSchemaCurrent = true;
    } else if (arg === "--cleanup") {
      options.cleanup = true;
    } else if (arg === "--yes" || arg === "-y") {
      options.yes = true;
    } else if (arg === "--profile") {
      profile = benchmarkProfile(requiredValue(args[++index], "--profile"));
    } else if (arg === "--batches") {
      batches = positiveInteger(args[++index], "--batches");
    } else if (arg === "--batch-size") {
      batchSize = positiveInteger(args[++index], "--batch-size");
    } else if (arg === "--concurrency") {
      options.concurrency = positiveInteger(args[++index], "--concurrency");
    } else if (arg === "--namespace") {
      options.namespace = requiredValue(args[++index], "--namespace");
    } else if (arg === "--organization-id") {
      options.organizationId = requiredValue(args[++index], "--organization-id");
    } else if (arg === "--space-id") {
      options.spaceId = requiredValue(args[++index], "--space-id");
    } else {
      throw new Error(`Unsupported benchmark argument: ${arg}`);
    }
  }
  const defaults = BENCHMARK_PROFILE_DEFAULTS[profile];
  return {
    ...options,
    batches: batches ?? defaults.batches,
    batchSize: batchSize ?? defaults.batchSize,
    profile
  };
}

function printBenchmarkHelp(): void {
  console.log([
    "PostgreSQL persistence writeBatch benchmark",
    "",
    "Usage:",
    "  npm run db:benchmark:dry-run",
    "  npm run db:benchmark -- --batches 3 --batch-size 1000",
    "  npm run db:benchmark:current-schema",
    "  npm run db:benchmark -- --assume-schema-current --batches 3 --batch-size 1000",
    "  npm run db:benchmark -- --assume-schema-current --profile mixed-object-file --batches 6 --batch-size 10 --concurrency 3",
    "  npm run db:benchmark -- --profile control-plane-100k",
    "  npm run db:benchmark -- --profile mixed-object-file --batches 3 --batch-size 100",
    "  npm run db:benchmark:cleanup:dry-run",
    "  npm run db:benchmark -- --cleanup --dry-run",
    "  npm run db:benchmark -- --cleanup --yes",
    "",
    "Options:",
    "  --dry-run                 Generate operations without requiring PostgreSQL.",
    "  --assume-schema-current   Run against the current DB schema without applying the baseline.",
    "  --cleanup                 Count or delete benchmark rows for the selected tenant and namespace.",
    "  --yes, -y                 Required with --cleanup when deleting rows.",
    "  --profile <name>          Workload profile: control-plane, control-plane-100k, control-plane-1m, mixed-object-file.",
    "  --batches <count>         Number of writeBatch calls. Default: 3.",
    "  --batch-size <count>      Number of each operation kind per batch. Default: 1000.",
    "  --concurrency <count>     Concurrent workers sharing the total batch count. Default: 1.",
    "  --namespace <namespace>   Runtime namespace for benchmark rows. Default: postgres-benchmark.",
    "  --organization-id <id>    Tenant organization id. Default: benchmark.",
    "  --space-id <id>           Tenant space id. Default: postgres.",
    "  --help, -h                Show this help.",
    "",
    "The script resolves the repo root before loading .env and the schema baseline.",
    "Dry-run output includes writeImpact with estimated rows, payload bytes, large-batch transaction-size findings, and the concurrencyPlan.",
    "Real benchmark and cleanup runs require FOUNDRY_DATABASE_URL or DATABASE_URL."
  ].join("\n"));
}

async function countBenchmarkRows(
  client: pg.PoolClient,
  options: BenchmarkOptions
): Promise<Record<string, number>> {
  const params = benchmarkSqlParams(options);
  const projects = await client.query("select count(*)::int as count from platform_projects where organization_id = $1 and space_id = $2 and namespace = $3 and metadata @> '{\"benchmark\": true}'::jsonb", params);
  const resources = await client.query("select count(*)::int as count from platform_resources where organization_id = $1 and space_id = $2 and namespace = $3 and kind_id = 'platform.project-resource' and metadata @> '{\"sourceMetadata\": {\"benchmark\": true}}'::jsonb", params);
  const resourceFiles = await client.query("select count(*)::int as count from platform_project_resource_files where organization_id = $1 and space_id = $2 and namespace = $3 and project_id like 'benchmark-project-%' and resource_id like 'benchmark-resource-%'", params);
  const resourceFileTransactionRefs = await client.query("select count(*)::int as count from platform_project_resource_file_transaction_refs where organization_id = $1 and space_id = $2 and namespace = $3 and project_id like 'benchmark-project-%' and resource_id like 'benchmark-resource-%'", params);
  const resourceFileBranches = await client.query("select count(*)::int as count from platform_project_resource_file_branches where organization_id = $1 and space_id = $2 and namespace = $3 and project_id like 'benchmark-project-%' and resource_id like 'benchmark-resource-%'", params);
  const resourceFileTransactions = await client.query("select count(*)::int as count from platform_project_resource_file_transactions where organization_id = $1 and space_id = $2 and namespace = $3 and project_id like 'benchmark-project-%' and resource_id like 'benchmark-resource-%'", params);
  const resourceFileManifests = await client.query("select count(*)::int as count from platform_project_resource_file_manifests where organization_id = $1 and space_id = $2 and namespace = $3 and project_id like 'benchmark-project-%' and resource_id like 'benchmark-resource-%'", params);
  const objectIndexSnapshotObjectRefs = await client.query("select count(*)::int as count from platform_object_index_snapshot_object_refs where organization_id = $1 and space_id = $2 and namespace = $3 and (logical_snapshot_id like 'benchmark-object-index:%' or physical_snapshot_id like 'benchmark-object-index:%')", params);
  const objectIndexSnapshotProviderRefs = await postgresTableExists(client, "platform_object_index_snapshot_provider_refs")
    ? await client.query("select count(*)::int as count from platform_object_index_snapshot_provider_refs where organization_id = $1 and space_id = $2 and namespace = $3 and (logical_snapshot_id like 'benchmark-object-index:%' or physical_snapshot_id like 'benchmark-object-index:%')", params)
    : { rows: [{ count: 0 }] };
  const objectIndexSnapshotLinkRefs = await postgresTableExists(client, "platform_object_index_snapshot_link_refs")
    ? await client.query("select count(*)::int as count from platform_object_index_snapshot_link_refs where organization_id = $1 and space_id = $2 and namespace = $3 and (logical_snapshot_id like 'benchmark-object-index:%' or physical_snapshot_id like 'benchmark-object-index:%')", params)
    : { rows: [{ count: 0 }] };
  const activeIndexedObjects = await client.query("select count(*)::int as count from platform_active_indexed_objects where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  const activeObjectLinks = await client.query("select count(*)::int as count from platform_active_object_links where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  const activeObjectProviders = await client.query("select count(*)::int as count from platform_active_object_providers where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  const objectIndexSnapshots = await client.query("select count(*)::int as count from platform_object_index_snapshots where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  const indexedObjects = await client.query("select count(*)::int as count from platform_indexed_objects where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  const objectLinks = await client.query("select count(*)::int as count from platform_object_links where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  const objectProviders = await client.query("select count(*)::int as count from platform_object_providers where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  const events = await client.query("select count(*)::int as count from platform_events where organization_id = $1 and space_id = $2 and namespace = $3 and area = 'benchmark' and payload @> '{\"benchmark\": true}'::jsonb", params);
  const transactions = await client.query("select count(*)::int as count from platform_transaction_records where organization_id = $1 and space_id = $2 and namespace = $3 and area = 'benchmark' and payload @> '{\"benchmark\": true}'::jsonb", params);
  return {
    projects: projects.rows[0]?.count ?? 0,
    projectResources: resources.rows[0]?.count ?? 0,
    projectResourceFiles: resourceFiles.rows[0]?.count ?? 0,
    projectResourceFileBranches: resourceFileBranches.rows[0]?.count ?? 0,
    projectResourceFileTransactionRefs: resourceFileTransactionRefs.rows[0]?.count ?? 0,
    projectResourceFileTransactions: resourceFileTransactions.rows[0]?.count ?? 0,
    projectResourceFileManifests: resourceFileManifests.rows[0]?.count ?? 0,
    objectIndexSnapshotObjectRefs: objectIndexSnapshotObjectRefs.rows[0]?.count ?? 0,
    objectIndexSnapshotProviderRefs: objectIndexSnapshotProviderRefs.rows[0]?.count ?? 0,
    objectIndexSnapshotLinkRefs: objectIndexSnapshotLinkRefs.rows[0]?.count ?? 0,
    activeIndexedObjects: activeIndexedObjects.rows[0]?.count ?? 0,
    activeObjectLinks: activeObjectLinks.rows[0]?.count ?? 0,
    activeObjectProviders: activeObjectProviders.rows[0]?.count ?? 0,
    objectIndexSnapshots: objectIndexSnapshots.rows[0]?.count ?? 0,
    indexedObjects: indexedObjects.rows[0]?.count ?? 0,
    objectLinks: objectLinks.rows[0]?.count ?? 0,
    objectProviders: objectProviders.rows[0]?.count ?? 0,
    events: events.rows[0]?.count ?? 0,
    transactions: transactions.rows[0]?.count ?? 0
  };
}

export async function deleteBenchmarkRows(
  client: pg.PoolClient,
  options: BenchmarkOptions
): Promise<void> {
  const params = benchmarkSqlParams(options);
  await client.query("delete from platform_events where organization_id = $1 and space_id = $2 and namespace = $3 and area = 'benchmark' and payload @> '{\"benchmark\": true}'::jsonb", params);
  await client.query(`delete from platform_transactions transactions
    using platform_transaction_records records
    where records.organization_id = $1 and records.space_id = $2 and records.namespace = $3
      and records.area = 'benchmark' and records.payload @> '{"benchmark": true}'::jsonb
      and transactions.organization_id = records.organization_id
      and transactions.space_id = records.space_id
      and transactions.namespace = records.namespace
      and transactions.transaction_seq = records.transaction_seq
      and transactions.created_at = records.created_at`, params);
  await client.query("delete from platform_project_resource_file_manifests where organization_id = $1 and space_id = $2 and namespace = $3 and project_id like 'benchmark-project-%' and resource_id like 'benchmark-resource-%'", params);
  await client.query("delete from platform_project_resource_file_branches where organization_id = $1 and space_id = $2 and namespace = $3 and project_id like 'benchmark-project-%' and resource_id like 'benchmark-resource-%'", params);
  await client.query("delete from platform_project_resource_file_transactions where organization_id = $1 and space_id = $2 and namespace = $3 and project_id like 'benchmark-project-%' and resource_id like 'benchmark-resource-%'", params);
  await client.query("delete from platform_project_resource_file_transaction_refs where organization_id = $1 and space_id = $2 and namespace = $3 and project_id like 'benchmark-project-%' and resource_id like 'benchmark-resource-%'", params);
  await client.query("delete from platform_project_resource_files where organization_id = $1 and space_id = $2 and namespace = $3 and project_id like 'benchmark-project-%' and resource_id like 'benchmark-resource-%'", params);
  await client.query(`update platform_object_index_snapshots
    set is_latest = false,
        is_storage_segment = true,
        sealed_at = null,
        parent_snapshot_id = null,
        replacement_data_source_prefix = null,
        delta_depth = 0,
        payload = payload || jsonb_build_object(
          'storageSegment', true,
          'retiredAt', now(),
          'benchmarkCleanup', true
        )
    where organization_id = $1 and space_id = $2 and namespace = $3
      and snapshot_id like 'benchmark-object-index:%'`, params);
  await client.query("delete from platform_object_index_snapshot_object_refs where organization_id = $1 and space_id = $2 and namespace = $3 and (logical_snapshot_id like 'benchmark-object-index:%' or physical_snapshot_id like 'benchmark-object-index:%')", params);
  if (await postgresTableExists(client, "platform_object_index_snapshot_provider_refs")) {
    await client.query("delete from platform_object_index_snapshot_provider_refs where organization_id = $1 and space_id = $2 and namespace = $3 and (logical_snapshot_id like 'benchmark-object-index:%' or physical_snapshot_id like 'benchmark-object-index:%')", params);
  }
  if (await postgresTableExists(client, "platform_object_index_snapshot_link_refs")) {
    await client.query("delete from platform_object_index_snapshot_link_refs where organization_id = $1 and space_id = $2 and namespace = $3 and (logical_snapshot_id like 'benchmark-object-index:%' or physical_snapshot_id like 'benchmark-object-index:%')", params);
  }
  await client.query("delete from platform_active_object_links where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  await client.query("delete from platform_active_indexed_objects where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  await client.query("delete from platform_active_object_providers where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  await client.query("delete from platform_object_links where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  await client.query("delete from platform_indexed_objects where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  await client.query("delete from platform_object_providers where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  await client.query("delete from platform_object_index_snapshots where organization_id = $1 and space_id = $2 and namespace = $3 and snapshot_id like 'benchmark-object-index:%'", params);
  await client.query("delete from platform_resources where organization_id = $1 and space_id = $2 and namespace = $3 and kind_id = 'platform.project-resource' and metadata @> '{\"sourceMetadata\": {\"benchmark\": true}}'::jsonb", params);
  await client.query("delete from platform_projects where organization_id = $1 and space_id = $2 and namespace = $3 and metadata @> '{\"benchmark\": true}'::jsonb", params);
}

function benchmarkSqlParams(options: BenchmarkOptions): [string, string, string] {
  return [options.organizationId, options.spaceId, options.namespace];
}

export function resolveBenchmarkCleanupDatabaseTarget(
  environment: NodeJS.ProcessEnv = process.env
): { connectionString: string; source: string } | null {
  for (const source of ["FOUNDRY_MIGRATION_DATABASE_URL", "FOUNDRY_DATABASE_URL", "DATABASE_URL"]) {
    const connectionString = environment[source]?.trim();
    if (connectionString) return { connectionString, source };
  }
  return null;
}

export function resolveAppRoot(start: string): string {
  let current = resolve(start);
  while (true) {
    if (existsSync(join(current, "apps", "api", "schema", "baseline"))) {
      return current;
    }
    if (
      basename(current) === "api" &&
      basename(dirname(current)) === "apps" &&
      existsSync(join(current, "schema", "baseline"))
    ) {
      return dirname(dirname(current));
    }
    const parent = dirname(current);
    if (parent === current) {
      throw new Error(`Unable to resolve repository root from ${start}`);
    }
    current = parent;
  }
}

function positiveInteger(value: string | undefined, name: string): number {
  const parsed = Number(requiredValue(value, name));
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

function requiredValue(value: string | undefined, name: string): string {
  if (!value) {
    throw new Error(`${name} requires a value`);
  }
  return value;
}

function benchmarkProfile(value: string): BenchmarkProfile {
  if (value in BENCHMARK_PROFILE_DEFAULTS) {
    return value as BenchmarkProfile;
  }
  throw new Error(`--profile must be one of ${Object.keys(BENCHMARK_PROFILE_DEFAULTS).join(", ")}`);
}

export function countOperationKinds(operations: PlatformPersistenceWriteOperation[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const operation of operations) {
    counts[operation.kind] = (counts[operation.kind] ?? 0) + 1;
  }
  return counts;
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
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  } catch {
    return;
  }
}

async function closePostgresPersistence(persistence: PostgresPlatformPersistenceService): Promise<void> {
  const pool = (persistence as unknown as { pool?: { end?: () => Promise<void> } }).pool;
  await pool?.end?.();
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
