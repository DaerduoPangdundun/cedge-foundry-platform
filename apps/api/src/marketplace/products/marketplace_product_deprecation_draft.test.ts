import assert from "node:assert/strict";
import test from "node:test";
import type {
  FoundryConfigDraftCreateRequest,
  FoundryConfigDraftRecord
} from "#shared/foundry-config";
import type { MarketplaceCatalogSeed, MarketplaceProduct } from "#shared/marketplace";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";

test("creates a governed deprecation draft in the owning local store project", async () => {
  let captured: FoundryConfigDraftCreateRequest | undefined;
  const service = createMarketplaceService("unused", catalog("local"), {}, undefined, {
    foundryConfig: {
      listPublishedDrafts: async () => [],
      createDraft: async (body: FoundryConfigDraftCreateRequest) => {
        captured = body;
        return { draft: draftFrom(body) };
      }
    } as unknown as PlatformFoundryConfigService
  });

  const response = await service.createProductDeprecationDraft!(
    "starter",
    {
      reason: "Superseded",
      replacementProductId: "replacement",
      createdBy: "store-owner"
    },
    { projectId: "store-project" }
  );

  assert.equal(response.policy.status, "deprecated");
  assert.equal(response.policy.replacementProductId, "replacement");
  assert.deepEqual(captured?.payload, {
    marketplaceProductLifecyclePolicy: response.policy
  });
});

test("rejects local deprecation of a remote product", async () => {
  const service = createMarketplaceService("unused", catalog("remote"), {}, undefined, {
    foundryConfig: {
      listPublishedDrafts: async () => []
    } as unknown as PlatformFoundryConfigService
  });
  await assert.rejects(
    service.createProductDeprecationDraft!(
      "starter",
      { reason: "Superseded", createdBy: "owner" },
      { projectId: "store-project" }
    ),
    /Remote Marketplace products cannot be deprecated locally/
  );
});

function catalog(kind: "local" | "remote"): MarketplaceCatalogSeed {
  return {
    stores: [{
      storeId: "store",
      projectId: kind === "local" ? "store-project" : undefined,
      name: "Store",
      description: "Store",
      kind,
      owner: "owner",
      tags: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
      ...(kind === "remote"
        ? { remote: { provider: "Platform", syncStatus: "ready" as const } }
        : {})
    }],
    products: [product("starter"), product("replacement")]
  };
}

function product(productId: string): MarketplaceProduct {
  return {
    productId,
    storeId: "store",
    name: productId,
    summary: productId,
    description: productId,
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

function draftFrom(body: FoundryConfigDraftCreateRequest): FoundryConfigDraftRecord {
  return {
    draftId: "deprecation-draft",
    kind: "workspace",
    title: body.title ?? "",
    status: "draft",
    createdAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z",
    createdBy: body.createdBy ?? "",
    projectId: body.projectId,
    payload: body.payload as Record<string, unknown>,
    notes: []
  };
}
