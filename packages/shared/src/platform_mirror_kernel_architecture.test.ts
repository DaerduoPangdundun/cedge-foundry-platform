import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { PLATFORM_MIRROR_KERNEL_CONTRACT } from "./platform_mirror_kernel_core.js";
import {
  PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS,
  platformMirrorKernelProviderRegistryCoverage
} from "./platform_mirror_kernel_registry.js";

const MIRROR_KERNEL_MODULE_LINE_BUDGETS: Record<string, number> = {
  "platform_mirror_kernel.ts": 1200,
  "platform_mirror_kernel_core.ts": 1200,
  "platform_mirror_kernel_data_connection.ts": 1200,
  "platform_mirror_kernel_dataset_transactions.ts": 1200,
  "platform_mirror_kernel_registry.ts": 1200,
  "platform_mirror_kernel_runtime.ts": 1200
};

describe("platform mirror kernel architecture", () => {
  it("keeps MirrorKernel core free of provider implementation imports", () => {
    const coreSource = readFileSync(join(process.cwd(), "packages", "shared", "src", "platform_mirror_kernel_core.ts"), "utf8");

    assert.doesNotMatch(coreSource, /from "\.\/data_connection\.js"/);
    assert.doesNotMatch(coreSource, /from "\.\/platform_mirror_kernel_data_connection\.js"/);
    assert.doesNotMatch(coreSource, /from "\.\/platform_mirror_kernel_dataset_transactions\.js"/);
    assert.doesNotMatch(coreSource, /from "\.\/platform_mirror_kernel_registry\.js"/);
    assert.doesNotMatch(coreSource, /from "\.\/platform_mirror_kernel_runtime\.js"/);
    assert.doesNotMatch(coreSource, /PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS/);
  });

  it("keeps MirrorKernel production modules within architecture budgets", () => {
    const violations: string[] = [];
    for (const [fileName, budget] of Object.entries(MIRROR_KERNEL_MODULE_LINE_BUDGETS)) {
      const filePath = join(process.cwd(), "packages", "shared", "src", fileName);
      const lineCount = sourceLineCount(readFileSync(filePath, "utf8"));
      if (lineCount > budget) {
        violations.push(`${fileName} has ${lineCount} lines; split responsibilities before exceeding ${budget}`);
      }
    }

    assert.deepEqual(violations, []);
  });

  it("keeps the provider registry aligned with the mirror kernel contract", () => {
    assert.deepEqual(platformMirrorKernelProviderRegistryCoverage(), {
      missingProviders: [],
      extraProviders: []
    });
    assert.deepEqual(
      PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS.map((adapter) => adapter.provider),
      PLATFORM_MIRROR_KERNEL_CONTRACT.providers
    );
    for (const adapter of PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS) {
      assert.deepEqual(adapter.capabilities, PLATFORM_MIRROR_KERNEL_CONTRACT.owns);
    }
  });

  it("keeps MirrorKernel providers in dedicated mirror kernel modules", () => {
    const mirrorModules = PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS.map((adapter) => adapter.module);

    for (const adapter of PLATFORM_MIRROR_KERNEL_PROVIDER_ADAPTERS) {
      assert.ok(adapter.module.startsWith("platform_mirror_kernel_"));
      assert.ok(existsSync(join(process.cwd(), "packages", "shared", "src", `${adapter.module}.ts`)));
    }
    assert.equal(new Set(mirrorModules).size, mirrorModules.length);
  });

  it("keeps MirrorKernel provider envelopes on the runtime builder", () => {
    const dataConnectionSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_mirror_kernel_data_connection.ts"),
      "utf8"
    );

    assert.doesNotMatch(dataConnectionSource, /PLATFORM_MIRROR_KERNEL_VERSION/);
    assert.doesNotMatch(dataConnectionSource, /platformMirrorKernelProviderAdapterManifests/);
    assert.match(dataConnectionSource, /platformMirrorKernelGovernanceSnapshotFromProvider/);
  });

  it("keeps Data Connection mirror read-surface metadata on MirrorKernel", () => {
    const dataConnectionKernelSource = readFileSync(
      join(process.cwd(), "packages", "shared", "src", "platform_mirror_kernel_data_connection.ts"),
      "utf8"
    );
    const mirrorDatasetStore = readFileSync(
      join(process.cwd(), "apps", "api", "src", "data_connection", "storage", "mirror_dataset_store.ts"),
      "utf8"
    );

    assert.match(dataConnectionKernelSource, /platformMirrorKernelDataConnectionReadSurfaceMetadata/);
    assert.match(dataConnectionKernelSource, /platformMirrorKernelDataConnectionWithActiveView/);
    assert.match(dataConnectionKernelSource, /platformStorageKernelReadSurfaceContract/);
    assert.match(mirrorDatasetStore, /platformMirrorKernelDataConnectionReadSurfaceMetadata/);
    assert.match(mirrorDatasetStore, /platformMirrorKernelDataConnectionWithActiveView/);
    assert.doesNotMatch(mirrorDatasetStore, /platformStorageKernelReadSurfaceContract/);
    assert.doesNotMatch(mirrorDatasetStore, /surfaceId:\s*"data-connection\.mirrored-dataset\.rows"/);
    assert.doesNotMatch(mirrorDatasetStore, /readerId:\s*"data-connection\.mirror-dataset\.read"/);
    assert.doesNotMatch(mirrorDatasetStore, /kernel:\s*options\.activeView\s*\?\s*\{\s*\.\.\.kernel,\s*activeView:\s*options\.activeView/);
    assert.doesNotMatch(mirrorDatasetStore, /\.\.\.\(options\.activeView\s*\?\s*\{\s*activeView:\s*options\.activeView/);
  });

  it("keeps Data Connection mirror writes on the MirrorKernel DatasetKernel transaction bridge", () => {
    const mirrorDatasetStore = readFileSync(
      join(process.cwd(), "apps", "api", "src", "data_connection", "storage", "mirror_dataset_store.ts"),
      "utf8"
    );
    const mirrorProjection = readFileSync(
      join(process.cwd(), "apps", "api", "src", "data_connection", "sync", "mirror_projection.ts"),
      "utf8"
    );

    // The generation-backed store is intentionally read-only. Mirror writes
    // are assembled only by the projection publisher, then activation and the
    // DatasetKernel transaction are committed in one final writeBatch.
    assert.doesNotMatch(mirrorDatasetStore, /platformMirrorKernelDatasetTransactionProjectionFromDataConnectionMirror/);
    assert.doesNotMatch(mirrorDatasetStore, /platformDatasetKernelWriteProjectionFromDataConnectionMirror/);
    assert.doesNotMatch(mirrorDatasetStore, /persistence\.writeBatch/);

    assert.match(mirrorProjection, /platformMirrorKernelDatasetTransactionProjectionFromDataConnectionMirror/);
    assert.doesNotMatch(mirrorProjection, /platformDatasetKernelWriteProjectionFromDataConnectionMirror/);
    assert.match(mirrorProjection, /kind:\s*"data-connection\.mirror-generation\.activate"/);
    assert.match(mirrorProjection, /platformDatasetKernelStreamingProjectionPublishWriteOperations/);
    assert.match(mirrorProjection, /await persistence\.writeBatch[\s\S]*finalOperations/);
  });

  it("keeps MirrorKernel on its own public package surface", () => {
    const packageJson = JSON.parse(readFileSync(join(process.cwd(), "packages", "shared", "package.json"), "utf8")) as {
      exports?: Record<string, { types?: string; default?: string }>;
    };
    assert.deepEqual(packageJson.exports?.["./platform-mirror-kernel"], {
      types: "./dist/platform_mirror_kernel.d.ts",
      default: "./dist/platform_mirror_kernel.js"
    });

    const mirrorBarrel = readFileSync(join(process.cwd(), "packages", "shared", "src", "platform_mirror_kernel.ts"), "utf8");
    const mirrorBarrelStatements = mirrorBarrel
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    assert.deepEqual(mirrorBarrelStatements, [
      "export * from \"./platform_kernel_catalog.js\";",
      "export * from \"./platform_mirror_kernel_core.js\";",
      "export * from \"./platform_mirror_kernel_data_connection.js\";",
      "export * from \"./platform_mirror_kernel_dataset_transactions.js\";",
      "export * from \"./platform_mirror_kernel_registry.js\";",
      "export * from \"./platform_mirror_kernel_runtime.js\";"
    ]);

    const datasetBarrel = readFileSync(join(process.cwd(), "packages", "shared", "src", "platform_dataset_kernel.ts"), "utf8");
    assert.match(datasetBarrel, /export \* from "\.\/platform_mirror_kernel\.js";/);
    assert.doesNotMatch(datasetBarrel, /platform_mirror_kernel_core/);
    assert.doesNotMatch(datasetBarrel, /platform_mirror_kernel_data_connection/);

    const aliasExpectations: Array<[string, string]> = [
      ["tsconfig.json", "packages/shared/src/platform_mirror_kernel.ts"],
      ["tsconfig.node.json", "packages/shared/src/platform_mirror_kernel.ts"],
      [join("apps", "api", "tsconfig.json"), "packages/shared/dist/platform_mirror_kernel.d.ts"]
    ];
    for (const [configPath, target] of aliasExpectations) {
      const config = JSON.parse(readFileSync(join(process.cwd(), configPath), "utf8")) as {
        compilerOptions?: { paths?: Record<string, string[]> };
      };
      assert.deepEqual(config.compilerOptions?.paths?.["#shared/platform-mirror-kernel"], [target]);
    }

    const apiPackage = JSON.parse(readFileSync(join(process.cwd(), "apps", "api", "package.json"), "utf8")) as {
      imports?: Record<string, { types?: string; default?: string }>;
    };
    assert.deepEqual(apiPackage.imports?.["#shared/platform-mirror-kernel"], {
      types: "@foundry-platform/shared/platform-mirror-kernel",
      default: "@foundry-platform/shared/platform-mirror-kernel"
    });
  });
});

function sourceLineCount(source: string): number {
  const trimmed = source.trimEnd();
  return trimmed ? trimmed.split(/\r?\n/).length : 0;
}
