import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  benchmarkCleanupVacuumTables,
  benchmarkOperations,
  benchmarkWorkerBatchIndexes,
  countOperationKinds,
  deleteBenchmarkRows,
  estimateBenchmarkWriteImpact,
  parseBenchmarkOptions,
  resolveBenchmarkCleanupDatabaseTarget,
  resolveAppRoot,
  summarizeBenchmarkOperationGeneration
} from "../platform_persistence_postgres_benchmark.js";

describe("PostgreSQL persistence benchmark helpers", () => {
  it("parses benchmark options with safe defaults and explicit overrides", () => {
    assert.deepEqual(parseBenchmarkOptions([]), {
      assumeSchemaCurrent: false,
      batches: 3,
      batchSize: 1000,
      concurrency: 1,
      cleanup: false,
      dryRun: false,
      namespace: "postgres-benchmark",
      organizationId: "benchmark",
      profile: "control-plane",
      spaceId: "postgres",
      yes: false
    });

    assert.deepEqual(parseBenchmarkOptions([
      "--dry-run",
      "--assume-schema-current",
      "--cleanup",
      "--yes",
      "--batches",
      "2",
      "--batch-size",
      "5",
      "--concurrency",
      "2",
      "--namespace",
      "bench",
      "--organization-id",
      "org",
      "--profile",
      "mixed-object-file",
      "--space-id",
      "space"
    ]), {
      assumeSchemaCurrent: true,
      batches: 2,
      batchSize: 5,
      concurrency: 2,
      cleanup: true,
      dryRun: true,
      namespace: "bench",
      organizationId: "org",
      profile: "mixed-object-file",
      spaceId: "space",
      yes: true
    });

    assert.deepEqual(parseBenchmarkOptions(["--profile", "control-plane-100k"]), {
      assumeSchemaCurrent: false,
      batches: 25,
      batchSize: 1000,
      concurrency: 1,
      cleanup: false,
      dryRun: false,
      namespace: "postgres-benchmark",
      organizationId: "benchmark",
      profile: "control-plane-100k",
      spaceId: "postgres",
      yes: false
    });

    assert.deepEqual(parseBenchmarkOptions([
      "--batches",
      "7",
      "--profile",
      "control-plane-1m",
      "--batch-size",
      "11",
      "--concurrency",
      "4"
    ]), {
      assumeSchemaCurrent: false,
      batches: 7,
      batchSize: 11,
      concurrency: 4,
      cleanup: false,
      dryRun: false,
      namespace: "postgres-benchmark",
      organizationId: "benchmark",
      profile: "control-plane-1m",
      spaceId: "postgres",
      yes: false
    });
  });

  it("rejects unsupported and non-positive benchmark arguments", () => {
    assert.throws(() => parseBenchmarkOptions(["--batch-size", "0"]), /--batch-size must be a positive integer/);
    assert.throws(() => parseBenchmarkOptions(["--batches", "-1"]), /--batches must be a positive integer/);
    assert.throws(() => parseBenchmarkOptions(["--concurrency", "0"]), /--concurrency must be a positive integer/);
    assert.throws(() => parseBenchmarkOptions(["--namespace"]), /--namespace requires a value/);
    assert.throws(() => parseBenchmarkOptions(["--profile", "unknown"]), /--profile must be one of/);
    assert.throws(() => parseBenchmarkOptions(["--unknown"]), /Unsupported benchmark argument/);
  });

  it("keeps benchmark cleanup vacuum coverage aligned with touched high-growth tables", () => {
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_resources"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_project_resource_search_projection"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_project_resource_files"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_project_resource_file_transaction_refs"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_object_index_snapshot_object_refs"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_object_index_snapshot_provider_refs"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_object_index_snapshot_link_refs"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_active_indexed_objects"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_active_object_links"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_active_object_providers"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_indexed_objects"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_object_links"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_events"), true);
    assert.equal(benchmarkCleanupVacuumTables.includes("platform_transactions"), true);
  });

  it("retires benchmark Object Index snapshots before deleting immutable children", async () => {
    const statements: string[] = [];
    const client = {
      query: async (sql: string) => {
        statements.push(sql.replace(/\s+/g, " ").trim());
        if (sql.includes("to_regclass")) {
          return { rows: [{ exists: true }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
    };

    await deleteBenchmarkRows(
      client as never,
      parseBenchmarkOptions([
        "--cleanup",
        "--yes",
        "--organization-id",
        "org",
        "--space-id",
        "space",
        "--namespace",
        "bench"
      ])
    );

    const retirementIndex = statements.findIndex((sql) =>
      sql.startsWith("update platform_object_index_snapshots") &&
      sql.includes("is_storage_segment = true") &&
      sql.includes("sealed_at = null") &&
      sql.includes("benchmarkCleanup") &&
      sql.includes("snapshot_id like 'benchmark-object-index:%'")
    );
    const objectRefIndex = statements.findIndex((sql) => sql.startsWith("delete from platform_object_index_snapshot_object_refs"));
    const providerRefIndex = statements.findIndex((sql) => sql.startsWith("delete from platform_object_index_snapshot_provider_refs"));
    const linkRefIndex = statements.findIndex((sql) => sql.startsWith("delete from platform_object_index_snapshot_link_refs"));
    const objectLinkIndex = statements.findIndex((sql) => sql.startsWith("delete from platform_object_links"));
    const indexedObjectIndex = statements.findIndex((sql) => sql.startsWith("delete from platform_indexed_objects"));

    assert.notEqual(retirementIndex, -1);
    assert.equal(retirementIndex < objectRefIndex, true);
    assert.equal(retirementIndex < providerRefIndex, true);
    assert.equal(retirementIndex < linkRefIndex, true);
    assert.equal(retirementIndex < objectLinkIndex, true);
    assert.equal(retirementIndex < indexedObjectIndex, true);
  });

  it("uses migration authority for destructive cleanup and keeps runtime fallbacks", () => {
    assert.deepEqual(resolveBenchmarkCleanupDatabaseTarget({
      FOUNDRY_MIGRATION_DATABASE_URL: "postgres://migration",
      FOUNDRY_DATABASE_URL: "postgres://runtime",
      DATABASE_URL: "postgres://fallback"
    }), {
      connectionString: "postgres://migration",
      source: "FOUNDRY_MIGRATION_DATABASE_URL"
    });
    assert.deepEqual(resolveBenchmarkCleanupDatabaseTarget({
      FOUNDRY_DATABASE_URL: "postgres://runtime"
    }), {
      connectionString: "postgres://runtime",
      source: "FOUNDRY_DATABASE_URL"
    });
  });

  it("generates deterministic benchmark write operation groups", () => {
    const options = parseBenchmarkOptions([
      "--batch-size",
      "2",
      "--namespace",
      "bench",
      "--organization-id",
      "org",
      "--space-id",
      "space"
    ]);

    const operations = benchmarkOperations(options, 1, "run-test");

    assert.deepEqual(countOperationKinds(operations), {
      "project.upsert": 2,
      "project-resource.upsert": 2,
      "event.append": 2,
      "transaction.append": 2
    });
    assert.equal(operations.length, 8);
    assert.equal(operations[0]?.kind, "project.upsert");
    assert.equal(operations[0]?.namespace, "bench");
    assert.equal(operations[0]?.organizationId, "org");
    assert.equal(operations[0]?.spaceId, "space");
    assert.equal(operations[0]?.project.projectId, "benchmark-project-run-test-2");
    const last = operations.at(-1);
    assert.equal(last?.kind, "transaction.append");
    if (last?.kind !== "transaction.append") {
      assert.fail("expected final benchmark operation to append a transaction");
    }
    assert.equal(last.transaction.transactionId, "benchmark-transaction-run-test-3");
  });

  it("generates mixed object and file benchmark write operation groups", () => {
    const options = parseBenchmarkOptions([
      "--profile",
      "mixed-object-file",
      "--batch-size",
      "2",
      "--namespace",
      "bench",
      "--organization-id",
      "org",
      "--space-id",
      "space"
    ]);

    const operations = benchmarkOperations(options, 1, "run-test");

    assert.deepEqual(countOperationKinds(operations), {
      "project.upsert": 2,
      "project-resource.upsert": 2,
      "project-resource-files.append": 2,
      "object-index.replace": 1,
      "event.append": 2,
      "transaction.append": 2
    });
    assert.equal(operations.length, 11);
    const fileAppend = operations.find((operation) => operation.kind === "project-resource-files.append");
    assert.ok(fileAppend && fileAppend.kind === "project-resource-files.append");
    assert.equal(fileAppend.namespace, "bench");
    assert.equal(fileAppend.files[0]?.storage?.kind, "blob-ref");
    assert.equal(fileAppend.files[0]?.storage?.metadata?.profile, "mixed-object-file");

    const objectIndex = operations.find((operation) => operation.kind === "object-index.replace");
    assert.ok(objectIndex && objectIndex.kind === "object-index.replace");
    assert.equal(objectIndex.snapshot.snapshotId, "benchmark-object-index:run-test:1");
    assert.equal(objectIndex.objects.length, 2);
    assert.equal(objectIndex.links.length, 1);
    assert.equal(objectIndex.objects[0]?.source?.providerId, "benchmark-provider");
  });

  it("summarizes benchmark write impact for dry-run transaction-size review", () => {
    const options = parseBenchmarkOptions([
      "--profile",
      "mixed-object-file",
      "--batches",
      "1",
      "--batch-size",
      "2"
    ]);

    const summary = summarizeBenchmarkOperationGeneration(options, "run-test");

    assert.equal(summary.totalOperations, 11);
    assert.deepEqual(summary.operationKinds, {
      "project.upsert": 2,
      "project-resource.upsert": 2,
      "project-resource-files.append": 2,
      "object-index.replace": 1,
      "event.append": 2,
      "transaction.append": 2
    });
    assert.equal(summary.writeImpact.status, "ok");
    assert.equal(summary.writeImpact.batches, 1);
    assert.equal(summary.writeImpact.maxOperationsPerBatch, 11);
    assert.equal(summary.writeImpact.maxEstimatedRowsPerBatch, 21);
    assert.equal(summary.writeImpact.totalEstimatedRows, 21);
    assert.ok(summary.writeImpact.maxEstimatedPayloadBytesPerBatch > 0);
    assert.equal(summary.writeImpact.sampledBatches[0]?.estimatedRows, 21);
  });

  it("distributes total batches across concurrent workers without multiplying workload", () => {
    const options = parseBenchmarkOptions([
      "--batches",
      "7",
      "--batch-size",
      "2",
      "--concurrency",
      "3"
    ]);

    assert.deepEqual(benchmarkWorkerBatchIndexes(options), [
      [0, 3, 6],
      [1, 4],
      [2, 5]
    ]);

    const summary = summarizeBenchmarkOperationGeneration(options, "run-test");
    assert.equal(summary.writeImpact.batches, 7);
    assert.equal(summary.totalOperations, 7 * 2 * 4);
  });

  it("flags oversized benchmark batches by operations, estimated rows, and payload bytes", () => {
    const operations = benchmarkOperations(parseBenchmarkOptions([
      "--profile",
      "mixed-object-file",
      "--batch-size",
      "2"
    ]), 0, "run-test");

    const impact = estimateBenchmarkWriteImpact(operations, {
      warnOperationsPerBatch: 1,
      criticalOperationsPerBatch: 10,
      warnEstimatedRowsPerBatch: 1,
      criticalEstimatedRowsPerBatch: 18,
      warnEstimatedPayloadBytesPerBatch: 1,
      criticalEstimatedPayloadBytesPerBatch: 2
    });

    assert.equal(impact.status, "critical");
    assert.deepEqual(impact.reasons, [
      "critical_batch_operations",
      "critical_batch_estimated_rows",
      "critical_batch_payload_bytes"
    ]);
    assert.equal(impact.estimatedRows, 21);
  });

  it("resolves the repository root from root and apps/api", () => {
    const root = resolveAppRoot(process.cwd());

    assert.equal(resolveAppRoot(root), root);
    assert.equal(resolveAppRoot(join(root, "apps", "api")), root);
  });
});
