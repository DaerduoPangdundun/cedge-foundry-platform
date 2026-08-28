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
  PRODUCT_STORAGE_KERNEL_SUBMODULE_IMPORT_PATTERN,
  PRODUCT_SURFACE_ROOTS,
  PROVIDER_INTERNAL_UTILS,
  PROVIDER_RUNTIME_PRIMITIVES,
  READ_MODEL_EXPORTS_BY_PROVIDER,
  SHARED_KERNEL_INTERNAL_IMPORT_PATTERN,
  SHARED_STORAGE_KERNEL_SUBMODULE_IMPORT_PATTERN,
  existsSync,
  join,
  readFileSync,
  readdirSync,
  relative,
  sourceFiles,
  sourceLineCount,
  storageKernelCatalogArchitectureSources
} from "./_architecture_helpers.js";

describe("platform kernel product boundary architecture", () => {
  it("keeps public contracts on named DatasetKernel read-model shapes", () => {
    const violations: string[] = [];
    for (const file of sourceFiles(join(process.cwd(), "packages", "shared", "src"))) {
      const relativeFile = relative(process.cwd(), file);
      if (relativeFile.endsWith("platform_dataset_kernel_core.ts")) {
        continue;
      }
      const source = readFileSync(file, "utf8");
      if (/PlatformDatasetKernelReadModel\s*&\s*\{/.test(source)) {
        violations.push(`${relativeFile} expands PlatformDatasetKernelReadModel; use a named kernel read-model type`);
      }
    }

    assert.deepEqual(violations, []);
  });

  it("keeps shared domain modules on the public kernel barrels", () => {
    const violations: string[] = [];
    for (const file of sourceFiles(join(process.cwd(), "packages", "shared", "src"))) {
      const relativeFile = relative(process.cwd(), file);
      const fileName = relativeFile.split(/[\\/]/).at(-1) ?? relativeFile;
      if (KERNEL_INTERNAL_MODULE_PREFIXES.some((prefix) => fileName.startsWith(prefix))) {
        continue;
      }
      if (
        relativeFile.includes(`${join("packages", "shared", "src", "platform_storage_kernel")}`) ||
        relativeFile.includes(`${join("packages", "shared", "src", "platform_dataset_kernel_architecture")}`) ||
        relativeFile.includes(`${join("packages", "shared", "src", "platform_dataset_kernel_contract")}`)
      ) {
        continue;
      }
      const source = readFileSync(file, "utf8");
      if (SHARED_KERNEL_INTERNAL_IMPORT_PATTERN.test(source)) {
        violations.push(`${relativeFile} imports an internal DatasetKernel/MirrorKernel module; use the public kernel barrel`);
      }
      if (SHARED_STORAGE_KERNEL_SUBMODULE_IMPORT_PATTERN.test(source)) {
        violations.push(`${relativeFile} imports a StorageKernel submodule; use the public storage-kernel barrel`);
      }
    }

    assert.deepEqual(violations, []);
  });

  it("keeps system summary on the platform storage catalog read model", () => {
    const runtimeTypes = readFileSync(join(process.cwd(), "packages", "shared", "src", "runtime.ts"), "utf8");
    const coreRuntimeSystem = readFileSync(
      join(process.cwd(), "apps", "api", "src", "presets", "core", "platform_core_runtime_system.ts"),
      "utf8"
    );
    const runtimeCapabilitiesPanel = readFileSync(
      join(process.cwd(), "apps", "foundry-web", "src", "features", "control-panel", "panels", "RuntimeCapabilitiesPanel.tsx"),
      "utf8"
    );
    assert.match(runtimeTypes, /\bPlatformStorageKernelCatalogReadModel\b/);
    assert.match(runtimeTypes, /\bkernelCatalog\?: PlatformStorageKernelCatalogReadModel;/);
    assert.match(runtimeTypes, /\bPlatformStorageKernelPrimitiveProjectionAudit\b/);
    assert.match(runtimeTypes, /\bkernelProjectionAudit\?: PlatformStorageKernelPrimitiveProjectionAudit;/);
    assert.match(runtimeTypes, /\bPlatformStorageKernelReadSurfaceRuntimeSummary\b/);
    assert.match(runtimeTypes, /\bkernelReadSurface\?: PlatformStorageKernelReadSurfaceRuntimeSummary;/);
    assert.match(runtimeTypes, /from "\.\/platform_storage_kernel\.js"/);
    assert.match(coreRuntimeSystem, /\bplatformStorageKernelCatalogReadModel\(\)/);
    assert.match(coreRuntimeSystem, /\bkernelProjectionAudit:\s*kernelCatalog\.projectionIntegrity/);
    assert.match(coreRuntimeSystem, /\bplatformStorageKernelReadSurfaceRuntimeSummary\(\)/);
    assert.match(coreRuntimeSystem, /\bkernelReadSurface:\s*platformStorageKernelReadSurfaceRuntimeSummary\(\)/);
    assert.doesNotMatch(runtimeTypes, /\bkernelCatalog\?: PlatformStorageKernelCatalog;/);
    assert.match(coreRuntimeSystem, /from "#shared\/platform-storage-kernel"/);
    assert.doesNotMatch(coreRuntimeSystem, /\bkernelCatalog:\s*platformStorageKernelCatalog\(\)/);
    assert.match(runtimeCapabilitiesPanel, /\bcatalog\.capabilities\.map\(\(capability\)/);
    assert.match(runtimeCapabilitiesPanel, /\bid: capability\.id\b/);
    assert.match(runtimeCapabilitiesPanel, /\benabled: capability\.status === "ready"/);
    assert.doesNotMatch(runtimeCapabilitiesPanel, /\bid: catalog\.id\b/);
    assert.doesNotMatch(runtimeCapabilitiesPanel, /\bid: item\.id\b/);
    assert.doesNotMatch(runtimeCapabilitiesPanel, /\$\{catalog\.kind\}\.\$\{item\.catalog\}/);
    assert.doesNotMatch(runtimeCapabilitiesPanel, /\bcatalog\.coverage\.status\b/);
  });

  it("keeps runtime plugin registry reads on StorageKernel metadata helpers", () => {
    const runtimeTypes = readFileSync(join(process.cwd(), "packages", "shared", "src", "runtime.ts"), "utf8");
    const pluginSummary = readFileSync(
      join(process.cwd(), "apps", "api", "src", "core", "runtime", "platform_runtime_plugin_summary.ts"),
      "utf8"
    );

    assert.match(runtimeTypes, /RuntimePluginsStorageKernelMetadata/);
    assert.match(runtimeTypes, /runtimePluginsStorageMetadata/);
    assert.match(runtimeTypes, /surfaceId:\s*"runtime\.plugins"/);
    assert.match(runtimeTypes, /readerId:\s*"platform-runtime\.plugins"/);
    assert.match(pluginSummary, /runtimePluginsStorageMetadata/);
    assert.doesNotMatch(pluginSummary, /platformStorageKernelReadSurfaceContract/);
  });

  it("keeps Global Search read-surface metadata out of the runtime-system monolith", () => {
    const coreRuntimeSystem = readFileSync(
      join(process.cwd(), "apps", "api", "src", "presets", "core", "platform_core_runtime_system.ts"),
      "utf8"
    );
    const datasetKernelMetadata = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel_metadata.ts"),
      "utf8"
    );
    const apiGlobalSearchStorageHelper = join(
      process.cwd(),
      "apps",
      "api",
      "src",
      "presets",
      "core",
      "platform_core_runtime_system",
      "global_search_storage.ts"
    );

    assert.match(coreRuntimeSystem, /platformDatasetKernelGlobalSearchStorageMetadata as platformSearchStorageMetadata/);
    assert.match(datasetKernelMetadata, /platformDatasetKernelGlobalSearchStorageMetadata/);
    assert.match(datasetKernelMetadata, /platformStorageKernelReadSurfaceContract/);
    assert.match(datasetKernelMetadata, /surfaceId:\s*"global-search\.results"/);
    assert.match(datasetKernelMetadata, /readerId:\s*"platform-core-runtime\.search"/);
    assert.equal(existsSync(apiGlobalSearchStorageHelper), false);
    assert.doesNotMatch(coreRuntimeSystem, /global_search_storage\.js/);
    assert.doesNotMatch(coreRuntimeSystem, /platformStorageKernelReadSurfaceContract/);
    assert.doesNotMatch(coreRuntimeSystem, /surfaceId:\s*"global-search\.results"/);
    assert.doesNotMatch(coreRuntimeSystem, /readerId:\s*"platform-core-runtime\.search"/);
  });

  it("keeps product surfaces on provider adapter helpers instead of hand-built kernel envelopes", () => {
    const violations: string[] = [];
    for (const root of PRODUCT_SURFACE_ROOTS) {
      const absoluteRoot = join(process.cwd(), root);
      if (!existsSync(absoluteRoot)) {
        continue;
      }
      for (const file of sourceFiles(absoluteRoot)) {
        if (isCoreKernelImplementationSource(file)) {
          continue;
        }
        const source = readFileSync(file, "utf8");
        for (const primitive of PRODUCT_KERNEL_PRIMITIVES) {
          const pattern = new RegExp(`\\b${primitive}\\s*\\(`);
          if (pattern.test(source)) {
            violations.push(`${relative(process.cwd(), file)} calls ${primitive}; use a dataset-kernel provider helper instead`);
          }
        }
        for (const primitive of PRODUCT_KERNEL_CATALOG_PRIMITIVES) {
          const pattern = new RegExp(`\\b${primitive}\\s*\\(`);
          if (pattern.test(source)) {
            violations.push(`${relative(process.cwd(), file)} calls ${primitive}; use platformStorageKernelCatalogReadModel for product-facing storage catalog payloads`);
          }
        }
        for (const reference of PRODUCT_KERNEL_INTERNAL_REFERENCES) {
          if (source.includes(reference)) {
            violations.push(`${relative(process.cwd(), file)} references ${reference}; product surfaces should read kernel metadata from provider adapters`);
          }
        }
        if (PRODUCT_KERNEL_INTERNAL_IMPORT_PATTERN.test(source)) {
          violations.push(`${relative(process.cwd(), file)} imports an internal DatasetKernel/MirrorKernel module; use #shared/platform-dataset-kernel or #shared/platform-mirror-kernel`);
        }
        if (!/\.(test|spec)\.[tj]sx?$/.test(file) && PRODUCT_KERNEL_CATALOG_MEMBER_ACCESS_PATTERN.test(source)) {
          violations.push(`${relative(process.cwd(), file)} reads kernelCatalog dataset/mirror internals; use platform storage catalog coverage or catalogs summaries`);
        }
        if (/PlatformDatasetKernelReadModel\s*&\s*\{/.test(source)) {
          violations.push(`${relative(process.cwd(), file)} expands PlatformDatasetKernelReadModel; use a named kernel read-model type`);
        }
      }
    }

    assert.deepEqual(violations, []);
  });

  it("keeps product surfaces on StorageKernel read surfaces instead of proof-chain internals", () => {
    const violations: string[] = [];
    for (const root of PRODUCT_SURFACE_ROOTS) {
      const absoluteRoot = join(process.cwd(), root);
      if (!existsSync(absoluteRoot)) {
        continue;
      }
      for (const file of sourceFiles(absoluteRoot)) {
        if (isCoreKernelImplementationSource(file)) {
          continue;
        }
        if (/\.(test|spec)\.[tj]sx?$/.test(file)) {
          continue;
        }
        const source = readFileSync(file, "utf8");
        if (PRODUCT_STORAGE_KERNEL_SUBMODULE_IMPORT_PATTERN.test(source)) {
          violations.push(`${relative(process.cwd(), file)} imports a StorageKernel submodule; use #shared/platform-storage-kernel`);
        }
        if (PRODUCT_STORAGE_KERNEL_PROOF_CHAIN_IMPORT_PATTERN.test(source)) {
          violations.push(`${relative(process.cwd(), file)} imports a StorageKernel proof-chain module; use #shared/platform-storage-kernel and PlatformStorageKernelReadSurface`);
        }
        if (PRODUCT_STORAGE_KERNEL_PROOF_CHAIN_SYMBOL_PATTERN.test(source)) {
          violations.push(`${relative(process.cwd(), file)} references a StorageKernel proof-chain symbol; consume PlatformStorageKernelReadSurface instead`);
        }
      }
    }

    assert.deepEqual(violations, []);
  });

  it("keeps mirror-governance ownership inside MirrorKernel adapters", () => {
    const mirrorRuntime = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_mirror_kernel_runtime.ts"),
      "utf8"
    );
    const mirrorDataConnection = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_mirror_kernel_data_connection.ts"),
      "utf8"
    );

    assert.match(mirrorRuntime, /PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS/);
    assert.match(mirrorRuntime, /tableId:\s*PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS\.governance_snapshot/);
    assert.match(mirrorRuntime, /tableId:\s*PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS\.source_mirror/);
    assert.match(mirrorRuntime, /tableId:\s*PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS\.checkpoint/);
    assert.match(mirrorRuntime, /tableId:\s*PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS\.schema_governance/);
    assert.match(mirrorRuntime, /recordId:\s*platformMirrorKernelPrimitiveRecordId\("governance_snapshot"/);
    assert.match(mirrorRuntime, /recordId:\s*platformMirrorKernelPrimitiveRecordId\("source_mirror"/);
    assert.doesNotMatch(mirrorDataConnection, /PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS/);

    const violations: string[] = [];
    for (const file of sourceFiles(join(process.cwd(), "packages", "shared", "src"))) {
      const relativeFile = relative(process.cwd(), file);
      if (
        relativeFile.includes("platform_dataset_kernel_architecture") ||
        relativeFile.includes("platform_dataset_kernel_contract")
      ) {
        continue;
      }
      if (!relativeFile.includes("platform_dataset_kernel_") || relativeFile.endsWith("platform_dataset_kernel_data_connection.ts")) {
        continue;
      }
      const source = readFileSync(file, "utf8");
      for (const primitive of DATASET_KERNEL_MIRROR_OWNERSHIP_PRIMITIVES) {
        if (source.includes(primitive)) {
          violations.push(`${relativeFile} references ${primitive}; keep MirrorKernel ownership in platform_mirror_kernel_* adapters`);
        }
      }
    }

    assert.deepEqual(violations, []);
  });

  it("keeps provider read-model capability aligned with exported read-model adapters", () => {
    const violations: string[] = [];
    for (const adapter of PLATFORM_DATASET_KERNEL_PROVIDER_ADAPTERS) {
      const modulePath = join(process.cwd(), "packages", "shared", "src", `${adapter.module}.ts`);
      const source = readFileSync(modulePath, "utf8");
      const expectedExports = READ_MODEL_EXPORTS_BY_PROVIDER[adapter.provider];
      assert.ok(expectedExports, `${adapter.provider} must declare expected read-model exports in the architecture guard`);
      const exportsReadModel = expectedExports.some((helper) => {
        const pattern = new RegExp(`\\bexport function ${helper}\\b`);
        return pattern.test(source);
      });
      const advertisesReadModel = adapter.capabilities.includes("read_model");
      if (exportsReadModel !== advertisesReadModel) {
        violations.push(`${adapter.provider} read_model capability=${advertisesReadModel} but ${adapter.module} exportsReadModel=${exportsReadModel}`);
      }
    }

    assert.deepEqual(violations, []);
  });
});

function isCoreKernelImplementationSource(file: string): boolean {
  const relativeFile = relative(process.cwd(), file);
  const corePersistenceKernelRoot = join("apps", "api", "src", "core", "persistence");
  return [
    "platform_dataset_kernel_",
    "platform_mirror_kernel_",
    "platform_storage_kernel_"
  ].some((prefix) => relativeFile.startsWith(join(corePersistenceKernelRoot, prefix)));
}
