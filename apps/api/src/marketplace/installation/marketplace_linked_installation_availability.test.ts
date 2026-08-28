import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceCatalogSeed,
  MarketplaceInstallation,
  MarketplaceProduct,
  MarketplaceProductVersion,
} from "#shared/marketplace";
import { marketplaceLinkedInstallationAvailability } from "./marketplace_linked_installation_availability.js";

test("classifies linked installations and exposes only governed same-store upgrades", () => {
  const upstreamV1 = product("upstream", "local", "1.0.0");
  const upstreamV12 = {
    ...product("upstream", "local", "1.2.0"),
    inputs: [{
      id: "new-secret",
      label: "New secret",
      type: "string" as const,
      required: true,
    }],
  };
  const downstream = product("downstream", "local", "1.0.0");
  downstream.linkedProducts = [{
    source: "same_store",
    upstreamProductId: "upstream",
    upstreamProductName: "Upstream",
    upstreamStoreId: "local",
    versionRange: "^1.0.0",
    required: true,
    mappings: [],
  }];
  const catalog: MarketplaceCatalogSeed = {
    stores: [],
    products: [upstreamV12, downstream],
    productVersions: [
      version(upstreamV1),
      version(upstreamV12),
      { ...version(product("upstream", "local", "1.3.0")), status: "recalled" },
      version(downstream),
    ],
  };
  const response = marketplaceLinkedInstallationAvailability(
    catalog,
    downstream.productId,
    downstream.version,
    [installation(upstreamV1, "install-compatible"), {
      ...installation({ ...upstreamV1, version: "0.9.0" }, "install-old"),
      version: "0.9.0",
    }],
    ["project-upstream"],
  );

  assert.equal(response.downstreamVersion, "1.0.0");
  assert.equal(response.linkedProducts[0]?.newInstallationVersion, "1.2.0");
  assert.deepEqual(response.linkedProducts[0]?.newInstallationMissingInputIds, ["new-secret"]);
  const compatible = response.linkedProducts[0]?.candidates.find((candidate) =>
    candidate.installation.installationId === "install-compatible"
  );
  assert.equal(compatible?.status, "upgrade_available");
  assert.equal(compatible?.referenceAllowed, true);
  assert.equal(compatible?.upgradeVersion, "1.2.0");
  assert.deepEqual(compatible?.upgradeMissingInputIds, ["new-secret"]);
  const old = response.linkedProducts[0]?.candidates.find((candidate) =>
    candidate.installation.installationId === "install-old"
  );
  assert.equal(old?.status, "upgrade_required");
  assert.equal(old?.referenceAllowed, false);
});

test("allows cross-store existing references without offering same-job upgrades or installs", () => {
  const upstream = product("shared-upstream", "shared", "1.0.0");
  const newer = product("shared-upstream", "shared", "1.1.0");
  const downstream = product("downstream", "local", "1.0.0");
  downstream.linkedProducts = [{
    source: "cross_store",
    upstreamProductId: upstream.productId,
    upstreamProductName: upstream.name,
    upstreamStoreId: upstream.storeId,
    versionRange: "^1.0.0",
    mappings: [],
  }];
  const response = marketplaceLinkedInstallationAvailability(
    {
      stores: [],
      products: [newer, downstream],
      productVersions: [version(upstream), version(newer), version(downstream)],
    },
    downstream.productId,
    downstream.version,
    [installation(upstream, "install-shared")],
    ["project-upstream"],
  );

  assert.equal(response.linkedProducts[0]?.newInstallationAllowed, false);
  assert.equal(response.linkedProducts[0]?.candidates[0]?.status, "compatible");
  assert.equal(response.linkedProducts[0]?.candidates[0]?.referenceAllowed, true);
  assert.equal(response.linkedProducts[0]?.candidates[0]?.upgradeAllowed, false);
});

function product(productId: string, storeId: string, productVersion: string): MarketplaceProduct {
  return {
    productId,
    storeId,
    name: productId,
    summary: productId,
    description: productId,
    category: "Test",
    version: productVersion,
    releaseChannel: "stable",
    icon: "cube",
    tags: [],
    updatedAt: "2026-08-14T00:00:00.000Z",
    builder: "test",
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
  };
}

function version(productValue: MarketplaceProduct): MarketplaceProductVersion {
  return {
    productId: productValue.productId,
    version: productValue.version,
    releaseChannel: productValue.releaseChannel,
    status: "available",
    publishedAt: productValue.updatedAt,
    product: productValue,
  };
}

function installation(
  productValue: MarketplaceProduct,
  installationId: string,
): MarketplaceInstallation {
  return {
    installationId,
    productId: productValue.productId,
    productName: productValue.name,
    productSnapshot: productValue,
    version: productValue.version,
    projectId: "project-upstream",
    projectName: "Upstream project",
    status: "installed",
    installedAt: "2026-08-14T00:00:00.000Z",
    installedBy: "tester",
    inputValues: {},
    generatedDraftIds: [],
  };
}
