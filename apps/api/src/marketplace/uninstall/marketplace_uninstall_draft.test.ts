import assert from "node:assert/strict";
import test from "node:test";
import type {
  FoundryConfigDraftRecord
} from "#shared/foundry-config";
import type {
  MarketplaceInstallation,
  MarketplaceLinkedProduct,
  MarketplaceProduct,
  MarketplaceProductVersion
} from "#shared/marketplace";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";
import {
  createMemoryPlatformPersistence
} from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";

test("creates a governed uninstall draft for one installed project product", async () => {
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([{
    kind: "marketplace-installation.upsert",
    namespace: "default",
    installation: installation("installed")
  }]);
  const service = createMarketplaceService("unused", {
    stores: [],
    products: []
  }, {}, persistence, {
    foundryConfig: {
      listPublishedDrafts: async () => [],
      getDraft: async (draftId: string) => ownedDraft(draftId)
    } as unknown as PlatformFoundryConfigService
  });

  const response = await service.createUninstallDraft!(
    "installation-one",
    {
      reason: "Replace the application",
      confirmation: "delete installation",
      createdBy: "project-owner"
    },
    { projectId: "project-one" },
    ontologyAuthorization("project-owner"),
    { actor: "project-owner" }
  );

  assert.equal(response.uninstall.status, "requested");
  assert.equal(response.job.status, "awaiting_authorization");
  assert.deepEqual(response.uninstall.generatedDraftIds, ["draft-owned"]);
  assert.deepEqual(response.uninstall.resources, [{
    kind: "ontology_object_type",
    resourceId: "OwnedObject",
    resourceName: "Owned object",
    sourceDraftId: "draft-owned",
    status: "pending"
  }]);
  assert.deepEqual(
    response.draft.payload.marketplaceUninstallRequest,
    response.uninstall
  );
  assert.equal(response.job.ontologyEditAuthorization?.principalId, "project-owner");
});

test("rejects uninstall drafts for failed installations", async () => {
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([{
    kind: "marketplace-installation.upsert",
    namespace: "default",
    installation: installation("failed")
  }]);
  const service = createMarketplaceService("unused", {
    stores: [],
    products: []
  }, {}, persistence, {
    foundryConfig: {
      listPublishedDrafts: async () => []
    } as unknown as PlatformFoundryConfigService
  });
  await assert.rejects(
    service.createUninstallDraft!(
      "installation-one",
      {
        reason: "Cleanup",
        confirmation: "delete installation",
        createdBy: "project-owner"
      },
      { projectId: "project-one" },
      undefined,
      { actor: "project-owner" }
    ),
    /Only an installed Marketplace product/
  );
});

test("rejects ontology uninstall drafts without server-verified edit capability", async () => {
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([{
    kind: "marketplace-installation.upsert",
    namespace: "default",
    installation: installation("installed")
  }]);
  const service = createMarketplaceService("unused", {
    stores: [],
    products: []
  }, {}, persistence, {
    foundryConfig: {
      listPublishedDrafts: async () => [],
      getDraft: async (draftId: string) => ownedDraft(draftId)
    } as unknown as PlatformFoundryConfigService
  });

  await assert.rejects(
    service.createUninstallDraft!(
      "installation-one",
      {
        reason: "Cleanup",
        confirmation: "delete installation",
        createdBy: "project-member"
      },
      { projectId: "project-one" },
      undefined,
      { actor: "project-member" }
    ),
    (error: unknown) => {
      assert.equal((error as { status?: number }).status, 403);
      return true;
    }
  );
});

test("allows explicit governed cleanup of a superseded singleton installation", async () => {
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([{
    kind: "marketplace-installation.upsert",
    namespace: "default",
    installation: {
      ...installation("superseded"),
      supersededByInstallationId: "installation-two",
      supersededAt: "2026-01-02T00:00:00.000Z"
    }
  }]);
  const service = createMarketplaceService("unused", {
    stores: [],
    products: []
  }, {}, persistence, {
    foundryConfig: {
      listPublishedDrafts: async () => [],
      getDraft: async (draftId: string) => ownedDraft(draftId)
    } as unknown as PlatformFoundryConfigService
  });

  const response = await service.createUninstallDraft!(
    "installation-one",
    {
      reason: "Remove the superseded version",
      confirmation: "delete installation",
      createdBy: "project-owner"
    },
    { projectId: "project-one" },
    ontologyAuthorization("project-owner"),
    { actor: "project-owner" }
  );

  assert.equal(response.uninstall.status, "requested");
  assert.equal(response.job.status, "awaiting_authorization");
});

