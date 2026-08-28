import assert from "node:assert/strict";
import test from "node:test";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  getMarketplaceInstallationCommand,
  listRunningMarketplaceInstallationCommands,
  writeMarketplaceInstallationCommand
} from "./marketplace_installation_command_persistence.js";

test("persists tenant-scoped standalone installation commands for recovery", async () => {
  const persistence = createMemoryPlatformPersistence();
  const tenant = { organizationId: "org-one", spaceId: "space-one" };
  const command = {
    schemaVersion: "marketplace-installation-command/v1" as const,
    installationId: "installation-one",
    idempotencyKey: "install-command-key-0001",
    requestFingerprint: "fingerprint-one",
    request: {
      idempotencyKey: "install-command-key-0001",
      productId: "product-one",
      projectId: "project-one",
      installedBy: "installer"
    },
    status: "running" as const,
    startedAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z"
  };

  await writeMarketplaceInstallationCommand(
    persistence, "runtime", command, tenant
  );

  assert.equal((await persistence.executions!.listExecutions({
    namespace: "runtime",
    kindId: "marketplace.installation-command",
    ...tenant
  })).executions.length, 1);
  assert.deepEqual(
    await getMarketplaceInstallationCommand(
      persistence, "runtime", command.installationId, tenant
    ),
    command
  );
  assert.deepEqual(
    await listRunningMarketplaceInstallationCommands(
      persistence, "runtime", tenant, 10
    ),
    [command]
  );
  assert.equal(
    await getMarketplaceInstallationCommand(
      persistence,
      "runtime",
      command.installationId,
      { organizationId: "org-two", spaceId: "space-one" }
    ),
    null
  );
});

test("recovers running installation commands even when newer terminal commands fill the page", async () => {
  const persistence = createMemoryPlatformPersistence();
  const tenant = { organizationId: "org-one", spaceId: "space-one" };
  const terminal = {
    schemaVersion: "marketplace-installation-command/v1" as const,
    installationId: "installation-terminal",
    idempotencyKey: "install-command-terminal",
    requestFingerprint: "fingerprint-terminal",
    request: {
      idempotencyKey: "install-command-terminal",
      productId: "product-one",
      projectId: "project-one",
      installedBy: "installer"
    },
    status: "failed" as const,
    startedAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:02.000Z"
  };
  const running = {
    ...terminal,
    installationId: "installation-running",
    idempotencyKey: "install-command-running",
    requestFingerprint: "fingerprint-running",
    request: { ...terminal.request, idempotencyKey: "install-command-running" },
    status: "running" as const,
    updatedAt: "2026-07-30T00:00:01.000Z"
  };

  await writeMarketplaceInstallationCommand(persistence, "runtime", terminal, tenant);
  await writeMarketplaceInstallationCommand(persistence, "runtime", running, tenant);

  assert.deepEqual(
    (await listRunningMarketplaceInstallationCommands(persistence, "runtime", tenant, 1))
      .map((command) => command.installationId),
    ["installation-running"]
  );
});
