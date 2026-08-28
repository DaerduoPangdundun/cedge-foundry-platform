import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  FoundryConfigDraftCreateRequest,
  FoundryConfigDraftRecord
} from "#shared/foundry-config";
import type {
  MarketplaceAutoUpgradePolicy,
  MarketplaceInstallation,
  MarketplaceProduct,
  MarketplaceProductVersion
} from "#shared/marketplace";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";
import type { MarketplaceInstallationPageOptions } from "../../platform/experience_persistence.js";

test("creates a disabled-by-default governed auto-upgrade policy draft", async () => {
  let captured: FoundryConfigDraftCreateRequest | undefined;
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([{
    kind: "marketplace-installation.upsert",
    namespace: "default",
    installation: installedProduct()
  }]);
  const service = createMarketplaceService("unused", {
    stores: [localStore()],
    products: [product()]
  }, {}, persistence, {
    foundryConfig: {
      listPublishedDrafts: async () => [],
      createDraft: async (body: FoundryConfigDraftCreateRequest) => {
        captured = body;
        return { draft: draftFrom(body) };
      }
    } as unknown as PlatformFoundryConfigService
  });

  const response = await service.createAutoUpgradePolicyDraft!(
    "starter",
    {
      installationId: "installation-one",
      releaseChannel: "release",
      maintenanceWindow: {
        mode: "scheduled",
        day: "sunday",
        startTime: "01:00",
        endTime: "03:00",
        timeZone: "Asia/Shanghai"
      },
      createdBy: "project-owner"
    },
    { projectId: "project-one" }
  );

  assert.equal(response.policy.enabled, false);
  assert.equal(response.policy.projectId, "project-one");
  assert.equal(response.policy.installationId, "installation-one");
  assert.equal(response.policy.releaseChannel, "release");
  assert.equal(response.policy.maintenanceWindow.mode, "scheduled");
  assert.deepEqual(captured?.payload, {
    marketplaceAutoUpgradePolicy: response.policy
  });
});

test("creates an official always-open automatic upgrade policy", async () => {
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([{
    kind: "marketplace-installation.upsert",
    namespace: "default",
    installation: installedProduct()
  }]);
  const service = createMarketplaceService("unused", {
    stores: [localStore()],
    products: [product()]
  }, {}, persistence, {
    foundryConfig: {
      listPublishedDrafts: async () => [],
      createDraft: async (body: FoundryConfigDraftCreateRequest) => ({
        draft: draftFrom(body)
      })
    } as unknown as PlatformFoundryConfigService
  });

  const response = await service.createAutoUpgradePolicyDraft!(
    "starter",
    {
      installationId: "installation-one",
      enabled: true,
      releaseChannel: "stable",
      maintenanceWindow: { mode: "always_open" },
      createdBy: "project-owner"
    },
    { projectId: "project-one" }
  );

  assert.deepEqual(response.policy.maintenanceWindow, { mode: "always_open" });
});

test("rejects automatic upgrades when the product is not installed", async () => {
  const service = createMarketplaceService("unused", {
    stores: [localStore()],
    products: [product()]
  }, {}, createMemoryPlatformPersistence(), {
    foundryConfig: {
      listPublishedDrafts: async () => []
    } as unknown as PlatformFoundryConfigService
  });
  await assert.rejects(
    service.createAutoUpgradePolicyDraft!(
      "starter",
      {
        installationId: "installation-one",
        enabled: true,
        releaseChannel: "stable",
        createdBy: "owner"
      },
      { projectId: "project-one" }
    ),
    /requires the selected installed product/
  );
});

