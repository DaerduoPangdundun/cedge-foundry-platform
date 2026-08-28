import assert from "node:assert/strict";
import test from "node:test";
import {
  MARKETPLACE_PRODUCT_BLOB_REFERENCE_QUERY,
  parseMarketplaceProductBlobRetentionArgs
} from "./run_marketplace_product_blob_retention.js";

test("Marketplace Blob retention CLI defaults to a bounded dry-run", () => {
  const options = parseMarketplaceProductBlobRetentionArgs([], {});
  assert.equal(options.execute, false);
  assert.equal(options.organizationId, undefined);
  assert.equal(options.spaceId, undefined);
  assert.equal(options.blobNamespace, "foundry-platform");
  assert.equal(options.graceDays, 7);
  assert.equal(options.pageLimit, 500);
  assert.equal(options.maxPages, 100);
  assert.equal(options.maxBlobs, 500);
});

test("Marketplace Blob retention CLI records explicit apply scope", () => {
  const options = parseMarketplaceProductBlobRetentionArgs([
    "--yes",
    "--organization-id", "org-a",
    "--space-id", "space-a",
    "--blob-namespace", "runtime-a",
    "--grace-days", "14",
    "--page-limit", "1000",
    "--max-pages", "3",
    "--max-blobs", "42"
  ]);
  assert.equal(options.execute, true);
  assert.equal(options.explicitOrganizationId, true);
  assert.equal(options.explicitSpaceId, true);
  assert.equal(options.explicitBlobNamespace, true);
  assert.equal(options.graceDays, 14);
  assert.equal(options.pageLimit, 1000);
  assert.equal(options.maxPages, 3);
  assert.equal(options.maxBlobs, 42);
});

test("Marketplace Blob protection query is tenant-scoped and covers history plus audit payloads", () => {
  assert.match(MARKETPLACE_PRODUCT_BLOB_REFERENCE_QUERY, /organization_id = \$1/u);
  assert.match(MARKETPLACE_PRODUCT_BLOB_REFERENCE_QUERY, /space_id = \$2/u);
  assert.match(MARKETPLACE_PRODUCT_BLOB_REFERENCE_QUERY, /platform_resources/u);
  assert.match(MARKETPLACE_PRODUCT_BLOB_REFERENCE_QUERY, /platform_resource_versions/u);
  assert.match(MARKETPLACE_PRODUCT_BLOB_REFERENCE_QUERY, /platform_foundry_config_audit_events/u);
  assert.match(MARKETPLACE_PRODUCT_BLOB_REFERENCE_QUERY, /platform_foundry_config_overlay_approvals/u);
  assert.match(MARKETPLACE_PRODUCT_BLOB_REFERENCE_QUERY, /marketplaceProductPackageRef/u);
});
