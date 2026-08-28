import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DATASET_KERNEL_MIRROR_OWNERSHIP_PRIMITIVES,
  DATASET_KERNEL_MODULE_LINE_BUDGETS,
  DATASET_KERNEL_PROVIDER_MODULES,
  KERNEL_INTERNAL_MODULE_PREFIXES,
  PLATFORM_DATASET_KERNEL_PERSISTENCE_TEST_LINE_BUDGETS,
  PLATFORM_DATASET_KERNEL_ROUTE_TEST_LINE_BUDGETS,
  PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS,
  PLATFORM_CORE_RUNTIME_SYSTEM_TEST_LINE_BUDGETS,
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

describe("platform dataset kernel architecture budgets", () => {
  it("covers every root kernel production module with a 1000-line ceiling", () => {
    const kernelProductionModules = readdirSync(join(process.cwd(), "packages", "shared", "src"))
      .filter((fileName) =>
        fileName.endsWith(".ts") &&
        !fileName.endsWith(".test.ts") &&
        (
          fileName === "platform_kernel_catalog.ts" ||
          fileName.startsWith("platform_dataset_kernel") ||
          fileName.startsWith("platform_mirror_kernel") ||
          fileName.startsWith("platform_storage_kernel")
        )
      )
      .sort();
    const overBudgetCeilings = Object.entries(DATASET_KERNEL_MODULE_LINE_BUDGETS)
      .filter(([, budget]) => budget > 1000)
      .map(([fileName, budget]) => `${fileName} allows ${budget} lines; cap kernel modules at 1000`);

    assert.deepEqual(Object.keys(DATASET_KERNEL_MODULE_LINE_BUDGETS).sort(), kernelProductionModules);
    assert.deepEqual(overBudgetCeilings, []);
  });

  it("uses the shared 1000-line ceiling instead of fine-grained micro budgets", () => {
    const budgetEntries = [
      ...Object.entries(DATASET_KERNEL_MODULE_LINE_BUDGETS),
      ...Object.entries(PLATFORM_KERNEL_TEST_LINE_BUDGETS),
      ...Object.entries(PLATFORM_CORE_RUNTIME_SYSTEM_TEST_LINE_BUDGETS),
      ...Object.entries(PLATFORM_DATASET_KERNEL_PERSISTENCE_TEST_LINE_BUDGETS),
      ...Object.entries(PLATFORM_DATASET_KERNEL_ROUTE_TEST_LINE_BUDGETS)
    ];
    const nonStandardBudgets = budgetEntries
      .filter(([, budget]) => budget !== 1000)
      .map(([fileName, budget]) => `${fileName} uses ${budget} lines`);

    assert.deepEqual(nonStandardBudgets, []);
  });

  it("keeps DatasetKernel core free of provider implementation imports", () => {
    const coreSource = readFileSync(join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_core.ts"), "utf8");

    assert.doesNotMatch(coreSource, /from "\.\/platform_dataset_kernel_(data_connection|execution_history|metadata|project_resources|registry|workflow_lineage|utils)\.js"/);
    assert.doesNotMatch(coreSource, /PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS/);
    assert.doesNotMatch(coreSource, /PLATFORM_DATASET_KERNEL_PROVIDER_REGISTRY/);
  });

  it("keeps DatasetKernel production modules within architecture budgets", () => {
    const violations: string[] = [];
    for (const [fileName, budget] of Object.entries(DATASET_KERNEL_MODULE_LINE_BUDGETS)) {
      const filePath = join(process.cwd(), "packages", "shared", "src", fileName);
      const lineCount = sourceLineCount(readFileSync(filePath, "utf8"));
      if (lineCount > budget) {
        violations.push(`${fileName} has ${lineCount} lines; split responsibilities before exceeding ${budget}`);
      }
    }

    assert.deepEqual(violations, []);
  });

  it("keeps StorageKernel proof modules on coarse file boundaries", () => {
    const recursiveProofModules = readdirSync(join(process.cwd(), "packages", "shared", "src"))
      .filter((fileName) =>
        fileName === "platform_storage_kernel_transaction_ledger.ts" ||
        fileName.startsWith("platform_storage_kernel_transaction_ledger_") ||
        fileName === "platform_storage_kernel_transactions_model.ts" ||
        fileName === "platform_storage_kernel_transaction_view.ts" ||
        fileName.startsWith("platform_storage_kernel_transaction_view_") ||
        fileName === "platform_storage_kernel_transaction_views_model.ts" ||
        fileName === "platform_storage_kernel_transaction_rollback.ts" ||
        fileName.startsWith("platform_storage_kernel_transaction_rollback_") ||
        fileName === "platform_storage_kernel_projection_model.ts" ||
        fileName === "platform_storage_kernel_transaction_refs_model.ts" ||
        fileName === "platform_storage_kernel_read_surface_refs.ts" ||
        fileName.startsWith("platform_storage_kernel_read_surface_refs_") ||
        fileName === "platform_storage_kernel_database_schema_drift.ts" ||
        fileName === "platform_storage_kernel_database_schema_model.ts" ||
        fileName === "platform_storage_kernel_database_relation_graph_drift.ts" ||
        fileName === "platform_storage_kernel_database_relation_graph_model.ts" ||
        fileName === "platform_storage_kernel_database_constraint_integrity.ts" ||
        fileName === "platform_storage_kernel_database_constraint_integrity_model.ts" ||
        fileName === "platform_storage_kernel_database_records.ts" ||
        fileName === "platform_storage_kernel_database_model.ts" ||
        fileName === "platform_storage_kernel_database_governance_promotion.ts" ||
        fileName === "platform_storage_kernel_database_governance_ledger.ts" ||
        fileName === "platform_storage_kernel_database_governance_model.ts" ||
        fileName === "platform_storage_kernel_system_tables_model.ts" ||
        fileName === "platform_storage_kernel_read_surface_model.ts" ||
        fileName === "platform_storage_kernel_proof_active_views_model.ts" ||
        fileName === "platform_storage_kernel_proof_active_view_reads_model.ts" ||
        fileName === "platform_storage_kernel_proof_read_receipts_model.ts" ||
        fileName === "platform_storage_kernel_proof_receipt_refs_model.ts" ||
        fileName === "platform_storage_kernel_proof_receipt_ref_reads_model.ts" ||
        fileName === "platform_storage_kernel_proof_receipt_ref_read_receipts_model.ts" ||
        fileName === "platform_storage_kernel_proof_views_model.ts" ||
        fileName === "platform_storage_kernel_proof_view_reads_model.ts" ||
        fileName === "platform_storage_kernel_proof_receipts_model.ts" ||
        fileName === "platform_storage_kernel_proof_surface_refs_model.ts" ||
        fileName === "platform_storage_kernel_active_view.ts" ||
        fileName.startsWith("platform_storage_kernel_active_view_") ||
        fileName === "platform_storage_kernel_active_view_read.ts" ||
        fileName.startsWith("platform_storage_kernel_active_view_read_") ||
        fileName.startsWith("platform_storage_kernel_active_view_read_receipt_ref") ||
        fileName.startsWith("platform_storage_kernel_active_view_read_receipt_")
      )
      .sort();

    assert.deepEqual(recursiveProofModules, []);
  });

  it("keeps StorageKernel tests in an organized test partition", () => {
    const violations: string[] = [];
    for (const [fileName, budget] of Object.entries(PLATFORM_KERNEL_TEST_LINE_BUDGETS)) {
      const filePath = join(process.cwd(), "packages", "shared", "src", fileName);
      const lineCount = sourceLineCount(readFileSync(filePath, "utf8"));
      if (lineCount > budget) {
        violations.push(`${fileName} has ${lineCount} lines; split test responsibilities before exceeding ${budget}`);
      }
    }

    const datasetKernelTest = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel.test.ts"),
      "utf8"
    );
    const storageTestFiles = readdirSync(join(process.cwd(), "packages", "shared", "src", "platform_storage_kernel"))
      .filter((fileName) => fileName.endsWith(".test.ts"))
      .sort();

    assert.deepEqual(violations, []);
    assert.deepEqual(storageTestFiles, [
      "database_graph.test.ts",
      "database_integrity.test.ts",
      "database_read_plans.test.ts",
      "database_read_results.test.ts",
      "projection_catalog.test.ts",
      "read_surface_refs.test.ts",
      "read_surfaces.test.ts",
      "ref_update_ledgers.test.ts",
      "rollback_manifests.test.ts",
      "transaction_ledgers.test.ts",
      "transaction_records.test.ts",
      "transaction_refs.test.ts",
      "transaction_views.test.ts",
      "trust_gates.test.ts"
    ]);
    assert.doesNotMatch(datasetKernelTest, /derives StorageKernel transaction records/);
    assert.doesNotMatch(datasetKernelTest, /compact stable pointers/);
    assert.doesNotMatch(datasetKernelTest, /audits StorageKernel database relation graph dependency cycles/);
  });

  it("keeps PlatformCore runtime-system tests in a dedicated partition", () => {
    const testRoot = join(
      process.cwd(),
      "apps",
      "api",
      "src",
      "presets",
      "core",
      "platform_core_runtime_system"
    );
    const rootTestFile = join(
      process.cwd(),
      "apps",
      "api",
      "src",
      "presets",
      "core",
      "platform_core_runtime_system.test.ts"
    );
    const testFiles = readdirSync(testRoot).filter((fileName) =>
      fileName.endsWith(".test.ts") || fileName === "test_support.ts"
    ).sort();
    const violations: string[] = [];

    for (const [fileName, budget] of Object.entries(PLATFORM_CORE_RUNTIME_SYSTEM_TEST_LINE_BUDGETS)) {
      const filePath = join(testRoot, fileName);
      const lineCount = sourceLineCount(readFileSync(filePath, "utf8"));
      if (lineCount > budget) {
        violations.push(`platform_core_runtime_system/${fileName} has ${lineCount} lines; split runtime-system test responsibilities before exceeding ${budget}`);
      }
    }

    assert.equal(existsSync(rootTestFile), false);
    assert.deepEqual(testFiles, Object.keys(PLATFORM_CORE_RUNTIME_SYSTEM_TEST_LINE_BUDGETS).sort());
    assert.deepEqual(violations, []);
  });

  it("keeps DatasetKernel persistence proof tests partitioned by proof phase", () => {
    const testRoot = join(process.cwd(), "apps", "api", "src", "core", "persistence");
    const testFiles = readdirSync(testRoot).filter((fileName) =>
      fileName.endsWith(".test.ts") &&
      (
        fileName === "platform_dataset_kernel_read_planner.test.ts" ||
        fileName === "platform_dataset_kernel_commit_gateway.test.ts" ||
        fileName === "platform_dataset_kernel_publish_inventory_projection.test.ts" ||
        fileName === "platform_dataset_kernel_repair_docket.test.ts" ||
        fileName === "platform_dataset_kernel_repair_review_external_reference.test.ts" ||
        fileName === "platform_dataset_kernel_repair_review_lifecycle.test.ts" ||
        fileName.startsWith("platform_dataset_kernel_repair_dispatcher") ||
        fileName.startsWith("platform_dataset_kernel_projection_reader")
      )
    ).sort();
    const violations: string[] = [];

    for (const [fileName, budget] of Object.entries(PLATFORM_DATASET_KERNEL_PERSISTENCE_TEST_LINE_BUDGETS)) {
      const filePath = join(testRoot, fileName);
      const lineCount = sourceLineCount(readFileSync(filePath, "utf8"));
      if (lineCount > budget) {
        violations.push(`${fileName} has ${lineCount} lines; split persistence proof tests before exceeding ${budget}`);
      }
    }

    assert.deepEqual(testFiles, Object.keys(PLATFORM_DATASET_KERNEL_PERSISTENCE_TEST_LINE_BUDGETS).sort());
    assert.deepEqual(violations, []);
  });

  it("keeps DatasetKernel route tests in focused route partitions", () => {
    const testRoot = join(process.cwd(), "apps", "api", "src", "routes");
    const testFiles = readdirSync(testRoot).filter((fileName) =>
      fileName.endsWith(".test.ts") && fileName.startsWith("persistence_dataset_kernel_")
    ).sort();
    const violations: string[] = [];

    for (const [fileName, budget] of Object.entries(PLATFORM_DATASET_KERNEL_ROUTE_TEST_LINE_BUDGETS)) {
      const filePath = join(testRoot, fileName);
      const lineCount = sourceLineCount(readFileSync(filePath, "utf8"));
      if (lineCount > budget) {
        violations.push(`${fileName} has ${lineCount} lines; split DatasetKernel route tests before exceeding ${budget}`);
      }
    }

    assert.deepEqual(testFiles, Object.keys(PLATFORM_DATASET_KERNEL_ROUTE_TEST_LINE_BUDGETS).sort());
    assert.deepEqual(violations, []);
  });
});
