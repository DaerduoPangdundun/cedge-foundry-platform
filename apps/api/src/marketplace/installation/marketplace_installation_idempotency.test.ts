import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { MarketplaceCatalogSeed, MarketplaceInstallRequest } from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  installMarketplaceProduct,
  listMarketplaceInstallations
} from "../core/marketplace.js";

test("replays an identical installation request without creating another installation", async () => {
  await withInstallationFixture(async ({ appRoot, persistence }) => {
    const request = installRequest("same-install-request-0001");
    const first = await installMarketplaceProduct(
      appRoot, catalog(), request, {}, persistence, scope()
    );
    const replay = await installMarketplaceProduct(
      appRoot, catalog(), request, {}, persistence, scope()
    );

    assert.equal(replay.idempotencyReplay, true);
    assert.equal(replay.installation.installationId, first.installation.installationId);
    assert.equal(replay.installation.requestFingerprint, first.installation.requestFingerprint);
    assert.equal((await listMarketplaceInstallations(
      appRoot, {}, persistence, scope()
    )).length, 1);
  });
});

test("rejects reuse of an installation idempotency key for different inputs", async () => {
  await withInstallationFixture(async ({ appRoot, persistence }) => {
    const request = installRequest("conflicting-install-request-0001");
    await installMarketplaceProduct(appRoot, catalog(), request, {}, persistence, scope());

    await assert.rejects(
      installMarketplaceProduct(
        appRoot,
        catalog(),
        { ...request, inputValues: { region: "changed" } },
        {},
        persistence,
        scope()
      ),
      /idempotencyKey was already used for a different request/
    );
  });
});

test("serializes concurrent singleton installs across different request keys", async () => {
  await withInstallationFixture(async ({ appRoot, persistence }) => {
    const results = await Promise.allSettled([
      installMarketplaceProduct(
        appRoot, catalog(), installRequest("singleton-concurrent-request-0001"), {}, persistence, scope()
      ),
      installMarketplaceProduct(
        appRoot, catalog(), installRequest("singleton-concurrent-request-0002"), {}, persistence, scope()
      )
    ]);

    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    const rejected = results.find((result) => result.status === "rejected");
    assert.match(String(rejected && rejected.status === "rejected" ? rejected.reason : ""), /already installed/);
    assert.equal((await listMarketplaceInstallations(
      appRoot, {}, persistence, scope()
    )).length, 1);
  });
});

function installRequest(idempotencyKey: string): MarketplaceInstallRequest {
  return {
    idempotencyKey,
    productId: "starter",
    version: "1.0.0",
    installationMode: "singleton",
    projectId: "project-one",
    projectName: "Project one",
    installedBy: "installer",
    activationMode: "draft_only",
    inputValues: { region: "default" }
  };
}

function scope() {
  return { projectId: "project-one" };
}

function catalog(): MarketplaceCatalogSeed {
  return {
    stores: [{
      storeId: "local",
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
      installationMode: "singleton",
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

async function withInstallationFixture(
  run: (fixture: {
    appRoot: string;
    persistence: ReturnType<typeof createMemoryPlatformPersistence>;
  }) => Promise<void>
) {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-idempotency-"));
  const persistence = createMemoryPlatformPersistence();
  try {
    await run({ appRoot, persistence });
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
}
