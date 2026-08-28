import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceInstallRequest,
  MarketplaceInstallation,
  MarketplaceProduct
} from "#shared/marketplace";
import {
  MarketplaceError,
  marketplaceInstallationModeForRequest,
  validateMarketplaceProductInstallationMode
} from "./marketplace.js";

test("singleton products reject a second active installation in the space", () => {
  assert.throws(
    () => validateMarketplaceProductInstallationMode(
      product("singleton"),
      { operation: "install", toVersion: "1.0.0" },
      [installation()]
    ),
    (error) => error instanceof MarketplaceError
      && error.status === 409
      && error.message.includes("already installed")
  );
});

test("singleton upgrades may replace their own source installation", () => {
  assert.doesNotThrow(() => validateMarketplaceProductInstallationMode(
    product("singleton"),
    {
      operation: "upgrade",
      sourceInstallationId: "installation-one",
      fromVersion: "1.0.0",
      toVersion: "2.0.0"
    },
    [installation()]
  ));
});

test("production products allow multiple installations", () => {
  assert.doesNotThrow(() => validateMarketplaceProductInstallationMode(
    product("production"),
    { operation: "install", toVersion: "1.0.0" },
    [installation()]
  ));
});

test("a per-installation singleton override enforces the space-wide constraint", () => {
  const baseProduct = product("production");
  const installationMode = marketplaceInstallationModeForRequest(
    baseProduct,
    { installationMode: "singleton" }
  );
  assert.throws(
    () => validateMarketplaceProductInstallationMode(
      baseProduct,
      { operation: "install", toVersion: "1.0.0" },
      [installation()],
      installationMode
    ),
    (error) => error instanceof MarketplaceError && error.status === 409
  );
});

test("rejects unsupported runtime installation modes instead of defaulting them", () => {
  assert.throws(
    () => marketplaceInstallationModeForRequest(
      product("production"),
      { installationMode: "unsupported" } as unknown as MarketplaceInstallRequest
    ),
    (error) => error instanceof MarketplaceError && error.status === 400
  );
});

function product(
  installationMode: NonNullable<MarketplaceProduct["installationMode"]>
): MarketplaceProduct {
  return {
    productId: "product-one",
    storeId: "store-one",
    name: "Product one",
    summary: "Summary",
    description: "Description",
    category: "Applications",
    version: "1.0.0",
    releaseChannel: "stable",
    installationMode,
    icon: "applications",
    tags: [],
    updatedAt: "2026-07-30T00:00:00.000Z",
    builder: "Foundry DevOps",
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

function installation(): MarketplaceInstallation {
  return {
    installationId: "installation-one",
    productId: "product-one",
    productName: "Product one",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-07-30T00:00:00.000Z",
    installedBy: "admin",
    inputValues: {},
    generatedDraftIds: []
  };
}
