import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import {
  buildDataConnectionAgentsRouteResponse,
  buildDataConnectionConfigHealthRouteResponse,
  buildDataConnectionSourcesRouteResponse,
  buildDataConnectionSyncsRouteResponse,
  buildDataConnectionValidationRouteResponse,
  buildDataConnectionWebhooksRouteResponse
} from "./registry_route_model.js";

describe("data connection registry route model", () => {
  it("builds registry configuration and validation route responses without HTTP concerns", () => {
    const registry = dataConnectionRegistry({
      validationOk: false
    });

    assert.deepEqual(buildDataConnectionConfigHealthRouteResponse(registry), {
      ok: false,
      kind: "data_connection_config_health",
      generatedAt: "2026-05-24T00:00:00.000Z",
      version: "test-data-v1",
      configuration: registry.configuration,
      governance: registry.governance
    });
    assert.deepEqual(buildDataConnectionValidationRouteResponse(registry), {
      ok: false,
      kind: "data_connection_validation",
      generatedAt: "2026-05-24T00:00:00.000Z",
      version: "test-data-v1",
      validation: registry.configuration.validation,
      gaps: ["Add live credentials."],
      nextActions: ["Review data connection overlays."]
    });
  });

  it("builds registry collection route responses", () => {
    const registry = dataConnectionRegistry();

    assert.deepEqual(buildDataConnectionSourcesRouteResponse(registry), {
      sources: registry.sources
    });
    assert.deepEqual(buildDataConnectionSyncsRouteResponse(registry), {
      syncs: registry.syncs
    });
    assert.deepEqual(buildDataConnectionAgentsRouteResponse(registry), {
      agents: registry.agents
    });
    assert.deepEqual(buildDataConnectionWebhooksRouteResponse(registry), {
      webhooks: registry.webhooks
    });
  });

});

function dataConnectionRegistry({
  validationOk = true
}: {
  validationOk?: boolean;
} = {}): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-05-24T00:00:00.000Z",
    version: "test-data-v1",
    summary: {
      sources: 1,
      syncs: 1,
      agents: 1,
      webhooks: 1,
      ready: 1,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [
      {
        id: "source.parts",
        name: "Parts",
        kind: "windchill",
        status: "ready",
        runtime: "local_store",
        system: "windchill",
        description: "Part source",
        owner: "platform",
        authMode: "none",
        ontologyDataSources: ["ontology.parts"],
        capabilities: ["part-read"],
        syncIds: ["sync.parts"],
        agentIds: ["agent.parts"],
        webhookIds: ["webhook.parts"],
        health: {
          configured: true,
          diagnostics: []
        }
      }
    ],
    sourceInstances: [],
    syncs: [
      {
        id: "sync.parts",
        sourceId: "source.parts",
        name: "Parts sync",
        mode: "manual",
        status: "ready",
        target: "ontology.parts",
        description: "Sync parts",
        schedule: "manual",
        tools: [],
        blockers: []
      }
    ],
    agents: [
      {
        id: "agent.parts",
        sourceId: "source.parts",
        name: "Parts agent",
        runtime: "node_api",
        status: "ready",
        host: "local",
        capabilities: ["part-read"],
        diagnostics: []
      }
    ],
    webhooks: [
      {
        id: "webhook.parts",
        sourceId: "source.parts",
        name: "Parts webhook",
        direction: "inbound",
        status: "ready",
        endpointPolicy: "disabled",
        actionTypes: [],
        guardrails: [],
        description: "Parts webhook"
      }
    ],
    configuration: {
      configured: true,
      root: "config/data-connection",
      mode: "configured_overlay",
      files: [
        { path: "sources/parts.json", loaded: true, bytes: 100 }
      ],
      validation: {
        ok: validationOk,
        errors: validationOk ? [] : ["Missing credentials."],
        warnings: []
      }
    },
    governance: {
      credentialStorage: "Runtime env only.",
      writebackPolicy: "Read only.",
      audit: []
    },
    gaps: ["Add live credentials."],
    nextActions: ["Review data connection overlays."]
  };
}
