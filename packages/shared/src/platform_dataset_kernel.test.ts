import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

describe("platform dataset kernel contract", () => {
  it("keeps contract tests partitioned by kernel surface", () => {
    const testFiles = readdirSync(join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_contract"))
      .filter((fileName) => fileName.endsWith(".test.ts"))
      .sort();

    assert.deepEqual(testFiles, [
          "catalog_coverage.test.ts",
          "data_connection.test.ts",
          "kernel_contract.test.ts",
          "project_resources.test.ts",
          "provider_lineage.test.ts",
          "public_catalogs_01.test.ts",
          "public_catalogs_02.test.ts",
          "public_catalogs_03.test.ts",
          "public_catalogs_04.test.ts",
          "runtime_read_models.test.ts",
          "transaction_projection.test.ts"
    ]);
  });
});
