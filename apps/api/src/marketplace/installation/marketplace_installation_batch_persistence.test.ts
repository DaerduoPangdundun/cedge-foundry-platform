import assert from "node:assert/strict";
import test from "node:test";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  getMarketplaceInstallationBatchCommand,
  listRunningMarketplaceInstallationBatchCommands,
  writeMarketplaceInstallationBatchCommand
} from "./marketplace_installation_batch_persistence.js";

test("persists and resumes tenant-scoped Marketplace batch commands", async () => {
  const persistence = createMemoryPlatformPersistence();
  const tenant = { organizationId: "org-one", spaceId: "space-one" };
  const command = {
    schemaVersion: "marketplace-installation-batch-command/v1" as const,
    batchId: "batch-one",
    idempotencyKey: "batch-command-key-0001",
    requestFingerprint: "fingerprint-one",
    request: {
      idempotencyKey: "batch-command-key-0001",
      projectId: "project-one",
      projectName: "Project one",
      items: [{ productId: "product-one", installedBy: "installer" }]
    },
    status: "running" as const,
    startedAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z",
    completedProductIds: []
  };

  await writeMarketplaceInstallationBatchCommand(
    persistence, "runtime", command, tenant
  );

  assert.equal((await persistence.executions!.listExecutions({
    namespace: "runtime",
    kindId: "marketplace.installation-batch-command",
    ...tenant
  })).executions.length, 1);
  assert.deepEqual(
    await getMarketplaceInstallationBatchCommand(
      persistence, "runtime", command.batchId, tenant
    ),
    command
  );
  assert.deepEqual(
    await listRunningMarketplaceInstallationBatchCommands(
      persistence, "runtime", tenant, 10
    ),
    [command]
  );
  assert.equal(
    await getMarketplaceInstallationBatchCommand(
      persistence,
      "runtime",
      command.batchId,
      { organizationId: "org-two", spaceId: "space-one" }
    ),
    null
  );
});

test("recovers planned or running batches without being hidden by completed batches", async () => {
  const persistence = createMemoryPlatformPersistence();
  const tenant = { organizationId: "org-one", spaceId: "space-one" };
  const base = {
    schemaVersion: "marketplace-installation-batch-command/v1" as const,
    batchId: "batch-base",
    idempotencyKey: "batch-base-key",
    requestFingerprint: "fingerprint-base",
    request: {
      idempotencyKey: "batch-base-key",
      projectId: "project-one",
      projectName: "Project one",
      items: [{ productId: "product-one", installedBy: "installer" }]
    },
    startedAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z",
    completedProductIds: [] as string[]
  };
  const completed = { ...base, batchId: "batch-completed", status: "completed" as const, updatedAt: "2026-07-30T00:00:02.000Z" };
  const planned = { ...base, batchId: "batch-planned", idempotencyKey: "batch-planned-key", status: "planned" as const, updatedAt: "2026-07-30T00:00:01.000Z" };

  await writeMarketplaceInstallationBatchCommand(persistence, "runtime", completed, tenant);
  await writeMarketplaceInstallationBatchCommand(persistence, "runtime", planned, tenant);

  assert.deepEqual(
    (await listRunningMarketplaceInstallationBatchCommands(persistence, "runtime", tenant, 1))
      .map((command) => command.batchId),
    ["batch-planned"]
  );
});
