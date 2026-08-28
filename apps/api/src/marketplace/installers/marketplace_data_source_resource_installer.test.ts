import assert from "node:assert/strict";
import test from "node:test";
import type { MarketplaceDataSourcePackage, MarketplaceProduct } from "#shared/marketplace";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { marketplaceTestRuntimeProjectAccess } from "../core/marketplace_project_access.test_support.js";
import { installMarketplaceProduct } from "../core/marketplace.js";
import { listMarketplaceInstallations } from "../core/marketplace_catalog_queries.js";
import {
  marketplaceDataSourcePackageIssues,
  marketplaceDataSourcePackages,
} from "../packages/marketplace_data_source_package.js";
import { marketplaceProductResourceManifest } from "../packages/marketplace_resource_manifest.js";

const tenant = { organizationId: "org-data-source", spaceId: "space-data-source" };

test("validates the legacy portable Data Source definition without treating it as a supported output", () => {
  assert.deepEqual(marketplaceDataSourcePackageIssues(dataSourcePackage()), []);
  const invalid = {
    ...dataSourcePackage(),
    projectId: "project-forged",
    apiKey: "must-not-be-packaged",
  } as unknown as MarketplaceDataSourcePackage;
  const issues = marketplaceDataSourcePackageIssues(invalid);
  assert.match(issues.join(" "), /project binding/);
  assert.match(issues.join(" "), /credential or secret/);
  assert.deepEqual(marketplaceDataSourcePackages(product().content), [dataSourcePackage()]);
});

test("blocks Data Connection source outputs before Marketplace creates installation state", async () => {
  const storage = { namespace: "marketplace-data-source-resource" };
  const persistence = createMemoryPlatformPersistence();
  const packagedProduct = product();
  const projectId = "project-data-source-target";

  await assert.rejects(
    installMarketplaceProduct(
      "unused",
      { stores: [], products: [packagedProduct] },
      {
        idempotencyKey: "marketplace-data-source-resource-unsupported",
        productId: packagedProduct.productId,
        version: packagedProduct.version,
        projectId,
        projectName: "Data Source target",
        installedBy: "installer",
      },
      storage,
      persistence,
      { ...tenant, projectId },
      marketplaceTestRuntimeProjectAccess(),
    ),
    /Data Connection source outputs are not supported/,
  );

  assert.deepEqual(
    await listMarketplaceInstallations("unused", storage, persistence, { ...tenant, projectId }),
    [],
  );
});

function product(): MarketplaceProduct {
  const value: MarketplaceProduct = {
    productId: "shipment-data-source-product",
    storeId: "local",
    name: "Shipment Data Source Product",
    summary: "Portable Data Source",
    description: "Portable Data Source",
    category: "Data Connection",
    version: "1.0.0",
    releaseChannel: "stable",
    icon: "database",
    tags: [],
    updatedAt: "2026-08-07T00:00:00.000Z",
    builder: "test",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: [],
      dataSourcePackages: [dataSourcePackage()],
    },
    inputs: [],
    changelog: [],
  };
  value.resourceManifest = marketplaceProductResourceManifest(value);
  return value;
}

function dataSourcePackage(): MarketplaceDataSourcePackage {
  return {
    dataSourceId: "shipment-source",
    sourceId: "source-shipments-rest",
    sourceTypeId: "rest-api",
    objectRef: "rest:shipments",
    name: "Shipment source",
    type: "shipment",
    path: "shipments",
    description: "Shipment source object",
    childCount: 0,
    metadata: { readMode: "discovered" },
  };
}
