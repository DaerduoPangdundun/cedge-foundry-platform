import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DATASET_KERNEL_MIRROR_OWNERSHIP_PRIMITIVES,
  DATASET_KERNEL_MODULE_LINE_BUDGETS,
  DATASET_KERNEL_PROVIDER_MODULES,
  KERNEL_INTERNAL_MODULE_PREFIXES,
  PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS,
  PLATFORM_KERNEL_TEST_LINE_BUDGETS,
  PRODUCT_KERNEL_CATALOG_MEMBER_ACCESS_PATTERN,
  PRODUCT_KERNEL_CATALOG_PRIMITIVES,
  PRODUCT_KERNEL_INTERNAL_IMPORT_PATTERN,
  PRODUCT_KERNEL_INTERNAL_REFERENCES,
  PRODUCT_KERNEL_PRIMITIVES,
  PRODUCT_STORAGE_KERNEL_PROOF_CHAIN_IMPORT_PATTERN,
  PRODUCT_STORAGE_KERNEL_PROOF_CHAIN_SYMBOL_PATTERN,
  PRODUCT_SURFACE_ROOTS,
  PROVIDER_INTERNAL_UTILS,
  PROVIDER_RUNTIME_PRIMITIVES,
  READ_MODEL_EXPORTS_BY_PROVIDER,
  SHARED_KERNEL_INTERNAL_IMPORT_PATTERN,
  existsSync,
  join,
  readFileSync,
  readdirSync,
  relative,
  sourceFiles,
  sourceLineCount,
  storageKernelCatalogArchitectureSources
} from "./_architecture_helpers.js";
import { PLATFORM_STORAGE_KERNEL_ROOT_EXPORTS } from "./storage_public_surface_expectations.js";

