import { describe, expect, it } from "vitest";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import { resolveDataConnectionPipelineHandoff } from "./dataConnectionPipelineHandoff";

describe("Data Connection Pipeline handoff", () => {
  it("prefers the project's configured source and its projected sync", () => {
    expect(resolveDataConnectionPipelineHandoff(
      registry(),
      "source-windchill-template",
      "project-one",
      "sync-parts"
    )).toEqual({
      sourceId: "source-windchill-project",
      syncId: "source-windchill-project:sync-parts"
    });
  });

  it("fails closed when multiple configured sources cannot be disambiguated", () => {
    const value = registry();
    value.sources.push({
      ...value.sources[1]!,
      id: "source-windchill-project-two",
      syncIds: []
    });

    expect(resolveDataConnectionPipelineHandoff(
      value,
      "source-windchill-template",
      "project-one"
    )).toEqual({ sourceId: "source-windchill-template" });
  });
});

function registry(): DataConnectionRegistryResponse {
  const template = source("source-windchill-template");
  const configured = {
    ...source("source-windchill-project"),
    syncIds: ["source-windchill-project:sync-parts"],
    projectBindings: [{
      projectId: "project-one",
      resourceId: "source-windchill-project",
      resourceType: "data-connection-source",
      origin: "configured_source" as const,
      configurationOwner: "project" as const
    }]
  };
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-07-30T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 2,
      syncs: 2,
      agents: 0,
      webhooks: 0,
      ready: 4,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [template, configured],
    sourceInstances: [],
    syncs: [{
      id: "sync-parts",
      sourceId: template.id,
      name: "Parts",
      mode: "batch",
      status: "ready",
      target: "Parts",
      description: "Parts",
      schedule: "On demand",
      tools: [],
      blockers: []
    }, {
      id: "source-windchill-project:sync-parts",
      sourceId: configured.id,
      connectorSourceId: template.id,
      connectorSyncId: "sync-parts",
      name: "Parts",
      mode: "batch",
      status: "ready",
      target: "Parts",
      description: "Parts",
      schedule: "On demand",
      tools: [],
      blockers: []
    }],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

function source(id: string): DataConnectionRegistryResponse["sources"][number] {
  return {
    id,
    name: "Windchill",
    kind: "windchill-wrs",
    status: "ready",
    runtime: "live_wrs_client",
    system: "PTC Windchill",
    description: "Windchill",
    owner: "platform",
    authMode: "basic",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: ["sync-parts"],
    agentIds: [],
    webhookIds: [],
    health: { configured: true, diagnostics: [] }
  };
}