test("executes a published auto-upgrade through the normal installation command path", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-auto-upgrade-"));
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([{
    kind: "marketplace-installation.upsert",
    namespace: "default",
    installation: installedProduct()
  }]);
  const upgradedProduct = { ...product(), version: "2.0.0", updatedAt: "2026-08-02T00:00:00.000Z" };
  const published: FoundryConfigDraftRecord[] = [
    publishedDraft("product-v2", {
      marketplaceProduct: upgradedProduct
    }, "2026-08-02T00:00:00.000Z"),
    publishedDraft("auto-upgrade-policy", {
      marketplaceAutoUpgradePolicy: {
        productId: "starter",
        projectId: "project-one",
        enabled: true,
        releaseChannel: "stable",
        maintenanceWindow: {
          day: "sunday",
          startTime: "02:00",
          endTime: "04:00",
          timeZone: "UTC"
        },
        requestedAt: "2026-08-02T00:00:00.000Z",
        requestedBy: "owner"
      }
    }, "2026-08-02T01:00:00.000Z")
  ];
  try {
    const service = createMarketplaceService("unused", {
      stores: [localStore()],
      products: [product()]
    }, {}, persistence, {
      foundryConfig: {
        listPublishedDrafts: async () => published
      } as unknown as PlatformFoundryConfigService
    });

    const firstRun = await service.runAutoUpgrades!(
      { projectId: "project-one" },
      10,
      "runtime:auto-upgrader",
      new Date("2026-08-09T02:30:00.000Z")
    );
    assert.equal(firstRun.failed.length, 0);
    assert.equal(firstRun.started.length, 1);
    assert.equal(firstRun.started[0]?.installation.version, "2.0.0");
    assert.equal(firstRun.started[0]?.installation.transition?.operation, "upgrade");

    const secondRun = await service.runAutoUpgrades!(
      { projectId: "project-one" },
      10,
      "runtime:auto-upgrader",
      new Date("2026-08-09T02:45:00.000Z")
    );
    assert.deepEqual(secondRun, {
      started: [],
      failed: [],
      manualActionRequired: []
    });
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("executes an always-open automatic upgrade outside scheduled maintenance time", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-always-open-upgrade-"));
  const persistence = createMemoryPlatformPersistence();
  const source = installedProduct();
  await persistence.writeBatch([{
    kind: "marketplace-installation.upsert",
    namespace: "default",
    installation: source
  }]);
  const upgradedProduct = {
    ...product(),
    version: "2.0.0",
    updatedAt: "2026-08-02T00:00:00.000Z"
  };
  const service = createMarketplaceService(appRoot, {
    stores: [localStore()],
    products: [product(), upgradedProduct],
    productVersions: [{
      productId: upgradedProduct.productId,
      version: upgradedProduct.version,
      releaseChannel: upgradedProduct.releaseChannel,
      status: "available",
      publishedAt: upgradedProduct.updatedAt,
      product: upgradedProduct
    }],
    autoUpgradePolicies: [{
      productId: "starter",
      projectId: "project-one",
      enabled: true,
      releaseChannel: "stable",
      maintenanceWindow: { mode: "always_open" },
      requestedAt: "2026-08-01T00:00:00.000Z",
      requestedBy: "owner"
    }]
  }, {}, persistence);

  try {
    const result = await service.runAutoUpgrades!(
      { projectId: "project-one" },
      10,
      "runtime:auto-upgrader",
      new Date("2026-08-12T11:47:00.000Z")
    );
    assert.equal(result.started.length, 1);
    assert.equal(result.started[0]?.installation.transition?.operation, "upgrade");
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("stages automatic upgrades for manual action when a new mandatory input is unmapped", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-manual-auto-upgrade-"));
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([{
    kind: "marketplace-installation.upsert",
    namespace: "default",
    installation: installedProduct()
  }]);
  const upgradedProduct: MarketplaceProduct = {
    ...product(),
    version: "2.0.0",
    updatedAt: "2026-08-02T00:00:00.000Z",
    inputs: [{
      id: "mandatory-target",
      label: "Mandatory target",
      type: "string",
      required: true
    }]
  };
  const service = createMarketplaceService(appRoot, {
    stores: [localStore()],
    products: [product(), upgradedProduct],
    productVersions: [{
      productId: upgradedProduct.productId,
      version: upgradedProduct.version,
      releaseChannel: upgradedProduct.releaseChannel,
      status: "available",
      publishedAt: upgradedProduct.updatedAt,
      product: upgradedProduct
    }],
    autoUpgradePolicies: [{
      productId: "starter",
      projectId: "project-one",
      enabled: true,
      releaseChannel: "stable",
      maintenanceWindow: { mode: "always_open" },
      requestedAt: "2026-08-01T00:00:00.000Z",
      requestedBy: "owner"
    }]
  }, {}, persistence);

  try {
    const result = await service.runAutoUpgrades!(
      { projectId: "project-one" },
      10,
      "runtime:auto-upgrader",
      new Date("2026-08-12T11:47:00.000Z")
    );
    assert.equal(result.started.length, 0);
    assert.equal(result.failed.length, 0);
    assert.equal(result.manualActionRequired.length, 1);
    assert.match(result.manualActionRequired[0]?.reason ?? "", /missing required input/u);
    assert.equal((await service.installations({ projectId: "project-one" })).length, 1);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

test("executes a seeded auto-upgrade policy and product version", async () => {
  const appRoot = await mkdtemp(join(tmpdir(), "marketplace-seeded-auto-upgrade-"));
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([{
    kind: "marketplace-installation.upsert",
    namespace: "default",
    installation: installedProduct()
  }]);
  const upgradedProduct = {
    ...product(),
    version: "2.0.0",
    updatedAt: "2026-08-02T00:00:00.000Z"
  };
  const seededPolicy: MarketplaceAutoUpgradePolicy = {
    productId: "starter",
    projectId: "project-one",
    enabled: true,
    releaseChannel: "stable",
    maintenanceWindow: {
      day: "sunday",
      startTime: "02:00",
      endTime: "04:00",
      timeZone: "UTC"
    },
    requestedAt: "2026-08-02T00:00:00.000Z",
    requestedBy: "owner"
  };
  const seededVersion: MarketplaceProductVersion = {
    productId: upgradedProduct.productId,
    version: upgradedProduct.version,
    releaseChannel: upgradedProduct.releaseChannel,
    status: "available",
    publishedAt: upgradedProduct.updatedAt,
    product: upgradedProduct
  };
  try {
    const experience = persistence.experience;
    assert.ok(experience);
    const originalPage = experience.listMarketplaceInstallationsPage.bind(experience);
    const pageOptions: MarketplaceInstallationPageOptions[] = [];
    experience.listMarketplaceInstallationsPage = async (namespace, options = {}) => {
      pageOptions.push(options);
      return originalPage(namespace, options);
    };
    try {
      const service = createMarketplaceService("unused", {
        stores: [localStore()],
        products: [product()],
        productVersions: [seededVersion],
        autoUpgradePolicies: [seededPolicy]
      }, {}, persistence, {
        foundryConfig: {
          listPublishedDrafts: async () => []
        } as unknown as PlatformFoundryConfigService
      });

      const result = await service.runAutoUpgrades!(
        { projectId: "project-one" },
        10,
        "runtime:seeded-auto-upgrader",
        new Date("2026-08-09T02:30:00.000Z")
      );

      assert.equal(result.failed.length, 0);
      assert.equal(result.started.length, 1);
      assert.equal(result.started[0]?.installation.version, "2.0.0");
      assert.equal(pageOptions[0]?.projectId, "project-one");
      assert.equal(pageOptions[0]?.productId, "starter");
      assert.deepEqual(pageOptions[0]?.statuses, ["installing", "installed", "uninstalling", "failed"]);
      assert.equal(pageOptions[0]?.limit, 500);
    } finally {
      experience.listMarketplaceInstallationsPage = originalPage;
    }
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
});

function installedProduct(): MarketplaceInstallation {
  return {
    installationId: "installation-one",
    productId: "starter",
    productName: "Starter",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-01-01T00:00:00.000Z",
    installedBy: "owner",
    inputValues: {},
    generatedDraftIds: []
  };
}

function product(): MarketplaceProduct {
  return {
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
  };
}

function localStore() {
  return {
    storeId: "local",
    projectId: "store-project",
    name: "Local store",
    description: "Local store",
    kind: "local" as const,
    owner: "owner",
    tags: [],
    updatedAt: "2026-01-01T00:00:00.000Z"
  };
}

function draftFrom(body: FoundryConfigDraftCreateRequest): FoundryConfigDraftRecord {
  return {
    draftId: "auto-upgrade-draft",
    kind: "workspace",
    title: body.title ?? "",
    status: "draft",
    createdAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z",
    createdBy: body.createdBy ?? "",
    projectId: body.projectId,
    payload: body.payload as Record<string, unknown>,
    notes: body.notes ?? []
  };
}

function publishedDraft(
  draftId: string,
  payload: Record<string, unknown>,
  publishedAt: string
): FoundryConfigDraftRecord {
  return {
    draftId,
    kind: "workspace",
    title: draftId,
    status: "published",
    createdAt: publishedAt,
    updatedAt: publishedAt,
    publishedAt,
    publishedBy: "owner",
    createdBy: "owner",
    projectId: "project-one",
    payload,
    notes: []
  };
}
