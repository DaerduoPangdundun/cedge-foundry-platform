import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  installPlatformPluginRegistryEntry,
  loadPlatformPluginRegistry,
  PLATFORM_PLUGIN_REGISTRY_MAX_BYTES,
  PLATFORM_PLUGIN_REGISTRY_PATH_ENV,
  platformPluginRegistryManifestPath,
  resolveDefaultPlatformPluginRegistryAppRoot
} from "./platform_plugin_registry.js";

describe("platform plugin registry app root resolution", () => {
  it("uses PLATFORM_APP_ROOT when loading the default plugin registry", async () => {
    const appRoot = await createRegistryAppRoot("env-plugin");
    const originalAppRoot = process.env.PLATFORM_APP_ROOT;
    try {
      process.env.PLATFORM_APP_ROOT = appRoot;
      const registry = await loadPlatformPluginRegistry();

      assert.equal(resolveDefaultPlatformPluginRegistryAppRoot(), appRoot);
      assert.equal(registry.source, platformPluginRegistryManifestPath(appRoot));
      assert.deepEqual(registry.manifest.plugins.map((plugin) => plugin.id), ["env-plugin"]);
      assert.deepEqual(registry.plugins, []);
      assert.equal(registry.diagnostics[0]?.code, "plugin_disabled");
    } finally {
      restoreEnv("PLATFORM_APP_ROOT", originalAppRoot);
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("resolves appRoot plugin modules from the resolved registry app root", async () => {
    const appRoot = await createRegistryAppRoot("env-loaded-plugin", true);
    const originalAppRoot = process.env.PLATFORM_APP_ROOT;
    try {
      process.env.PLATFORM_APP_ROOT = appRoot;
      const registry = await loadPlatformPluginRegistry();

      assert.equal(registry.source, platformPluginRegistryManifestPath(appRoot));
      assert.deepEqual(registry.diagnostics.filter((diagnostic) => diagnostic.level === "error"), []);
      assert.deepEqual(registry.plugins.map((plugin) => plugin.id), ["env-loaded-plugin"]);
    } finally {
      restoreEnv("PLATFORM_APP_ROOT", originalAppRoot);
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("uses an explicit registry path without replacing the default registry file", async () => {
    const appRoot = await createRegistryAppRoot("default-disabled-plugin");
    const overrideManifest = join(appRoot, "windchill-registry.example.json");
    await writePluginModule(appRoot, "override-loaded-plugin");
    await writePluginRegistry(overrideManifest, "override-loaded-plugin", true);
    try {
      const registry = await loadPlatformPluginRegistry({
        appRoot,
        manifestPath: overrideManifest
      });

      assert.equal(registry.source, overrideManifest);
      assert.deepEqual(registry.diagnostics.filter((diagnostic) => diagnostic.level === "error"), []);
      assert.deepEqual(registry.plugins.map((plugin) => plugin.id), ["override-loaded-plugin"]);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("upserts enabled plugin entries into the default registry and validates the load", async () => {
    const appRoot = await createRegistryAppRoot("disabled-plugin");
    try {
      await writePluginModule(appRoot, "marketplace-installed-plugin");

      const result = await installPlatformPluginRegistryEntry({
        appRoot,
        entry: {
          id: "marketplace-installed-plugin",
          module: "appRoot:plugins/test_plugin.js",
          enabled: true
        }
      });

      assert.equal(result.source, platformPluginRegistryManifestPath(appRoot));
      assert.deepEqual(result.manifest.plugins.map((plugin) => plugin.id), [
        "disabled-plugin",
        "marketplace-installed-plugin"
      ]);
      assert.deepEqual(result.registry.plugins.map((plugin) => plugin.id), ["marketplace-installed-plugin"]);
      assert.deepEqual(result.registry.diagnostics.filter((diagnostic) => diagnostic.level === "error"), []);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("uses PLATFORM_PLUGIN_REGISTRY_PATH for local runtime activation", async () => {
    const appRoot = await createRegistryAppRoot("default-disabled-plugin");
    const overrideManifest = join(appRoot, "windchill-registry.example.json");
    const originalRegistryPath = process.env[PLATFORM_PLUGIN_REGISTRY_PATH_ENV];
    await writePluginModule(appRoot, "env-path-loaded-plugin");
    await writePluginRegistry(overrideManifest, "env-path-loaded-plugin", true);
    try {
      process.env[PLATFORM_PLUGIN_REGISTRY_PATH_ENV] = overrideManifest;

      const registry = await loadPlatformPluginRegistry({ appRoot });

      assert.equal(registry.source, overrideManifest);
      assert.deepEqual(registry.diagnostics.filter((diagnostic) => diagnostic.level === "error"), []);
      assert.deepEqual(registry.plugins.map((plugin) => plugin.id), ["env-path-loaded-plugin"]);
    } finally {
      restoreEnv(PLATFORM_PLUGIN_REGISTRY_PATH_ENV, originalRegistryPath);
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("fails closed when an explicit registry path is missing or oversized", async () => {
    const appRoot = await createRegistryAppRoot("default-disabled-plugin");
    const missing = join(appRoot, "missing-registry.json");
    const oversized = join(appRoot, "oversized-registry.json");
    try {
      await assert.rejects(
        () => loadPlatformPluginRegistry({ appRoot, manifestPath: missing }),
        /Configured platform plugin registry could not be loaded/
      );
      await writeFile(oversized, " ".repeat(PLATFORM_PLUGIN_REGISTRY_MAX_BYTES + 1));
      await assert.rejects(
        () => loadPlatformPluginRegistry({ appRoot, manifestPath: oversized }),
        /Configured platform plugin registry could not be loaded/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("walks up from the current working directory to find the platform app root", async () => {
    const appRoot = await createRegistryAppRoot("cwd-plugin");
    const originalCwd = process.cwd();
    const originalAppRoot = process.env.PLATFORM_APP_ROOT;
    try {
      delete process.env.PLATFORM_APP_ROOT;
      const nested = join(appRoot, "apps", "api", "src");
      await mkdir(nested, { recursive: true });
      process.chdir(nested);

      const registry = await loadPlatformPluginRegistry();

      assert.equal(resolveDefaultPlatformPluginRegistryAppRoot(), appRoot);
      assert.equal(registry.source, platformPluginRegistryManifestPath(appRoot));
      assert.deepEqual(registry.manifest.plugins.map((plugin) => plugin.id), ["cwd-plugin"]);
      assert.deepEqual(registry.plugins, []);
      assert.equal(registry.diagnostics[0]?.code, "plugin_disabled");
    } finally {
      process.chdir(originalCwd);
      restoreEnv("PLATFORM_APP_ROOT", originalAppRoot);
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});

async function createRegistryAppRoot(pluginId: string, enabled = false): Promise<string> {
  const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-plugin-registry-"));
  await mkdir(join(appRoot, "apps", "api"), { recursive: true });
  await mkdir(join(appRoot, "packages", "shared"), { recursive: true });
  await writeFile(join(appRoot, "apps", "api", "package.json"), "{}");
  await writeFile(join(appRoot, "packages", "shared", "package.json"), "{}");
  await mkdir(join(appRoot, "plugins"), { recursive: true });
  await writePluginModule(appRoot, pluginId);
  await mkdir(join(appRoot, ".platform", "plugins"), { recursive: true });
  await writePluginRegistry(platformPluginRegistryManifestPath(appRoot), pluginId, enabled);
  return appRoot;
}

async function writePluginModule(appRoot: string, pluginId: string): Promise<void> {
  await writeFile(join(appRoot, "plugins", "test_plugin.js"), `
export default {
  id: "${pluginId}",
  title: { default: "Test plugin" }
};
`);
}

async function writePluginRegistry(path: string, pluginId: string, enabled: boolean): Promise<void> {
  await writeFile(path, JSON.stringify({
    kind: "platform_plugin_registry",
    version: "2026-05-18.platform-plugin-registry.v1",
    plugins: [{
      id: pluginId,
      module: "appRoot:plugins/test_plugin.js",
      enabled
    }]
  }, null, 2));
}

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}
