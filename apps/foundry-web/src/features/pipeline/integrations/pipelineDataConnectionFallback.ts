import type { DataConnectionRegistryResponse } from "../../../shared/types";

export function emptyPipelineDataConnectionRegistry(): DataConnectionRegistryResponse {
  return {
    ok: false,
    kind: "data_connection_registry",
    generatedAt: new Date(0).toISOString(),
    version: "unavailable",
    summary: {
      sources: 0,
      syncs: 0,
      agents: 0,
      webhooks: 0,
      ready: 0,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [],
    sourceInstances: [],
    sourceTypes: [],
    syncs: [],
    agents: [],
    webhooks: [],
    configuration: {
      configured: false,
      mode: "configuration_required",
      root: "platform://data-connection/registry",
      files: [],
      validation: {
        ok: false,
        errors: ["Data Connection registry is unavailable."],
        warnings: []
      }
    },
    governance: {
      credentialStorage: "",
      writebackPolicy: "",
      audit: []
    },
    gaps: ["Data Connection registry is unavailable."],
    nextActions: []
  };
}
