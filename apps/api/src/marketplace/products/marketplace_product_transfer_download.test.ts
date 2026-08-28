import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceProductTransferArtifact } from "#shared/marketplace";
import { MARKETPLACE_PRODUCT_TRANSFER_DOWNLOAD_TTL_MS } from "./marketplace_product_transfer.js";
import { createMarketplaceProductTransferDownloadRegistry } from "./marketplace_product_transfer_download.js";

const scope = {
  actor: "exporter",
  projectId: "project-one",
  organizationId: "org-one",
  spaceId: "space-one",
} as const;

test("Marketplace product export downloads are short-lived, actor-bound, and one-time", () => {
  let currentTime = Date.parse("2026-08-14T00:00:00.000Z");
  const registry = createMarketplaceProductTransferDownloadRegistry({
    now: () => currentTime,
  });
  const response = registry.issue({
    artifact: transferArtifact(),
    fileName: "quality-pack-1.0.0.marketplace.json",
    scope,
  });

  assert.equal(response.oneTime, true);
  assert.equal(response.encrypted, false);
  assert.equal(
    response.downloadExpiresAt,
    new Date(currentTime + MARKETPLACE_PRODUCT_TRANSFER_DOWNLOAD_TTL_MS).toISOString(),
  );
  assert.equal("artifact" in response, false);
  const token = downloadToken(response.downloadUrl);

  assert.throws(
    () => registry.consume(token, { ...scope, actor: "another-user" }),
    (error: unknown) => error instanceof Error
      && /outside the authenticated tenant, project, or actor scope/u.test(error.message)
      && (error as { status?: number }).status === 403,
  );
  const download = registry.consume(token, scope);
  assert.deepEqual(JSON.parse(download.body), transferArtifact());
  assert.throws(
    () => registry.consume(token, scope),
    (error: unknown) => error instanceof Error
      && /already consumed, or expired/u.test(error.message)
      && (error as { status?: number }).status === 410,
  );
});

test("Marketplace product export downloads expire and release bounded capacity", () => {
  let currentTime = Date.parse("2026-08-14T00:00:00.000Z");
  const registry = createMarketplaceProductTransferDownloadRegistry({
    now: () => currentTime,
    maxPending: 1,
  });
  const first = registry.issue({
    artifact: transferArtifact(),
    fileName: "quality-pack-1.0.0.marketplace.json",
    scope,
  });
  assert.throws(
    () => registry.issue({
      artifact: transferArtifact(),
      fileName: "second-pack-1.0.0.marketplace.json",
      scope,
    }),
    (error: unknown) => error instanceof Error
      && /capacity is temporarily exhausted/u.test(error.message)
      && (error as { status?: number }).status === 503,
  );

  currentTime += MARKETPLACE_PRODUCT_TRANSFER_DOWNLOAD_TTL_MS;
  assert.throws(
    () => registry.consume(downloadToken(first.downloadUrl), scope),
    (error: unknown) => error instanceof Error
      && (error as { status?: number }).status === 410,
  );
  const second = registry.issue({
    artifact: transferArtifact(),
    fileName: "second-pack-1.0.0.marketplace.json",
    scope,
  });
  assert.match(second.downloadUrl, /product-exports\/[A-Za-z0-9_-]{43}/u);
});

function downloadToken(downloadUrl: string): string {
  return new URL(downloadUrl, "http://marketplace.local").pathname.split("/").at(-1)!;
}

function transferArtifact(): MarketplaceProductTransferArtifact {
  return {
    schemaVersion: "marketplace-product-transfer/v1",
    version: {
      productId: "quality-pack",
      version: "1.0.0",
      releaseChannel: "stable",
      status: "available",
      publishedAt: "2026-08-14T00:00:00.000Z",
      product: {
        productId: "quality-pack",
        storeId: "local-store",
        name: "Quality pack",
        summary: "Quality pack",
        description: "Quality pack",
        category: "Quality",
        version: "1.0.0",
        releaseChannel: "stable",
        icon: "application",
        tags: [],
        updatedAt: "2026-08-14T00:00:00.000Z",
        builder: "Foundry",
        content: {
          ontologyObjects: [],
          actionTypes: [],
          toolboxes: [],
          scenarios: [],
          codeTemplates: [],
          dataSources: [],
        },
        inputs: [],
        changelog: [],
      },
    },
    provenance: {
      sourceStoreId: "local-store",
      sourceProductId: "quality-pack",
      sourceVersion: "1.0.0",
      exportedAt: "2026-08-14T00:00:00.000Z",
    },
    signature: {
      algorithm: "hmac-sha256",
      keyId: "test-key",
      digest: "a".repeat(64),
    },
  };
}
