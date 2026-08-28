import assert from "node:assert/strict";
import test from "node:test";
import {
  marketplaceProductPackageBudgetIssues,
  MAX_MARKETPLACE_PRODUCT_SERIALIZED_BYTES
} from "./marketplace_product_package_budget.js";

test("Marketplace product release budget rejects an oversized persisted payload", () => {
  const product = {
    productId: "oversized",
    content: {
      mediaPackages: [{ contentBase64: "A".repeat(MAX_MARKETPLACE_PRODUCT_SERIALIZED_BYTES) }]
    }
  };
  assert.match(marketplaceProductPackageBudgetIssues(product).join(" "), /release limit/);
});

test("Marketplace product release budget accepts a small metadata payload", () => {
  assert.deepEqual(
    marketplaceProductPackageBudgetIssues({ productId: "small", content: {} }),
    []
  );
});
