import assert from "node:assert/strict";
import test from "node:test";
import type {
  MarketplaceInstallation,
  MarketplaceProduct
} from "#shared/marketplace";
import {
  resolveMarketplaceInputPresets,
  validateMarketplaceInputs
} from "./marketplace_product_contract.js";
import { validateMarketplaceProductPackage } from "../packages/marketplace_product_package_validation.js";

test("resolves published defaults and enforces mandatory override presets", () => {
  const product = presetProduct("warehouse-a");
  validateMarketplaceProductPackage(product);

  const resolved = resolveMarketplaceInputPresets(product, {
    inputValues: {},
    inputPresetSelections: {
      warehouse: { trackDefault: true }
    }
  });
  assert.deepEqual(resolved, {
    inputValues: { warehouse: "warehouse-a" },
    inputPresetSelections: {
      warehouse: { presetId: "primary", trackDefault: true }
    }
  });
  assert.doesNotThrow(() => validateMarketplaceInputs(
    product,
    resolved,
    { stores: [], products: [product] },
    "project-one",
    []
  ));
  assert.throws(
    () => validateMarketplaceInputs(
      product,
      { inputValues: { warehouse: "unpublished-warehouse" } },
      { stores: [], products: [product] },
      "project-one",
      []
    ),
    /requires one of its published presets/u
  );
});

test("tracks a changed default during upgrade while preserving explicit choices", () => {
  const source = installation();
  const nextProduct = presetProduct("warehouse-b");

  const tracked = resolveMarketplaceInputPresets(
    nextProduct,
    { inputValues: { warehouse: "warehouse-a" } },
    source
  );
  assert.equal(tracked.inputValues?.warehouse, "warehouse-b");
  assert.deepEqual(tracked.inputPresetSelections?.warehouse, {
    presetId: "primary",
    trackDefault: true
  });

  const explicit = resolveMarketplaceInputPresets(
    nextProduct,
    {
      inputValues: { warehouse: "warehouse-a" },
      inputPresetSelections: { warehouse: { presetId: "legacy" } }
    },
    source
  );
  assert.equal(explicit.inputValues?.warehouse, "warehouse-a");
  assert.deepEqual(explicit.inputPresetSelections?.warehouse, {
    presetId: "legacy"
  });
});

test("materializes datasource preset values into server-side bindings", () => {
  const product = presetProduct("warehouse-a");
  product.inputs[0] = {
    ...product.inputs[0]!,
    type: "data_source",
    dataSourceDependency: {
      sourceDataSourceId: "source-warehouse",
      objectMappings: []
    }
  };

  assert.deepEqual(resolveMarketplaceInputPresets(product, {}), {
    inputValues: { warehouse: "warehouse-a" },
    inputPresetSelections: { warehouse: { presetId: "primary" } },
    dataSourceBindings: {
      warehouse: { dataSourceId: "warehouse-a" }
    }
  });
});

test("rejects malformed preset packages at the publication boundary", () => {
  const product = presetProduct("warehouse-a");
  product.inputs[0]!.presetPolicy!.defaultPresetId = "missing";
  assert.throws(
    () => validateMarketplaceProductPackage(product),
    /default preset does not exist/u
  );
});

function presetProduct(defaultValue: string): MarketplaceProduct {
  return {
    productId: "starter",
    storeId: "local",
    name: "Starter",
    summary: "Starter",
    description: "Starter",
    category: "Applications",
    version: defaultValue === "warehouse-a" ? "1.0.0" : "2.0.0",
    releaseChannel: "stable",
    icon: "applications",
    tags: [],
    updatedAt: "2026-08-13T00:00:00.000Z",
    builder: "Platform",
    content: {
      ontologyObjects: [],
      actionTypes: [],
      toolboxes: [],
      scenarios: [],
      codeTemplates: [],
      dataSources: []
    },
    inputs: [{
      id: "warehouse",
      label: "Warehouse",
      type: "string",
      required: true,
      presetPolicy: {
        method: "overrides",
        allowCustomValues: false,
        defaultPresetId: "primary",
        presets: [
          { id: "primary", label: "Primary", value: defaultValue },
          { id: "legacy", label: "Legacy", value: "warehouse-a" }
        ]
      }
    }],
    changelog: []
  };
}

function installation(): MarketplaceInstallation {
  return {
    installationId: "installation-one",
    productId: "starter",
    productName: "Starter",
    version: "1.0.0",
    projectId: "project-one",
    projectName: "Project one",
    status: "installed",
    installedAt: "2026-08-01T00:00:00.000Z",
    installedBy: "owner",
    inputValues: { warehouse: "warehouse-a" },
    inputPresetSelections: {
      warehouse: { presetId: "primary", trackDefault: true }
    },
    generatedDraftIds: []
  };
}
