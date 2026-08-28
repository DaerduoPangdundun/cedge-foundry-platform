import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftCreateRequest } from "#shared/foundry-config";
import type { MarketplaceCatalogSeed, MarketplaceProduct } from "#shared/marketplace";
import {
  createMarketplaceService
} from "../../core/runtime/control_plane_services.js";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";

test("creates a governed recall draft in the owning local store project", async () => {
  let captured: FoundryConfigDraftCreateRequest | undefined;
  const service = createMarketplaceService("unused", catalog("local"), {}, undefined, {
    foundryConfig: {
      listPublishedDrafts: async () => [],
      createDraft: async (body: FoundryConfigDraftCreateRequest) => {
        captured = body;
        return {
          draft: {
            draftId: "recall-draft",
            kind: "workspace",
            title: body.title ?? "",
            status: "draft",
            createdAt: "2026-07-30T00:00:00.000Z",
            updatedAt: "2026-07-30T00:00:00.000Z",
            createdBy: body.createdBy ?? "",
            projectId: body.projectId,
            payload: body.payload as Record<string, unknown>,
            notes: body.notes ?? []
          }
        };
      }
    } as unknown as PlatformFoundryConfigService
  });

  const response = await service.createVersionRecallDraft!(
    "starter",
    "1.0.0",
    { reason: "Critical defect", createdBy: "release-manager" },
    { projectId: "store-project" }
  );

  assert.equal(response.draft.draftId, "recall-draft");
  assert.equal(response.policy.status, "recalled");
  assert.deepEqual(captured?.payload, {
    marketplaceProductVersionPolicy: response.policy
  });
});

test("rejects recall requests for remote stores", async () => {
  const service = createMarketplaceService("unused", catalog("remote"), {}, undefined, {
    foundryConfig: {
      listPublishedDrafts: async () => []
    } as unknown as PlatformFoundryConfigService
  });

  await assert.rejects(
    service.createVersionRecallDraft!(
      "starter",
      "1.0.0",
      { reason: "Critical defect", createdBy: "release-manager" },
      { projectId: "store-project" }
    ),
    /Remote Marketplace product versions cannot be recalled/
  );
});

function catalog(kind: "local" | "remote"): MarketplaceCatalogSeed {
  return {
    stores: [{
      storeId: "store",
      projectId: "store-project",
      name: "Store",
      description: "Store",
      kind,
      owner: "owner",
      tags: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
      ...(kind === "remote"
        ? {
            remote: {
              provider: "provider",
              syncStatus: "ready" as const,
              lastSyncedAt: "2026-01-01T00:00:00.000Z"
            }
          }
        : {})
    }],
    products: [product()]
  };
}

function product(): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "store",
    name: "Starter",
    summary: "Starter",
    description: "Starter",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "release",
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