describe("platform kernel public surfaces", () => {
  it("keeps API persistence DatasetKernel projection boundaries off the raw ledger barrel", () => {
    const barrel = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_persistence.ts"),
      "utf8"
    );
    const statements = barrel
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    assert.doesNotMatch(barrel, /platform_dataset_kernel_projection_reader\.js/);
    assert.match(barrel, /platform_dataset_kernel_read_planner\.js/);
    assert.match(barrel, /platform_dataset_kernel_projection_writer\.js/);
    assert.match(barrel, /platform_dataset_kernel_commit_gateway\.js/);
    assert.doesNotMatch(barrel, /platform_dataset_kernel_projection_ledger\.js/);
    assert.deepEqual(statements.filter((line) => line.includes("platform_dataset_kernel_projection_")), [
      "export * from \"./platform_dataset_kernel_projection_writer.js\";"
    ]);

    const commitGateway = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_commit_gateway.ts"),
      "utf8"
    );
    assert.match(commitGateway, /writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,/);
    assert.doesNotMatch(commitGateway, /writeProjection: PlatformDatasetKernelTransactionProjectionReadModel \| undefined/);
    assert.match(commitGateway, /projection_missing/);
  });

  it("keeps non-ledger DatasetKernel projection tests on test support", () => {
    const violations: string[] = [];
    const testSupport = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "persistence", "platform_dataset_kernel_projection_test_support.ts"),
      "utf8"
    );
    assert.match(testSupport, /platform_dataset_kernel_commit_gateway\.js/);
    assert.doesNotMatch(testSupport, /platform_dataset_kernel_projection_ledger\.js/);
    assert.match(testSupport, /appendPlatformDatasetKernelProjectionTestEntry/);
    assert.match(testSupport, /listPlatformDatasetKernelProjectionTestEntries/);
    assert.match(testSupport, /listPlatformDatasetKernelActiveViewTestRecords/);
    assert.match(testSupport, /listPlatformDatasetKernelPrimitiveTestRecords/);

    for (const file of sourceFiles(join(process.cwd(), "apps", "api", "src"))) {
      if (!file.endsWith(".test.ts")) continue;
      const relativeFile = relative(process.cwd(), file);
      if (relativeFile.endsWith(`${join("core", "persistence", "platform_dataset_kernel_projection_ledger.test.ts")}`)) {
        continue;
      }
      const source = readFileSync(file, "utf8");
      if (source.includes("platform_dataset_kernel_projection_ledger.js")) {
        violations.push(`${relativeFile} imports the raw DatasetKernel projection ledger; use platform_dataset_kernel_projection_test_support`);
      }
      if (
        /\b(appendPlatformDatasetKernelProjectionLedgerEntry|listPlatformDatasetKernelProjectionLedgerEntries|listPlatformDatasetKernelActiveViewRecords|listPlatformDatasetKernelPrimitiveRecords)\b/.test(source)
      ) {
        violations.push(`${relativeFile} references raw DatasetKernel projection ledger helpers; use the test-support facade names`);
      }
    }

    assert.deepEqual(violations, []);
  });

  it("keeps the DatasetKernel public surface as a barrel", () => {
    const packageJson = JSON.parse(readFileSync(join(process.cwd(), "packages", "shared", "package.json"), "utf8")) as {
      exports?: Record<string, { types?: string; default?: string }>;
    };
    assert.deepEqual(packageJson.exports?.["./platform-dataset-kernel"], {
      types: "./dist/platform_dataset_kernel.d.ts",
      default: "./dist/platform_dataset_kernel.js"
    });

    const barrel = readFileSync(join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel.ts"), "utf8");
    const statements = barrel
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    assert.deepEqual(statements, [
      "export * from \"./platform_kernel_catalog.js\";",
      "export * from \"./platform_dataset_kernel_asset_graph.js\";",
      "export * from \"./platform_dataset_kernel_code.js\";",
      "export * from \"./platform_dataset_kernel_core.js\";",
      "export * from \"./platform_dataset_kernel_data_connection.js\";",
      "export * from \"./platform_dataset_kernel_execution_history.js\";",
      "export * from \"./platform_dataset_kernel_governed_actions.js\";",
      "export * from \"./platform_dataset_kernel_metadata.js\";",
      "export * from \"./platform_dataset_kernel_marketplace.js\";",
      "export * from \"./platform_dataset_kernel_ontology_projection.js\";",
      "export * from \"./platform_dataset_kernel_project_resources.js\";",
      "export * from \"./platform_dataset_kernel_registry.js\";",
      "export * from \"./platform_dataset_kernel_runtime.js\";",
      "export * from \"./platform_dataset_kernel_transaction_plan.js\";",
      "export * from \"./platform_dataset_kernel_workflow_lineage.js\";",
      "export * from \"./platform_mirror_kernel.js\";"
    ]);
    assert.doesNotMatch(barrel, /platform_storage_kernel_catalog/);

    const rootPackage = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as {
      imports?: Record<string, { types?: string; default?: string }>;
    };
    assert.deepEqual(rootPackage.imports?.["#shared/platform-dataset-kernel"], {
      types: "./packages/shared/src/platform_dataset_kernel.ts",
      default: "./build/packages/shared/src/platform_dataset_kernel.js"
    });

    const aliasExpectations: Array<[string, string]> = [
      ["tsconfig.json", "packages/shared/src/platform_dataset_kernel.ts"],
      ["tsconfig.node.json", "packages/shared/src/platform_dataset_kernel.ts"],
      [join("apps", "api", "tsconfig.json"), "packages/shared/dist/platform_dataset_kernel.d.ts"]
    ];
    for (const [configPath, target] of aliasExpectations) {
      const config = JSON.parse(readFileSync(join(process.cwd(), configPath), "utf8")) as {
        compilerOptions?: { paths?: Record<string, string[]> };
      };
      assert.deepEqual(config.compilerOptions?.paths?.["#shared/platform-dataset-kernel"], [target]);
    }

    const apiPackage = JSON.parse(readFileSync(join(process.cwd(), "apps", "api", "package.json"), "utf8")) as {
      imports?: Record<string, { types?: string; default?: string }>;
    };
    assert.deepEqual(apiPackage.imports?.["#shared/platform-dataset-kernel"], {
      types: "@foundry-platform/shared/platform-dataset-kernel",
      default: "@foundry-platform/shared/platform-dataset-kernel"
    });

    const rootExports = readFileSync(join(process.cwd(), "packages", "shared", "src", "index.ts"), "utf8");
    for (const expectedExport of [
      "PLATFORM_DATASET_KERNEL",
      "PLATFORM_DATASET_KERNEL_CAPABILITY_INDEX",
      "PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_ID_PREFIX",
      "PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS",
      "PLATFORM_MIRROR_KERNEL",
      "PLATFORM_MIRROR_KERNEL_CAPABILITY_INDEX",
      "PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_ID_PREFIX",
      "PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS",
      "platformDatasetKernelCapabilityIndex",
      "platformDatasetKernelCatalog",
      "platformKernelCatalogCapabilitySummaries",
      "platformKernelCatalogCoverage",
      "platformDatasetKernelProvidersForCapability",
      "platformDatasetKernelPrimitiveRecordId",
      "platformDatasetKernelPrimitiveTableId",
      "platformDatasetKernelReadModelFromTransactionProjectionPlan",
      "platformDatasetKernelTransactionProjectionPlan",
      "platformMirrorKernelCapabilityIndex",
      "platformMirrorKernelCatalog",
      "platformMirrorKernelDatasetTransactionProjectionFromDataConnectionMirror",
      "platformMirrorKernelPrimitiveRecordId",
      "platformMirrorKernelPrimitiveTableId",
      "platformMirrorKernelProvidersForCapability",
      "PlatformDatasetKernelCapabilityIndex",
      "PlatformDatasetKernelCatalog",
      "PlatformDatasetKernelProjectionPublishReceipt",
      "PlatformDatasetKernelPrimitiveTableId",
      "PlatformDatasetKernelPrimitiveTableIdIndex",
      "PlatformDatasetKernelTransactionCommitContract",
      "PlatformDatasetKernelTransactionCommitDecision",
      "PlatformDatasetKernelTransactionProjectionPlan",
      "PlatformDatasetKernelTransactionProjectionPlanStatus",
      "PlatformDatasetKernelTransactionProjectionReadModel",
      "PlatformKernelCatalogCapabilitySummary",
      "PlatformKernelCatalogCapabilitySummaryInput",
      "PlatformKernelCatalogCoverage",
      "PlatformKernelCatalogCoverageInput",
      "PlatformKernelCatalogCoverageStatus",
      "PlatformMirrorKernelCapabilityIndex",
      "PlatformMirrorKernelCatalog",
      "PlatformMirrorKernelDatasetTransactionProjection",
      "PlatformMirrorKernelPrimitiveTableId",
      "PlatformMirrorKernelPrimitiveTableIdIndex"
    ]) {
      assert.match(rootExports, new RegExp(`\\b${expectedExport}\\b`));
    }
  });

  it("keeps the PlatformStorageKernel public surface as a thin catalog barrel", () => {
    const packageJson = JSON.parse(readFileSync(join(process.cwd(), "packages", "shared", "package.json"), "utf8")) as {
      exports?: Record<string, { types?: string; default?: string }>;
    };
    assert.deepEqual(packageJson.exports?.["./platform-storage-kernel"], {
      types: "./dist/platform_storage_kernel.d.ts",
      default: "./dist/platform_storage_kernel.js"
    });

    const barrel = readFileSync(join(process.cwd(), "packages", "shared", "src", "platform_storage_kernel.ts"), "utf8");
    const statements = barrel
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    assert.deepEqual(statements, [
      "export * from \"./platform_kernel_catalog.js\";",
      "export * from \"./platform_storage_kernel_core.js\";",
      "export * from \"./platform_storage_kernel_registry.js\";",
      "export * from \"./platform_storage_kernel_catalog_contract.js\";",
      "export * from \"./platform_storage_kernel_catalog_projection.js\";",
      "export * from \"./platform_storage_kernel_contract_summary.js\";",
      "export * from \"./platform_storage_kernel_projection.js\";",
      "export * from \"./platform_storage_kernel_transactions.js\";",
      "export * from \"./platform_storage_kernel_transaction_views.js\";",
      "export * from \"./platform_storage_kernel_transaction_refs.js\";",
      "export * from \"./platform_storage_kernel_read_surface.js\";",
      "export * from \"./platform_storage_kernel_primitive_tables.js\";",
      "export * from \"./platform_storage_kernel_system_tables.js\";",
      "export * from \"./platform_storage_kernel_catalog.js\";",
      "export * from \"./platform_storage_kernel_database_schema.js\";",
      "export * from \"./platform_storage_kernel_database.js\";"
    ]);
    assert.doesNotMatch(barrel, /platform_storage_kernel_active_view/);

    const rootPackage = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as {
      imports?: Record<string, { types?: string; default?: string }>;
    };
    assert.deepEqual(rootPackage.imports?.["#shared/platform-storage-kernel"], {
      types: "./packages/shared/src/platform_storage_kernel.ts",
      default: "./build/packages/shared/src/platform_storage_kernel.js"
    });

    const aliasExpectations: Array<[string, string]> = [
      ["tsconfig.json", "packages/shared/src/platform_storage_kernel.ts"],
      ["tsconfig.node.json", "packages/shared/src/platform_storage_kernel.ts"],
      [join("apps", "api", "tsconfig.json"), "packages/shared/dist/platform_storage_kernel.d.ts"]
    ];
    for (const [configPath, target] of aliasExpectations) {
      const config = JSON.parse(readFileSync(join(process.cwd(), configPath), "utf8")) as {
        compilerOptions?: { paths?: Record<string, string[]> };
      };
      assert.deepEqual(config.compilerOptions?.paths?.["#shared/platform-storage-kernel"], [target]);
    }

    const apiPackage = JSON.parse(readFileSync(join(process.cwd(), "apps", "api", "package.json"), "utf8")) as {
      imports?: Record<string, { types?: string; default?: string }>;
    };
    assert.deepEqual(apiPackage.imports?.["#shared/platform-storage-kernel"], {
      types: "@foundry-platform/shared/platform-storage-kernel",
      default: "@foundry-platform/shared/platform-storage-kernel"
    });

    const rootExports = readFileSync(join(process.cwd(), "packages", "shared", "src", "index.ts"), "utf8");
    assert.match(rootExports, /from "\.\/platform_storage_kernel\.js"/);
    for (const expectedExport of PLATFORM_STORAGE_KERNEL_ROOT_EXPORTS) {
      assert.match(rootExports, new RegExp(`\\b${expectedExport}\\b`));
    }
  });
});
