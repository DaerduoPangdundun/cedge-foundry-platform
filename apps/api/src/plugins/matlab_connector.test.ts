import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";
import { loadPlatformPluginRegistry } from "../core/plugins/platform_plugin_registry.js";
import { sourcePluginManifest } from "../core/plugins/platform_plugin_registry.test_support.js";
import { createDataConnectionConnectorRegistry } from "../data_connection/connectors/registry.js";

describe("MATLAB connector plugin", () => {
  it("loads through the plugin registry and contributes the MATLAB connector adapter", async () => {
    const registry = await loadPlatformPluginRegistry({
      appRoot: process.cwd(),
      manifest: sourcePluginManifest(await loadDocumentedMatlabPluginManifest())
    });

    assert.deepEqual(registry.diagnostics.filter((diagnostic) => diagnostic.level === "error"), []);
    const plugin = registry.plugins[0];
    assert.equal(plugin?.id, "matlab-connector");
    assert.equal(plugin?.sourceSystem?.id, "matlab");

    const adapters = plugin?.dataConnectionConnectorAdapters?.({} as PlatformRuntime) ?? [];
    const connectorRegistry = createDataConnectionConnectorRegistry({ adapters });
    const manifest = connectorRegistry.manifests[0];
    assert.equal(manifest?.id, "platform.matlab");
    assert.equal(manifest?.sourceTypeId, "matlab-engine");
    assert.equal(manifest?.runtime.placement, "connector_service");
    assert.equal(manifest?.operations.includes("previewRecords"), true);
    assert.equal(manifest?.operations.includes("runSync"), true);
  });
});

async function loadDocumentedMatlabPluginManifest(): Promise<unknown> {
  return JSON.parse(await readFile(
    join(process.cwd(), "docs/connectors/matlab/platform-plugin-registry.example.json"),
    "utf8"
  )) as unknown;
}
