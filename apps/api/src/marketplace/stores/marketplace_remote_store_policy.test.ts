import assert from "node:assert/strict";
import test from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type {
  MarketplaceProduct,
  MarketplaceProductVersion,
  MarketplaceStoreSeed
} from "#shared/marketplace";
import {
  marketplaceCatalogForRemoteStoreAccess,
  marketplaceRemoteStorePoliciesFromPublishedHistory
} from "./marketplace_remote_store_policy.js";

test("enforces published remote store enablement and group visibility", () => {
  const store = remoteStore("ready");
  const productValue = product();
  const policies = marketplaceRemoteStorePoliciesFromPublishedHistory([
    publishedPolicy(true, ["group-operators"])
  ]);

  assert.deepEqual(
    marketplaceCatalogForRemoteStoreAccess(
      [store],
      [productValue],
      [version(productValue)],
      policies,
      ["group-operators"]
    ).stores.map((candidate) => candidate.storeId),
    ["remote-store"]
  );
  assert.deepEqual(
    marketplaceCatalogForRemoteStoreAccess(
      [store],
      [productValue],
      [version(productValue)],
      policies,
      ["group-viewers"]
    ),
    { stores: [], products: [], versions: [] }
  );
});

test("fails closed when remote store synchronization is not ready", () => {
  const productValue = product();
  assert.deepEqual(
    marketplaceCatalogForRemoteStoreAccess(
      [remoteStore("failed")],
      [productValue],
      [version(productValue)],
      [],
      []
    ),
    { stores: [], products: [], versions: [] }
  );
});

function publishedPolicy(
  enabled: boolean,
  allowedGroupIds: string[]
): FoundryConfigDraftRecord {
  return {
    draftId: "remote-policy",
    kind: "workspace",
    title: "Remote policy",
    status: "published",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    publishedAt: "2026-01-01T00:00:00.000Z",
    createdBy: "admin",
    publishedBy: "admin",
    payload: {
      marketplaceRemoteStorePolicy: {
        storeId: "remote-store",
        enabled,
        allowedGroupIds,
        organizationId: "organization-one",
        updatedAt: "2026-01-01T00:00:00.000Z",
        updatedBy: "admin"
      }
    },
    notes: []
  };
}

function remoteStore(
  syncStatus: "ready" | "stale" | "failed"
): MarketplaceStoreSeed {
  return {
    storeId: "remote-store",
    name: "Remote Store",
    description: "Remote",
    kind: "remote",
    owner: "Platform",
    tags: [],
    updatedAt: "2026-01-01T00:00:00.000Z",
    remote: {
      provider: "Platform",
      syncStatus,
      ...(syncStatus === "failed" ? { failureReason: "Unavailable" } : {})
    }
  };
}

function product(): MarketplaceProduct {
  return {
    productId: "remote-product",
    storeId: "remote-store",
    name: "Remote Product",
    summary: "Remote",
    description: "Remote",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "cloud",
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

function version(productValue: MarketplaceProduct): MarketplaceProductVersion {
  return {
    productId: productValue.productId,
    version: productValue.version,
    releaseChannel: productValue.releaseChannel,
    status: "available",
    publishedAt: productValue.updatedAt,
    product: productValue
  };
}
