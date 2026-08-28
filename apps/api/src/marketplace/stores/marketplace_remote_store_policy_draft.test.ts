import assert from "node:assert/strict";
import test from "node:test";
import type {
  FoundryConfigDraftCreateRequest,
  FoundryConfigDraftRecord
} from "#shared/foundry-config";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";

test("creates an organization-scoped policy only for provider remote stores", async () => {
  let captured: FoundryConfigDraftCreateRequest | undefined;
  const service = createMarketplaceService("unused", {
    stores: [{
      storeId: "remote-store",
      name: "Remote Store",
      description: "Remote",
      kind: "remote",
      owner: "Platform",
      tags: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
      remote: {
        provider: "Platform",
        sourceEnrollment: "provider",
        syncStatus: "ready"
      }
    }],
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

  const response = await service.createRemoteStorePolicyDraft!(
    "remote-store",
    {
      enabled: false,
      allowedGroupIds: ["group-one", "group-one", "group-two"],
      createdBy: "platform-admin"
    },
    { organizationId: "organization-one" }
  );

  assert.equal(response.policy.enabled, false);
  assert.deepEqual(response.policy.allowedGroupIds, ["group-one", "group-two"]);
  assert.equal(captured?.projectId, undefined);
  assert.deepEqual(captured?.payload, {
    marketplaceRemoteStorePolicy: response.policy
  });
});

function draftFrom(body: FoundryConfigDraftCreateRequest): FoundryConfigDraftRecord {
  return {
    draftId: "remote-policy-draft",
    kind: "workspace",
    title: body.title ?? "",
    status: "draft",
    createdAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z",
    createdBy: body.createdBy ?? "",
    payload: body.payload as Record<string, unknown>,
    notes: body.notes ?? []
  };
}
