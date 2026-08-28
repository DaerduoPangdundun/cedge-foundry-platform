import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformPluginDescriptor, PlatformPluginSummary } from "../plugins/platform_plugins.js";
import type { PlatformRuntimeServices } from "./platform_runtime_services.js";
import { composePlatformRuntime } from "./platform_runtime_composition.js";
import { buildRuntimePluginsResponse } from "./platform_runtime_plugin_summary.js";

describe("platform runtime plugin summary", () => {
  it("projects plugin registry status onto a StorageKernel read surface", () => {
    const runtime = runtimeStub();
    const plugin: PlatformPluginDescriptor = {
      id: "marketplace-installed-plugin",
      title: { default: "Marketplace Installed Plugin" },
      capabilities: [{
        id: "plugin.marketplaceInstalled",
        title: { default: "Marketplace Installed" },
        category: "core"
      }]
    };
    const summary: PlatformPluginSummary = {
      id: plugin.id,
      title: plugin.title,
      capabilityIds: ["plugin.marketplaceInstalled"],
      routeIds: [],
      businessCapabilityIds: []
    };

    const response = buildRuntimePluginsResponse({
      runtime,
      plugins: [summary],
      pluginDescriptors: [plugin],
      pluginRegistry: {
        ok: true,
        kind: "platform_plugin_registry",
        version: "test",
        source: "app/.platform/plugins/registry.json",
        loadedAt: "2026-06-25T00:00:00.000Z",
        configuredPluginIds: [plugin.id],
        enabledPluginIds: [plugin.id],
        loadedPluginIds: [plugin.id],
        registeredRuntimePresetIds: [],
        diagnostics: []
      }
    });

    assert.equal(response.storage?.readSurface.surfaceId, "runtime.plugins");
    assert.equal(response.storage?.readSurface.readerId, "platform-runtime.plugins");
    assert.equal(response.storage?.registrySource, "app/.platform/plugins/registry.json");
    assert.equal(response.storage?.configuredPluginCount, 1);
    assert.equal(response.storage?.loadedPluginCount, 1);
  });
});

function runtimeStub() {
  const services = {} as PlatformRuntimeServices;
  const composition = composePlatformRuntime({ services });
  return {
    id: "test-runtime",
    title: "Test Runtime",
    services,
    capabilities: composition.capabilities,
    metadata: async () => {
      throw new Error("not used");
    },
    rebuildIndexes: async () => undefined
  };
}
