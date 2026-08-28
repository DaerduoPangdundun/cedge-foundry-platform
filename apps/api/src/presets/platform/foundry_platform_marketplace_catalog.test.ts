import assert from "node:assert/strict";
import test from "node:test";
import { PLATFORM_MARKETPLACE_CATALOG } from "../core/platform_core_runtime_seed.js";
import { FOUNDRY_PLATFORM_MARKETPLACE_CATALOG } from "./foundry_platform_marketplace_catalog.js";

test("keeps vertical Marketplace products out of the source-neutral core catalog", () => {
  assert.deepEqual(PLATFORM_MARKETPLACE_CATALOG.products?.map((product) => product.productId), [
    "foundry-platform-starter-kit"
  ]);
  assert.deepEqual(FOUNDRY_PLATFORM_MARKETPLACE_CATALOG.products?.map((product) => product.productId), [
    "foundry-platform-starter-kit",
    "aip-now-hk-school-operations",
    "sg-maritime-readiness-official"
  ]);
});
