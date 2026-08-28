import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionConnectorCatalog } from "../connectors/adapter.js";
import type { LoadedDataConnectionConfig } from "../config/config.js";
import { buildDataConnectionRegistryFromCatalog } from "./registry.js";

describe("data connection registry builder", () => {
  it("applies an injected config overlay without runtime filesystem dependencies", () => {
    const registry = buildDataConnectionRegistryFromCatalog({
      catalog: connectorCatalog(),
      loadedConfig: loadedConfigOverlay(),
      generatedAt: "2026-06-03T00:00:00.000Z"
    });

    assert.equal(registry.configuration.configured, true);
    assert.equal(registry.configuration.root, "memory://data-connection");
    assert.deepEqual(registry.configuration.files.map((file) => file.path), ["memory://data-connection/registry.json"]);
    assert.equal(registry.sources[0]?.status, "blocked");
    assert.deepEqual(registry.syncs[0]?.materializationTarget, {
      kind: "connector_snapshot",
      displayName: "object-store"
    });
    assert.equal(registry.sources[0]?.health.summary, "Blocked by injected test overlay.");
    assert.deepEqual(registry.gaps.slice(-1), ["Review injected config before production use."]);
    assert.deepEqual(registry.nextActions.slice(0, 1), ["Approve injected source patch."]);
  });

  it("only reports recurring sync scheduler gaps when the scheduler is not wired", () => {
    const withoutScheduler = buildDataConnectionRegistryFromCatalog({
      catalog: connectorCatalog(),
      loadedConfig: loadedConfigOverlay(),
      generatedAt: "2026-06-03T00:00:00.000Z"
    });
    const withScheduler = buildDataConnectionRegistryFromCatalog({
      catalog: connectorCatalog(),
      loadedConfig: loadedConfigOverlay(),
      generatedAt: "2026-06-03T00:00:00.000Z",
      syncSchedulerEnabled: true
    });

    assert.equal(withoutScheduler.gaps.includes("No scheduler exists for recurring syncs; current syncs run on demand through tools or scripts."), true);
    assert.equal(withoutScheduler.nextActions.includes("Implement a scheduler or explicit job queue for repeatable sync runs."), true);
    assert.equal(withScheduler.gaps.includes("No scheduler exists for recurring syncs; current syncs run on demand through tools or scripts."), false);
    assert.equal(withScheduler.nextActions.includes("Implement a scheduler or explicit job queue for repeatable sync runs."), false);
  });

  it("only reports credential-vault gaps when platform secret storage is not wired", () => {
    const withoutVault = buildDataConnectionRegistryFromCatalog({
      catalog: connectorCatalog(),
      loadedConfig: loadedConfigOverlay(),
      generatedAt: "2026-06-03T00:00:00.000Z"
    });
    const withVault = buildDataConnectionRegistryFromCatalog({
      catalog: connectorCatalog(),
      loadedConfig: loadedConfigOverlay(),
      generatedAt: "2026-06-03T00:00:00.000Z",
      credentialVaultEnabled: true
    });

    assert.equal(withoutVault.gaps.includes("No credential vault or per-source secret rotation model exists yet."), true);
    assert.equal(withoutVault.nextActions.includes("Wire Data Connection source credentials into the platform secret store and rotation policy."), true);
    assert.equal(withVault.gaps.includes("No credential vault or per-source secret rotation model exists yet."), false);
    assert.equal(withVault.nextActions.includes("Wire Data Connection source credentials into the platform secret store and rotation policy."), false);
  });

  it("only reports governed webhook gaps when no outbound execution policy exists", () => {
    const withoutWebhookPolicy = buildDataConnectionRegistryFromCatalog({
      catalog: connectorCatalog(),
      loadedConfig: loadedConfigOverlay(),
      generatedAt: "2026-06-03T00:00:00.000Z"
    });
    const withWebhookPolicy = buildDataConnectionRegistryFromCatalog({
      catalog: connectorCatalog({ withWebhookPolicy: true }),
      loadedConfig: loadedConfigOverlay(),
      generatedAt: "2026-06-03T00:00:00.000Z"
    });

    assert.equal(withoutWebhookPolicy.gaps.includes("No governed outbound HTTP webhook execution policy is configured."), true);
    assert.equal(withoutWebhookPolicy.nextActions.includes("Configure governed outbound webhook execution policies with schema validation and rate limits."), true);
    assert.equal(withWebhookPolicy.gaps.includes("No governed outbound HTTP webhook execution policy is configured."), false);
    assert.equal(withWebhookPolicy.nextActions.includes("Configure governed outbound webhook execution policies with schema validation and rate limits."), false);
  });
});

function loadedConfigOverlay(): LoadedDataConnectionConfig {
  return {
    root: "memory://data-connection",
    path: "memory://data-connection/registry.json",
    configured: true,
    bytes: 256,
    errors: [],
    warnings: [],
    config: {
      owner: "sdk-test",
      sourcePatches: [{
        id: "orders-source",
        status: "blocked",
        health: {
          configured: false,
          summary: "Blocked by injected test overlay.",
          diagnostics: ["missing credential"]
        }
      }],
      gaps: ["Review injected config before production use."],
      nextActions: ["Approve injected source patch."]
    }
  };
}

function connectorCatalog(options: { withWebhookPolicy?: boolean } = {}): DataConnectionConnectorCatalog {
  return {
    sourceTypes: [{
      id: "local-store",
      name: "Local store",
      family: "local",
      status: "generally_available",
      description: "Local test source",
      icon: "database",
      capabilities: ["read"],
      workerSupport: ["local_runtime"],
      setupRequirements: []
    }],
    sources: [{
      id: "orders-source",
      name: "Orders",
      kind: "local_store",
      status: "ready",
      runtime: "local_store",
      system: "test",
      description: "Orders source",
      owner: "test",
      authMode: "none",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: ["orders-sync"],
      agentIds: [],
      webhookIds: options.withWebhookPolicy ? ["orders-webhook"] : [],
      health: {
        configured: true,
        diagnostics: []
      }
    }],
    syncs: [{
      id: "orders-sync",
      sourceId: "orders-source",
      name: "Orders sync",
      mode: "manual",
      status: "ready",
      target: "object-store",
      description: "Orders sync",
      schedule: "manual",
      tools: [],
      blockers: []
    }],
    agents: [],
    webhooks: options.withWebhookPolicy ? [{
      id: "orders-webhook",
      sourceId: "orders-source",
      name: "Orders webhook",
      direction: "outbound",
      status: "partial",
      endpointPolicy: "POST JSON payloads to allowlisted endpoint only.",
      execution: {
        dispatchMode: "dry_run",
        method: "POST",
        url: "https://example.test/orders",
        payloadSchema: {
          contentType: "application/json",
          maxPayloadBytes: 256
        },
        rateLimit: {
          windowMs: 60_000,
          maxRequests: 5
        },
        auth: {
          mode: "none"
        }
      },
      actionTypes: [],
      guardrails: ["payload schema validation required"],
      description: "Orders webhook"
    }] : [],
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    }
  };
}
