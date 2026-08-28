import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallRequest
} from "#shared/marketplace";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  persistenceNamespace
} from "../../core/persistence/platform_persistence_helpers.js";
import {
  getMarketplaceInstallationCommand,
  writeMarketplaceInstallationCommand
} from "./marketplace_installation_command_persistence.js";
import { marketplaceTestProjectAccess } from "../core/marketplace_project_access.test_support.js";

test("resumes a durable standalone installation command after runtime restart", async () => {
  const persistence = createMemoryPlatformPersistence();
  const firstRuntime = createMarketplaceService(
    "unused", catalog(), {}, persistence
  );
  const request = installRequest();
  const installed = await firstRuntime.install(request, {
    projectId: "project-one"
  }, marketplaceTestProjectAccess());
  const command = await getMarketplaceInstallationCommand(
    persistence,
    persistenceNamespace(),
    installed.installation.installationId,
    {}
  );
  assert.ok(command);
  await writeMarketplaceInstallationCommand(
    persistence,
    persistenceNamespace(),
    {
      ...command,
      status: "running",
      updatedAt: "2026-07-30T00:01:00.000Z"
    },
    {}
  );

  const restartedRuntime = createMarketplaceService(
    "unused", catalog(), {}, persistence
  );
  const results = await restartedRuntime.resumeInstallations!({}, 10);

  assert.equal(results.length, 1);
  assert.equal(results[0]?.idempotencyReplay, true);
  assert.equal(
    (await getMarketplaceInstallationCommand(
      persistence,
      persistenceNamespace(),
      installed.installation.installationId,
      {}
    ))?.status,
    "awaiting_review"
  );
});

function installRequest(): MarketplaceInstallRequest {
  return {
    idempotencyKey: "standalone-scheduler-recovery-0001",
    productId: "starter",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    installedBy: "installer"
  };
}

function catalog(): MarketplaceCatalogSeed {
  return {
    stores: [{
      storeId: "local",
      projectId: "project-one",
      name: "Local",
      description: "Local",
      kind: "local",
      owner: "owner",
      tags: [],
      updatedAt: "2026-01-01T00:00:00.000Z"
    }],
    products: [{
      productId: "starter",
      storeId: "local",
      name: "Starter",
      summary: "Starter",
      description: "Starter",
      category: "Applications",
      version: "1.0.0",
      releaseChannel: "stable",
      icon: "applications",
      tags: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
      builder: "Platform",
      content: {
        ontologyObjects: [],
        actionTypes: [],
        toolboxes: [],
        scenarios: [],
        codeTemplates: [],
        dataSources: []
      },
      inputs: [],
      changelog: []
    }]
  };
}
