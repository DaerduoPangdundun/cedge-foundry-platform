import assert from "node:assert/strict";
import test from "node:test";
import type {
  FoundryConfigDraftCreateRequest,
  FoundryConfigDraftRecord
} from "#shared/foundry-config";
import {
  createMarketplaceService
} from "../../core/runtime/control_plane_services.js";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";

test("creates a governed local store draft bound to the current project", async () => {
  let captured: FoundryConfigDraftCreateRequest | undefined;
  const service = createMarketplaceService("unused", {
    stores: [],
    products: []
  }, {}, undefined, {
    foundryConfig: {
      listPublishedDrafts: async () => [],
      createDraft: async (body: FoundryConfigDraftCreateRequest) => {
        captured = body;
        return { draft: draftFrom(body) };
      }
    } as unknown as PlatformFoundryConfigService
  });

  const response = await service.createStoreDraft!(
    {
      storeId: "operations-store",
      name: "Operations Store",
      description: "Governed operations products",
      tags: ["Operations"],
      createdBy: "store-owner"
    },
    { projectId: "store-project" }
  );

  assert.equal(response.store.projectId, "store-project");
  assert.equal(response.store.kind, "local");
  assert.deepEqual(captured?.payload, { marketplaceStore: response.store });
});

test("rejects invalid or duplicate store IDs before writing a draft", async () => {
  const service = createMarketplaceService("unused", {
    stores: [{
      storeId: "existing-store",
      projectId: "store-project",
      name: "Existing",
      description: "Existing",
      kind: "local",
      owner: "owner",
      tags: [],
      updatedAt: "2026-01-01T00:00:00.000Z"
    }],
    products: []
  }, {}, undefined, {
    foundryConfig: {
      listPublishedDrafts: async () => []
    } as unknown as PlatformFoundryConfigService
  });

  await assert.rejects(
    service.createStoreDraft!(
      {
        storeId: "existing-store",
        name: "Duplicate",
        description: "Duplicate",
        createdBy: "owner"
      },
      { projectId: "store-project" }
    ),
    /already exists/
  );
});

test("creates governed local store settings without mutating the published store", async () => {
  let captured: FoundryConfigDraftCreateRequest | undefined;
  const publishedStore = {
    storeId: "operations-store",
    projectId: "store-project",
    name: "Operations Store",
    description: "Operations",
    kind: "local" as const,
    owner: "owner",
    tags: [],
    updatedAt: "2026-01-01T00:00:00.000Z"
  };
  const service = createMarketplaceService("unused", {
    stores: [publishedStore],
    products: []
  }, {}, undefined, {
    foundryConfig: {
      listPublishedDrafts: async () => [],
      createDraft: async (body: FoundryConfigDraftCreateRequest) => {
        captured = body;
        return { draft: draftFrom(body) };
      }
    } as unknown as PlatformFoundryConfigService
  });

  const response = await service.createStoreSettingsDraft!(
    "operations-store",
    {
      requireApprovalForNewVersions: true,
      tagCategories: [{
        categoryId: "industry",
        name: "Industry",
        tags: [{ tagId: "maritime", name: "Maritime" }]
      }],
      createdBy: "owner"
    },
    { projectId: "store-project" }
  );

  assert.equal(response.store.requireApprovalForNewVersions, true);
  assert.deepEqual(response.store.tags, ["Maritime"]);
  assert.deepEqual(captured?.payload, { marketplaceStore: response.store });
  assert.equal(publishedStore.tags.length, 0);
});

function draftFrom(body: FoundryConfigDraftCreateRequest): FoundryConfigDraftRecord {
  return {
    draftId: "store-draft",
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
