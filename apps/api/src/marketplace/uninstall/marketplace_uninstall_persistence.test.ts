import assert from "node:assert/strict";
import test from "node:test";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  getMarketplaceUninstallJob,
  listActiveMarketplaceUninstallJobs,
  writeMarketplaceUninstallJob
} from "./marketplace_uninstall_persistence.js";

test("persists active Marketplace uninstall jobs in the execution kernel", async () => {
  const persistence = createMemoryPlatformPersistence();
  const tenant = { organizationId: "org-one", spaceId: "space-one" };
  const job = {
    uninstallId: "marketplace-uninstall-one",
    installationId: "installation-one",
    projectId: "project-one",
    status: "awaiting_authorization" as const,
    attempt: 2,
    authorizationDraftId: "authorization-draft",
    cleanupDraftIds: [],
    resources: [],
    requestedAt: "2026-07-30T00:00:00.000Z",
    requestedBy: "owner",
    updatedAt: "2026-07-30T00:00:00.000Z"
  };

  await writeMarketplaceUninstallJob(persistence, "runtime", job, tenant);

  const execution = (await persistence.executions!.listExecutions({
    namespace: "runtime",
    kindId: "marketplace.uninstall-command",
    ...tenant
  })).executions[0];
  assert.equal(execution?.currentAttempt, 2);
  assert.equal(execution?.maxAttempts, 10);
  assert.deepEqual(
    await getMarketplaceUninstallJob(
      persistence, "runtime", job.uninstallId, tenant
    ),
    job
  );
  assert.deepEqual(
    await listActiveMarketplaceUninstallJobs(
      persistence, "runtime", tenant, 10
    ),
    [job]
  );
});

test("recovers active uninstall jobs when terminal history is newer", async () => {
  const persistence = createMemoryPlatformPersistence();
  const tenant = { organizationId: "org-one", spaceId: "space-one" };
  const base = {
    installationId: "installation-one",
    projectId: "project-one",
    attempt: 1,
    authorizationDraftId: "authorization-draft",
    cleanupDraftIds: [] as string[],
    resources: [] as never[],
    requestedAt: "2026-07-30T00:00:00.000Z",
    requestedBy: "owner"
  };
  const completed = {
    ...base,
    uninstallId: "uninstall-completed",
    status: "completed" as const,
    updatedAt: "2026-07-30T00:00:02.000Z"
  };
  const active = {
    ...base,
    uninstallId: "uninstall-active",
    status: "awaiting_authorization" as const,
    updatedAt: "2026-07-30T00:00:01.000Z"
  };

  await writeMarketplaceUninstallJob(persistence, "runtime", completed, tenant);
  await writeMarketplaceUninstallJob(persistence, "runtime", active, tenant);

  assert.deepEqual(
    (await listActiveMarketplaceUninstallJobs(persistence, "runtime", tenant, 1))
      .map((job) => job.uninstallId),
    ["uninstall-active"]
  );
});
