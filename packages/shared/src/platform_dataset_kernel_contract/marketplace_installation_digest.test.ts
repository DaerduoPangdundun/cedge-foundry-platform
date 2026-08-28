import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceInstallation } from "../marketplace.js";
import {
  createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator,
  createPlatformDatasetKernelMarketplaceInstallationDigestAccumulatorFromContentDigest
} from "../platform_dataset_kernel.js";

test("Marketplace installation summaries remain fixed-size and order independent", () => {
  const installations = Array.from({ length: 50_000 }, (_, index) => marketplaceInstallation(index));
  const forward = createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator();
  const reversed = createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator();
  for (const installation of installations) forward.add(installation);
  for (const installation of [...installations].reverse()) reversed.add(installation);

  assert.equal(forward.contentDigest(), reversed.contentDigest());
  assert.equal(forward.count, installations.length);
  assert.ok(forward.contentDigest().length < 160);
  assert.match(forward.contentDigest(), /^mi:m1:[0-9a-f]+(?::[0-9a-f]{32}){3}$/);
});

test("Marketplace installation summaries replace existing rows incrementally", () => {
  const first = marketplaceInstallation(1);
  const second = marketplaceInstallation(2);
  const initial = createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator();
  initial.add(first);
  initial.add(second);

  const incremental = createPlatformDatasetKernelMarketplaceInstallationDigestAccumulatorFromContentDigest(
    initial.contentDigest()
  );
  assert.ok(incremental);
  incremental.remove(first);
  incremental.add({ ...first, status: "installed" });

  const expected = createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator();
  expected.add({ ...first, status: "installed" });
  expected.add(second);
  assert.equal(incremental.count, 2);
  assert.equal(incremental.contentDigest(), expected.contentDigest());
});

function marketplaceInstallation(index: number): MarketplaceInstallation {
  return {
    installationId: `installation-${index}`,
    productId: `product-${index % 20}`,
    productName: `Product ${index % 20}`,
    version: "1.0.0",
    projectId: "project-a",
    projectName: "Project A",
    status: "installing",
    installedAt: "2026-08-10T00:00:00.000Z",
    installedBy: "digest-test",
    inputValues: {},
    generatedDraftIds: []
  };
}
