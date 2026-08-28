import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";
import { loadPlatformPluginRegistry } from "../core/plugins/platform_plugin_registry.js";
import { sourcePluginManifest } from "../core/plugins/platform_plugin_registry.test_support.js";
import { createDataConnectionConnectorRegistry } from "../data_connection/connectors/registry.js";

describe("Codebeamer connector plugin", () => {
  it("loads through the plugin registry and contributes the Codebeamer connector adapter", async () => {
    const registry = await loadPlatformPluginRegistry({
      appRoot: process.cwd(),
      manifest: sourcePluginManifest(await loadDocumentedCodebeamerPluginManifest())
    });

    assert.deepEqual(registry.diagnostics.filter((diagnostic) => diagnostic.level === "error"), []);
    const plugin = registry.plugins[0];
    assert.equal(plugin?.id, "codebeamer-connector");

    const adapters = plugin?.dataConnectionConnectorAdapters?.(runtimeStub()) ?? [];
    const connectorRegistry = createDataConnectionConnectorRegistry({ adapters });
    assert.equal(connectorRegistry.manifests[0]?.id, "platform.codebeamer");
    assert.equal(connectorRegistry.manifests[0]?.sourceTypeId, "codebeamer-rest");

    const catalog = await adapters[0]?.catalog("2026-06-18T00:00:00.000Z");
    assert.deepEqual(catalog?.sources, []);
    assert.deepEqual(catalog?.syncs, []);
    assert.deepEqual(catalog?.webhooks, []);
  });
});

async function loadDocumentedCodebeamerPluginManifest(): Promise<unknown> {
  return JSON.parse(await readFile(
    join(process.cwd(), "docs/connectors/codebeamer/platform-plugin-registry.example.json"),
    "utf8"
  )) as unknown;
}

function runtimeStub(): PlatformRuntime {
  return {
    id: "test-runtime",
    title: "Test Runtime",
    dataLabel: "test",
    services: {
      system: {}
    },
    capabilities: {
      list: () => []
    },
    metadata: async () => ({
      ok: true,
      kind: "platform_runtime",
      generatedAt: "2026-06-18T00:00:00.000Z",
      id: "test-runtime",
      title: { default: "Test Runtime" },
      dataLabel: "test",
      capabilities: [],
      capabilityDescriptors: [],
      businessCapabilities: [],
      preset: { id: "test-runtime", title: { default: "Test Runtime" } },
      shell: {
        workspaceName: { default: "Test workspace" },
        searchPlaceholder: { default: "Search" },
        assistName: { default: "Assist" }
      },
      sections: [],
      applications: [],
      homeActions: [],
      scenarioAssets: [],
      assetPacks: []
    }),
    rebuildIndexes: async () => undefined
  } as unknown as PlatformRuntime;
}
