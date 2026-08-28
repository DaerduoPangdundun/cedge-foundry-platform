import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import { createMarketplaceService } from "../../core/runtime/control_plane_services.js";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";

test("admin governance lists disabled and unhealthy remote stores", async () => {
  const published: FoundryConfigDraftRecord = {
    draftId: "remote-policy",
    kind: "workspace",
    title: "Remote policy",
    status: "published",
    createdAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z",
    publishedAt: "2026-07-30T00:00:00.000Z",
    createdBy: "platform-admin",
    payload: {
      marketplaceRemoteStorePolicy: {
        storeId: "remote-disabled",
        enabled: false,
        allowedGroupIds: ["group-operators"],
        organizationId: "organization-one",
        updatedAt: "2026-07-30T00:00:00.000Z",
        updatedBy: "platform-admin"
      }
    },
    notes: []
  };
  const service = createMarketplaceService("unused", {
    stores: [
      remoteStore("remote-disabled", "ready"),
      remoteStore("remote-failed", "failed"),
      {
        storeId: "local-store",
        name: "Local",
        description: "Local",
        kind: "local",
        owner: "owner",
        tags: [],
        updatedAt: "2026-01-01T00:00:00.000Z"
      }
    ],
    products: [{
      productId: "remote-product",
      storeId: "remote-disabled",
      name: "Remote product",
      summary: "Remote",
      description: "Remote",
      version: "1.0.0",
      releaseChannel: "stable",
      icon: "applications",
      tags: [],
      capabilityIds: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
      builder: "provider",
      category: "Operations",
      inputs: [],
      changelog: [],
      content: {
        ontologyObjects: [],
        actionTypes: [],
        toolboxes: [],
        scenarios: [],
        codeTemplates: [],
        dataSources: []
      }
    }]
  }, {}, undefined, {
    foundryConfig: {
      listPublishedDrafts: async () => [published]
    } as unknown as PlatformFoundryConfigService
  });

  const response = await service.remoteStoreGovernance!({
    organizationId: "organization-one"
  });

  assert.equal(response.organizationId, "organization-one");
  assert.equal(response.stores.length, 2);
  assert.equal(response.stores.find((item) => item.store.storeId === "remote-disabled")?.effectiveEnabled, false);
  assert.equal(response.stores.find((item) => item.store.storeId === "remote-disabled")?.effectiveAudience, "selected-groups");
  assert.equal(response.stores.find((item) => item.store.storeId === "remote-disabled")?.store.productCount, 1);
  assert.equal(response.stores.find((item) => item.store.storeId === "remote-failed")?.store.remote?.syncStatus, "failed");
});

function remoteStore(
  storeId: string,
  syncStatus: "ready" | "failed"
) {
  return {
    storeId,
    name: storeId,
    description: "Remote",
    kind: "remote" as const,
    owner: "provider",
    tags: [],
    updatedAt: "2026-01-01T00:00:00.000Z",
    remote: {
      provider: "Provider",
      syncStatus,
      ...(syncStatus === "failed" ? { failureReason: "signature verification failed" } : {})
    }
  };
}
