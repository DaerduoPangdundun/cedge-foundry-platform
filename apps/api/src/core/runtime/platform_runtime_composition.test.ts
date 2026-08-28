import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformPluginDescriptor } from "../plugins/platform_plugins.js";
import type { PlatformRuntimeServices } from "./platform_runtime_services.js";
import {
  composePlatformRuntime,
  runtimePluginRouteContributionEnabled,
  runtimePluginState
} from "./platform_runtime_composition.js";

describe("platform runtime composition", () => {
  it("treats registry-loaded plugin descriptors as active for dynamic Marketplace installs", () => {
    const runtime = runtimeStub({
      system: systemStub()
    } as PlatformRuntimeServices);
    const plugin: PlatformPluginDescriptor = {
      id: "marketplace-installed-plugin",
      title: { default: "Marketplace Installed Plugin" },
      capabilities: [{
        id: "plugin.marketplaceInstalled",
        title: { default: "Marketplace Installed" },
        category: "core",
        routes: ["/api/marketplace-installed"]
      }],
      routes: [{
        id: "marketplace-installed-route",
        requiredCapabilityIds: ["plugin.marketplaceInstalled"],
        buildRouteEntry: () => {
          throw new Error("not used");
        }
      }]
    };

    const state = runtimePluginState(runtime, plugin);

    assert.equal(state.active, true);
    assert.equal(state.reason, "plugin descriptor is loaded from the platform plugin registry");
    assert.equal(runtimePluginRouteContributionEnabled(runtime, plugin.routes![0], plugin), true);
  });

  it("allows plugin service factories to receive already-composed runtime services", () => {
    const persistence = { marker: "persistence" };
    const baseServices = {
      system: systemStub(),
      persistence
    } as unknown as PlatformRuntimeServices;
    const plugin: PlatformPluginDescriptor = {
      id: "factory-plugin",
      title: { default: "Factory plugin" },
      services: (services) => ({
        writeProposals: {
          list: async () => [],
          create: async () => {
            assert.equal(services.persistence, persistence);
            throw new Error("not used");
          },
          get: async () => {
            throw new Error("not used");
          },
          approve: async () => {
            throw new Error("not used");
          },
          reject: async () => {
            throw new Error("not used");
          },
          withdraw: async () => {
            throw new Error("not used");
          }
        }
      })
    };

    const composition = composePlatformRuntime({
      services: baseServices,
      plugins: [plugin]
    });

    assert.equal(composition.services.persistence, persistence);
    assert.ok(composition.services.writeProposals);
  });
});

function runtimeStub(services: PlatformRuntimeServices) {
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

function systemStub(): PlatformRuntimeServices["system"] {
  return {
    health: () => ({ ok: true, runtime: "test", documents: 0, chunks: 0, vectors: 0 }),
    summary: () => ({
      ok: true,
      kind: "platform_demo_summary",
      generatedAt: "2026-06-15T00:00:00.000Z",
      runtime: "test",
      sourceSystem: "test",
      scenarioRuns: 0,
      documents: 0,
      chunks: 0,
      vectors: 0,
      diagnostics: []
    }),
    search: () => ({ ok: true, kind: "platform_search", generatedAt: "2026-06-15T00:00:00.000Z", query: "", results: [] }),
    searchDiagnostics: () => ({ ok: true, kind: "platform_search_diagnostics", generatedAt: "2026-06-15T00:00:00.000Z", query: "", diagnostics: [] }),
    listSessions: async () => []
  };
}
