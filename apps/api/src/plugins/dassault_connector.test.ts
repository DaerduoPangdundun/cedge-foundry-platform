import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { resolve } from "node:path";
import type { DataConnectionConnectorRequest } from "#shared/data-connection";
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";
import { loadPlatformPluginRegistry } from "../core/plugins/platform_plugin_registry.js";
import { createDataConnectionConnectorRegistry } from "../data_connection/connectors/registry.js";

const originalFetch = globalThis.fetch;
const originalEndpoint = process.env.DASSAULT_CONNECTOR_SERVICE_URL;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalEndpoint === undefined) {
    delete process.env.DASSAULT_CONNECTOR_SERVICE_URL;
  } else {
    process.env.DASSAULT_CONNECTOR_SERVICE_URL = originalEndpoint;
  }
});

describe("Dassault connector plugin", () => {
  it("loads through the plugin registry and contributes a service-hosted connector adapter", async () => {
    const registry = await loadPlatformPluginRegistry({
      manifest: {
        kind: "platform_plugin_registry",
        version: "test",
        plugins: [{
          id: "dassault-connector",
          module: resolve("apps/api/src/plugins/dassault_connector.ts"),
          exportName: "dassaultConnectorPlugin",
          enabled: true
        }]
      }
    });

    assert.deepEqual(registry.diagnostics.filter((diagnostic) => diagnostic.level === "error"), []);
    assert.equal(registry.plugins[0]?.id, "dassault-connector");

    const adapters = registry.plugins.flatMap((plugin) => plugin.dataConnectionConnectorAdapters?.(runtimeStub()) ?? []);
    const connectorRegistry = createDataConnectionConnectorRegistry({ adapters });
    assert.deepEqual(connectorRegistry.gaps, []);
    assert.equal(connectorRegistry.manifests[0]?.id, "dassault.3dexperience");
    assert.equal(connectorRegistry.manifests[0]?.runtime.placement, "connector_service");

    const response = await adapters[0]?.testConnection?.({
      operation: "testConnection",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    });
    assert.equal(response?.status, "planned");
    assert.equal(response?.diagnostics[0]?.code, "dassault.runtime.scaffold");
  });

  it("dispatches to the configured connector service endpoint when present", async () => {
    const calls: Array<{ url: string; body: DataConnectionConnectorRequest }> = [];
    process.env.DASSAULT_CONNECTOR_SERVICE_URL = "https://dassault-service.local";
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith("/manifest")) {
        return new Response(JSON.stringify({
          ok: true,
          kind: "connector_service_manifest",
          generatedAt: "2026-06-01T00:00:00.000Z",
          manifest: {
            id: "dassault.3dexperience",
            sourceTypeId: "dassault-3dexperience",
            name: "Dassault 3DEXPERIENCE",
            vendor: "Dassault Systemes",
            family: "PLM and manufacturing",
            protocol: "REST/native",
            version: "0.1.0",
            status: "planned",
            capabilities: ["test_connection", "discover_sources"],
            operations: ["testConnection", "discoverSources"],
            auth: {
              mode: "platform_secret",
              secretRefRequired: true,
              fields: []
            },
            runtime: {
              placement: "connector_service",
              adapterId: "dassault.3dexperience",
              serviceName: "dassault-connector-service",
              notes: []
            },
            tags: [],
            governance: {
              dataClassification: ["engineering"],
              networkPolicy: "test",
              writebackPolicy: "read-only",
              auditEvents: []
            }
          }
        }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      const body = JSON.parse(String(init?.body)) as DataConnectionConnectorRequest;
      calls.push({ url: String(url), body });
      return new Response(JSON.stringify({
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-01T00:00:00.000Z",
        connectorId: body.connectorId,
        sourceTypeId: body.sourceTypeId,
        operation: "testConnection",
        status: "ready",
        summary: "service endpoint reached",
        diagnostics: [{
          severity: "info",
          code: "dassault.service.ready",
          message: "service endpoint reached"
        }]
      }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };

    const registry = await loadDassaultPluginRegistry();
    const adapters = registry.plugins.flatMap((plugin) => plugin.dataConnectionConnectorAdapters?.(runtimeStub()) ?? []);
    const response = await adapters[0]?.testConnection?.({
      operation: "testConnection",
      connectorId: "dassault.3dexperience",
      sourceTypeId: "dassault-3dexperience"
    });

    assert.equal(calls[0]?.url, "https://dassault-service.local/dispatch");
    assert.equal(calls[0]?.body.connectorId, "dassault.3dexperience");
    assert.equal(response?.status, "ready");
    assert.equal(response?.diagnostics[0]?.code, "dassault.service.ready");
  });
});

async function loadDassaultPluginRegistry() {
  return loadPlatformPluginRegistry({
    manifest: {
      kind: "platform_plugin_registry",
      version: "test",
      plugins: [{
        id: "dassault-connector",
        module: resolve("apps/api/src/plugins/dassault_connector.ts"),
        exportName: "dassaultConnectorPlugin",
        enabled: true
      }]
    }
  });
}

function runtimeStub(): PlatformRuntime {
  return {
    id: "test-runtime",
    title: "Test Runtime",
    dataLabel: "test",
    services: {
      system: {
        runtimeId: "test-runtime",
        sourceSystem: "test",
        presetEnvHint: "test",
        logicVersion: "test"
      }
    },
    capabilities: {
      list: () => []
    },
    metadata: async () => ({
      ok: true,
      kind: "platform_runtime",
      generatedAt: "2026-06-01T00:00:00.000Z",
      id: "test-runtime",
      title: { default: "Test Runtime" },
      dataLabel: "test",
      capabilities: [],
      capabilityDescriptors: [],
      businessCapabilities: [],
      sourceSystem: "test",
      preset: {
        id: "test-runtime",
        title: { default: "Test Runtime" },
        category: "custom" as const
      },
      shell: {
        workspaceName: { default: "Test workspace" },
        searchPlaceholder: { default: "Search" },
        assistName: { default: "Assist" }
      },
      ontology: {
        nodeTypes: 0,
        linkTypes: 0,
        dataSources: 0
      },
      tools: [],
      actions: [],
      scenarios: [],
      logic: {
        version: "test",
        rules: 0,
        blocks: 0
      },
      marketplace: {
        installedApplications: 0,
        installedDataConnections: 0
      },
      gaps: [],
      nextActions: []
    }),
    rebuildIndexes: async () => undefined
  } as unknown as PlatformRuntime;
}
