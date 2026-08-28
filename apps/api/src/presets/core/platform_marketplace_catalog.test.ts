import assert from "node:assert/strict";
import test from "node:test";
import { PLATFORM_MARKETPLACE_CATALOG } from "./platform_core_runtime_seed.js";

test("platform Marketplace products declare typed inputs for packaged datasources", () => {
  for (const product of PLATFORM_MARKETPLACE_CATALOG.products ?? []) {
    const packagedDataSourceIds = new Set(
      product.content.ontologyObjects.flatMap((packaged) => packaged.definition.dataSources)
    );
    const typedInputDataSourceIds = new Set(
      product.inputs
        .map((input) => input.dataSourceDependency?.sourceDataSourceId)
        .filter((dataSourceId): dataSourceId is string => Boolean(dataSourceId))
    );

    assert.deepEqual(
      [...packagedDataSourceIds].sort(),
      [...typedInputDataSourceIds].sort(),
      `${product.productId} must expose every packaged datasource as a typed input`
    );
  }
});
