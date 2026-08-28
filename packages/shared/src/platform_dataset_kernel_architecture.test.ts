import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

describe("platform dataset kernel architecture", () => {
  it("keeps architecture tests partitioned by kernel boundary", () => {
    const testFiles = readdirSync(join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_architecture"))
      .filter((fileName) => fileName.endsWith(".test.ts"))
      .sort();

    assert.deepEqual(testFiles, [
      "budgets.test.ts",
      "product_boundaries.test.ts",
      "provider_runtime.test.ts",
      "provider_runtime_product_reads.test.ts",
      "public_surfaces.test.ts",
      "storage_catalog_contract_core.test.ts",
      "storage_catalog_contract_database.test.ts",
      "storage_catalog_contract_governance.test.ts",
      "storage_catalog_contract_proof_chain.test.ts",
      "storage_facade.test.ts"
    ]);
  });
});
