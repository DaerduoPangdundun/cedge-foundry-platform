import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";
import { loadPlatformPluginRegistry } from "../core/plugins/platform_plugin_registry.js";
import { sourcePluginManifest } from "../core/plugins/platform_plugin_registry.test_support.js";
import { createDataConnectionConnectorRegistry } from "../data_connection/connectors/registry.js";

describe("Creo connector plugin", () => {
  it("loads through the plugin registry and contributes the Creo connector adapter", async () => {
    const registry = await loadPlatformPluginRegistry({
      appRoot: process.cwd(),
      manifest: sourcePluginManifest(await loadDocumentedCreoPluginManifest())
    });

    assert.deepEqual(registry.diagnostics.filter((diagnostic) => diagnostic.level === "error"), []);
    const plugin = registry.plugins[0];
    assert.equal(plugin?.id, "creo-connector");
    assert.equal(plugin?.sourceSystem?.id, "creo");

    const adapters = plugin?.dataConnectionConnectorAdapters?.({} as PlatformRuntime) ?? [];
    const connectorRegistry = createDataConnectionConnectorRegistry({ adapters });
    const manifest = connectorRegistry.manifests[0];
    assert.equal(manifest?.id, "platform.creo");
    assert.equal(manifest?.sourceTypeId, "ptc-creo");
    assert.equal(manifest?.runtime.placement, "connector_service");
    assert.equal(manifest?.operations.includes("previewRecords"), true);
    assert.equal(manifest?.operations.includes("writeBackRecords"), true);
    assert.equal(manifest?.capabilities.includes("native_cad_bridge"), true);
  });
});

async function loadDocumentedCreoPluginManifest(): Promise<unknown> {
  return JSON.parse(await readFile(
    join(process.cwd(), "docs/connectors/creo/platform-plugin-registry.example.json"),
    "utf8"
  )) as unknown;
}