test("blocks an uninstall draft when an installed downstream product depends on the target", async () => {
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([
    {
      kind: "marketplace-installation.upsert",
      namespace: "default",
      installation: installation("installed")
    },
    {
      kind: "marketplace-installation.upsert",
      namespace: "default",
      installation: {
        ...installation("installed"),
        installationId: "installation-downstream",
        productId: "downstream",
        productName: "Downstream",
        generatedDraftIds: []
      }
    }
  ]);
  const service = createMarketplaceService("unused", {
    stores: [store()],
    products: [
      product({ productId: "starter" }),
      product({
        productId: "downstream",
        name: "Downstream",
        linkedProducts: [dependencyLink()]
      })
    ]
  }, {}, persistence, {
    foundryConfig: {
      listPublishedDrafts: async () => [],
      getDraft: async (draftId: string) => ownedDraft(draftId)
    } as unknown as PlatformFoundryConfigService
  });

  await assert.rejects(
    service.createUninstallDraft!(
      "installation-one",
      {
        reason: "Replace the application",
        confirmation: "delete installation",
        createdBy: "project-owner"
      },
      { projectId: "project-one" },
      undefined,
      { actor: "project-owner" }
    ),
    /active downstream dependencies/
  );
});

test("resolves a historical product version for uninstall preview", async () => {
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([{
    kind: "marketplace-installation.upsert",
    namespace: "default",
    installation: {
      ...installation("installed"),
      version: "1.0.0",
      generatedDraftIds: []
    }
  }]);
  const historicalProduct = product({
    version: "1.0.0",
    runtimePlugin: {
      pluginId: "starter-runtime-v1",
      module: "@foundry/starter-runtime"
    }
  });
  const historicalVersion: MarketplaceProductVersion = {
    productId: "starter",
    version: "1.0.0",
    releaseChannel: "stable",
    status: "available",
    publishedAt: "2026-01-01T00:00:00.000Z",
    product: historicalProduct
  };
  const service = createMarketplaceService("unused", {
    stores: [store()],
    products: [product({ version: "2.0.0" })],
    productVersions: [historicalVersion]
  }, {}, persistence, {
    foundryConfig: {
      listPublishedDrafts: async () => [],
      getDraft: async (draftId: string) => ownedDraft(draftId)
    } as unknown as PlatformFoundryConfigService
  });

  const preview = await service.previewUninstall!(
    "installation-one",
    { projectId: "project-one" },
    { actor: "project-owner" }
  );

  assert.equal(
    preview.resources.find((resource) => resource.kind === "runtime_plugin")?.resourceId,
    "starter-runtime-v1"
  );
});

function ontologyAuthorization(principalId: string) {
  return {
    principalId,
    source: "verified_session" as const,
    capabilities: { edit: true, review: false, publish: false }
  };
}

function installation(
  status: MarketplaceInstallation["status"]
): MarketplaceInstallation {
  return {
    installationId: "installation-one",
    productId: "starter",
    productName: "Starter",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    status,
    installedAt: "2026-01-01T00:00:00.000Z",
    installedBy: "owner",
    inputValues: {},
    generatedDraftIds: ["draft-owned"]
  };
}

function ownedDraft(draftId: string): FoundryConfigDraftRecord {
  return {
    draftId,
    kind: "ontology_object_type",
    title: "Owned object",
    status: "published",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdBy: "owner",
    projectId: "project-one",
    payload: {
      id: "OwnedObject",
      label: "Owned object",
      marketplace: { installationId: "installation-one" }
    },
    notes: []
  };
}

function store() {
  return {
    storeId: "store-one",
    name: "Store one",
    description: "Test store",
    kind: "local" as const,
    owner: "owner",
    updatedAt: "2026-08-07T00:00:00.000Z",
    tags: []
  };
}

function dependencyLink(): MarketplaceLinkedProduct {
  return {
    source: "same_store",
    upstreamProductId: "starter",
    upstreamProductName: "Starter",
    upstreamStoreId: "store-one",
    versionRange: "^1.0.0",
    required: true,
    mappings: []
  };
}

function product(
  overrides: Partial<MarketplaceProduct> = {}
): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "store-one",
    name: "Starter",
    summary: "summary",
    description: "description",
    category: "test",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "box",
    tags: [],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
      media: [],
      documents: []
    },
    inputs: [],
    changelog: [],
    ...overrides
  };
}
