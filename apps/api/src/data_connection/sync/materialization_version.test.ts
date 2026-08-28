import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionSyncRunRecord } from "#shared/data-connection";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  dataConnectionMaterializationRunsRequiringStage,
  dataConnectionMaterializationVersionEventOperation,
  recoverExpiredDataConnectionMaterializationVersions
} from "./materialization_version.js";

describe("Data Connection materialization staging versions", () => {
  it("recovers an expired staged version without crossing tenant scope", async () => {
    const persistence = createMemoryPlatformPersistence();
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };
    const run = stagedRun();
    const stage = dataConnectionMaterializationVersionEventOperation(
      "materialization-versions",
      tenantA,
      run,
      "staged"
    );
    assert.ok(stage);
    await persistence.writeBatch([stage]);

    assert.equal(await recoverExpiredDataConnectionMaterializationVersions({
      persistence,
      namespace: "materialization-versions",
      tenant: tenantB,
      now: "2026-07-30T00:00:00.000Z"
    }), 0);
    assert.equal(await recoverExpiredDataConnectionMaterializationVersions({
      persistence,
      namespace: "materialization-versions",
      tenant: tenantA,
      now: "2026-07-30T00:00:00.000Z"
    }), 1);

    const events = await persistence.listEvents?.({
      namespace: "materialization-versions",
      ...tenantA,
      area: "data-connection",
      eventTypes: ["data_connection.materialization.aborted"],
      limit: 10
    });
    assert.equal(events?.[0]?.payload.phase, "aborted");
    assert.equal(events?.[0]?.payload.reason, "staging_expired");
    await assert.rejects(
      dataConnectionMaterializationRunsRequiringStage({
        persistence,
        namespace: "materialization-versions",
        tenant: tenantA,
        runs: [run]
      }),
      /finalized as aborted/
    );
  });

  it("does not reopen a committed idempotent materialization version", async () => {
    const persistence = createMemoryPlatformPersistence();
    const tenant = { organizationId: "org-a", spaceId: "space-a" };
    const run = stagedRun();
    const committed = dataConnectionMaterializationVersionEventOperation(
      "materialization-versions",
      tenant,
      run,
      "committed"
    );
    assert.ok(committed);
    await persistence.writeBatch([committed]);

    assert.deepEqual(await dataConnectionMaterializationRunsRequiringStage({
      persistence,
      namespace: "materialization-versions",
      tenant,
      runs: [run]
    }), []);
  });

  it("keeps the persistence receiver when reading recovery events", async () => {
    const persistence = createMemoryPlatformPersistence();
    const originalListEvents = persistence.listEvents!;
    persistence.listEvents = async function (query) {
      assert.equal(this, persistence);
      return originalListEvents(query);
    };

    assert.equal(await recoverExpiredDataConnectionMaterializationVersions({
      persistence,
      namespace: "materialization-versions-bound-receiver",
      now: "2026-07-30T00:00:00.000Z"
    }), 0);
  });

  it("recovers large expired inventories with cursor reads and bounded write transactions", async () => {
    const persistence = createMemoryPlatformPersistence();
    const tenant = { organizationId: "org-scale", spaceId: "space-scale" };
    const stages = Array.from({ length: 620 }, (_, index) => {
      const run = stagedRun();
      const scaledRun: DataConnectionSyncRunRecord = {
        ...run,
        runId: `run-scale-${index}`,
        materialization: {
          ...run.materialization!,
          transactionId: `transaction-scale-${index}`,
          versionId: `version-scale-${index}`
        }
      };
      const operation = dataConnectionMaterializationVersionEventOperation(
        "materialization-versions-scale",
        tenant,
        scaledRun,
        "staged"
      );
      assert.ok(operation);
      return operation;
    });
    await persistence.writeBatch(stages);

    const originalListEvents = persistence.listEvents!;
    const originalWriteBatch = persistence.writeBatch;
    const scanLimits: number[] = [];
    const writeBatchSizes: number[] = [];
    persistence.listEvents = async (query) => {
      scanLimits.push(query.limit ?? 0);
      return originalListEvents(query);
    };
    persistence.writeBatch = async (operations) => {
      writeBatchSizes.push(operations.length);
      return originalWriteBatch(operations);
    };

    assert.equal(await recoverExpiredDataConnectionMaterializationVersions({
      persistence,
      namespace: "materialization-versions-scale",
      tenant,
      now: "2026-07-30T00:00:00.000Z"
    }), 620);
    assert.ok(scanLimits.filter((limit) => limit === 500).length >= 2);
    assert.ok(scanLimits.every((limit) => limit <= 500));
    assert.ok(writeBatchSizes.length >= 7);
    assert.ok(writeBatchSizes.every((size) => size <= 100));
  });

  it("bounds audit reads and preserves candidate run order", async () => {
    const persistence = createMemoryPlatformPersistence();
    let active = 0;
    let peak = 0;
    persistence.listEvents = async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise<void>((resolve) => setTimeout(resolve, 4));
      active -= 1;
      return [];
    };
    const runs = Array.from({ length: 25 }, (_, index) => {
      const run = stagedRun();
      return {
        ...run,
        runId: `run-${index}`,
        materialization: {
          ...run.materialization!,
          transactionId: `transaction-${index}`,
          versionId: `version-${index}`
        }
      };
    });

    const requiringStage = await dataConnectionMaterializationRunsRequiringStage({
      persistence,
      namespace: "materialization-versions",
      runs
    });

    assert.equal(peak, 8);
    assert.deepEqual(requiringStage.map(({ runId }) => runId), runs.map(({ runId }) => runId));
  });
});

function stagedRun(): DataConnectionSyncRunRecord {
  const target = {
    kind: "dataset" as const,
    projectId: "project-one",
    resourceId: "orders",
    displayName: "Orders",
    path: "project-dataset://project-one/orders"
  };
  return {
    runId: "run-orders",
    projectId: "project-one",
    syncId: "sync-orders",
    syncName: "Orders",
    sourceId: "source-orders",
    sourceName: "Orders source",
    status: "completed",
    mode: "batch",
    target: "Orders",
    materializationTarget: target,
    materializationTargets: [target],
    materialization: {
      transactionId: "data-connection:materialization:run-orders",
      versionId: "data-connection:dataset-version:run-orders",
      phase: "committed",
      target,
      targets: [target],
      stagingExpiresAt: "2026-07-29T00:00:00.000Z",
      stagedAt: "2026-07-28T00:00:00.000Z",
      validatedAt: "2026-07-28T00:00:01.000Z",
      committedAt: "2026-07-28T00:00:01.000Z",
      diagnostics: []
    },
    dryRun: false,
    startedAt: "2026-07-28T00:00:00.000Z",
    finishedAt: "2026-07-28T00:00:01.000Z",
    detail: "completed",
    blockers: [],
    toolNames: []
  };
}
