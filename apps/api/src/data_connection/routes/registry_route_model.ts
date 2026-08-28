import type { DataConnectionRegistryResponse } from "#shared/data-connection";

export type DataConnectionConfigHealthRouteResponse = {
  ok: boolean;
  kind: "data_connection_config_health";
  generatedAt: string;
  version: string;
  configuration: DataConnectionRegistryResponse["configuration"];
  governance: DataConnectionRegistryResponse["governance"];
};

export type DataConnectionValidationRouteResponse = {
  ok: boolean;
  kind: "data_connection_validation";
  generatedAt: string;
  version: string;
  validation: DataConnectionRegistryResponse["configuration"]["validation"];
  gaps: string[];
  nextActions: string[];
};

export type DataConnectionSourcesRouteResponse = {
  sources: DataConnectionRegistryResponse["sources"];
};

export type DataConnectionSyncsRouteResponse = {
  syncs: DataConnectionRegistryResponse["syncs"];
};

export type DataConnectionAgentsRouteResponse = {
  agents: DataConnectionRegistryResponse["agents"];
};

export type DataConnectionWebhooksRouteResponse = {
  webhooks: DataConnectionRegistryResponse["webhooks"];
};

export function buildDataConnectionConfigHealthRouteResponse(
  registry: DataConnectionRegistryResponse
): DataConnectionConfigHealthRouteResponse {
  return {
    ok: registry.configuration.validation.ok,
    kind: "data_connection_config_health",
    generatedAt: registry.generatedAt,
    version: registry.version,
    configuration: registry.configuration,
    governance: registry.governance
  };
}

export function buildDataConnectionValidationRouteResponse(
  registry: DataConnectionRegistryResponse
): DataConnectionValidationRouteResponse {
  return {
    ok: registry.configuration.validation.ok,
    kind: "data_connection_validation",
    generatedAt: registry.generatedAt,
    version: registry.version,
    validation: registry.configuration.validation,
    gaps: registry.gaps,
    nextActions: registry.nextActions
  };
}

export function buildDataConnectionSourcesRouteResponse(
  registry: DataConnectionRegistryResponse
): DataConnectionSourcesRouteResponse {
  return {
    sources: registry.sources
  };
}

export function buildDataConnectionSyncsRouteResponse(
  registry: DataConnectionRegistryResponse
): DataConnectionSyncsRouteResponse {
  return {
    syncs: registry.syncs
  };
}

export function buildDataConnectionAgentsRouteResponse(
  registry: DataConnectionRegistryResponse
): DataConnectionAgentsRouteResponse {
  return {
    agents: registry.agents
  };
}

export function buildDataConnectionWebhooksRouteResponse(
  registry: DataConnectionRegistryResponse
): DataConnectionWebhooksRouteResponse {
  return {
    webhooks: registry.webhooks
  };
}
