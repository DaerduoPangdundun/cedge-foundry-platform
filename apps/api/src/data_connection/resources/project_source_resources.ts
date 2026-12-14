import { FEM_OBJECT, FEM_SOURCE_TYPE, FEM_SYNC } from "#shared/data-connection";
import type {
  DataConnectionAgent,
  DataConnectionCreateSourceRequest,
  DataConnectionCreateSourceResponse,
  DataConnectionRegistryResponse,
  DataConnectionSaveDiscoveredSourceRequest,
  DataConnectionSaveDiscoveredSourceResponse,
  DataConnectionSavedSourceResource,
  DataConnectionSourceAccessPolicy,
  DataConnectionSourceConfigurationUpdateRequest,
  DataConnectionSourceConfigurationUpdateResponse,
  DataConnectionSource,
  DataConnectionSourceType,
  DataConnectionSourceIdentityUpdateRequest,
  DataConnectionSourceIdentityUpdateResponse,
  DataConnectionSourceSecurityUpdateRequest,
  DataConnectionSourceSecurityUpdateResponse,
  DataConnectionStatus,
  DataConnectionSync,
  DataConnectionSyncConfiguration,
  DataConnectionWebhook
} from "#shared/data-connection";
import type {
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceRecord,
  PlatformProjectResourceUpdateRequest
} from "../../platform/projects/platform_project_contract.js";
import {
  CODEBEAMER_SOURCE_ID,
  CODEBEAMER_SYNC_ID,
  POSTGRES_SOURCE_ID,
  REDIS_SOURCE_ID,
  S3_SOURCE_ID,
  WINDCHILL_CAD_SYNC_ID,
  WINDCHILL_CHANGE_SYNC_ID,
  WINDCHILL_DATA_ADMIN_SYNC_ID,
  WINDCHILL_DOCUMENTS_SYNC_ID,
  WINDCHILL_PARTS_SYNC_ID,
  WINDCHILL_PRINCIPAL_SYNC_ID,
  WINDCHILL_SOURCE_ID,
  WINDCHILL_SYNC_ID
} from "../catalog/source_type_resource_ids.js";
import { isValidDataConnectionTimeZone } from "../sync/timestamp_without_timezone.js";

export const DATA_CONNECTION_SOURCE_RESOURCE_TYPE = "data-connection-source";
export const DATA_CONNECTION_SOURCE_RESOURCE_KIND = "data_connection.discovered_source";
export const DATA_CONNECTION_CONFIGURED_SOURCE_RESOURCE_KIND = "data_connection.configured_source";
export const DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_TYPE = "data-connection-sync-configuration";
export const DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_KIND = "data_connection_sync_configuration";

export interface DataConnectionSyncConfigurationResourceMetadata {
  kind: typeof DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_KIND;
  sourceId: string;
  syncId: string;
  version: 1;
  configuration: DataConnectionSyncConfiguration;
  savedAt: string;
}

interface DataConnectionSourceResourceMetadata {
  kind: typeof DATA_CONNECTION_SOURCE_RESOURCE_KIND;
  sourceTypeId: string;
  sourceId: string;
  objectRef: string;
  objectType?: string;
  path?: string;
  description?: string;
  childCount?: number;
  metadata?: Record<string, string>;
  security?: DataConnectionSourceAccessPolicy;
  syncIds: string[];
  savedAt: string;
}

export interface DataConnectionConfiguredSourceResourceMetadata {
  kind: typeof DATA_CONNECTION_CONFIGURED_SOURCE_RESOURCE_KIND;
  sourceTypeId: string;
  connectionMode: DataConnectionCreateSourceRequest["connectionMode"];
  egressPolicyId: string;
  credentialMode: string;
  configuration: Record<string, string>;
  locationPath: string;
  description?: string;
  security?: DataConnectionSourceAccessPolicy;
  savedAt: string;
}

export function normalizeDataConnectionCreateSourceRequest(
  request: DataConnectionCreateSourceRequest
): DataConnectionCreateSourceRequest {
  const sourceTypeId = textValue(request.sourceTypeId);
  const sourceId = textValue(request.sourceId);
  const name = textValue(request.name);
  const locationPath = textValue(request.locationPath);
  const credentialMode = textValue(request.credentialMode);
  const egressPolicyId = textValue(request.egressPolicyId);
  if (!sourceTypeId) throw routeInputError("sourceTypeId is required");
  if (!sourceId || !/^source-[a-z0-9][a-z0-9-]{7,127}$/i.test(sourceId)) throw routeInputError("valid sourceId is required");
  if (!name) throw routeInputError("source name is required");
  if (!locationPath) throw routeInputError("source locationPath is required");
  if (request.connectionMode !== "direct" && request.connectionMode !== "agent") {
    throw routeInputError("connectionMode must be direct or agent");
  }
  if (!credentialMode) throw routeInputError("credentialMode is required");
  if (!egressPolicyId) throw routeInputError("egressPolicyId is required");
  if (!request.configuration || typeof request.configuration !== "object" || Array.isArray(request.configuration)) {
    throw routeInputError("configuration is required");
  }
  return {
    sourceId,
    sourceTypeId,
    name,
    ...(textValue(request.description) ? { description: textValue(request.description) } : {}),
    locationPath,
    connectionMode: request.connectionMode,
    egressPolicyId,
    credentialMode,
    configuration: stringRecord(request.configuration)
  };
}

export function validateDataConnectionCreateSourceRequest(
  request: DataConnectionCreateSourceRequest,
  sourceType: DataConnectionSourceType
): DataConnectionCreateSourceRequest {
  const contract = sourceType.configuration;
  if (!contract) throw routeInputError(`source type ${sourceType.id} does not publish a configuration contract`);
  if (!contract.connectionModes.includes(request.connectionMode)) {
    throw routeInputError(`connectionMode ${request.connectionMode} is not supported by source type ${sourceType.id}`);
  }
  if (!contract.credentialModes.some((mode) => mode.id === request.credentialMode)) {
    throw routeInputError(`credentialMode ${request.credentialMode} is not supported by source type ${sourceType.id}`);
  }
  validateDataConnectionSourceConfiguration(request.configuration, sourceType);
  return request;
}

export function validateDataConnectionSourceConfiguration(
  configuration: Record<string, string>,
  sourceType: DataConnectionSourceType
): Record<string, string> {
  const contract = sourceType.configuration;
  if (!contract) throw routeInputError(`source type ${sourceType.id} does not publish a configuration contract`);
  const fieldsByKey = new Map(contract.fields.map((field) => [field.key, field]));
  const unknownKeys = Object.keys(configuration).filter((key) => !fieldsByKey.has(key));
  if (unknownKeys.length) {
    throw routeInputError(`unknown configuration field(s) for source type ${sourceType.id}: ${unknownKeys.join(", ")}`);
  }
  const missingKeys = contract.fields
    .filter((field) => field.required && !textValue(configuration[field.key]))
    .map((field) => field.key);
  if (missingKeys.length) {
    throw routeInputError(`required configuration field(s) are missing for source type ${sourceType.id}: ${missingKeys.join(", ")}`);
  }
  if (sourceType.id === FEM_SOURCE_TYPE && !/^[a-f0-9]{64}$/.test(configuration.studySha256)) {
    throw routeInputError("Expected the lowercase SHA-256 of an approved FEM study");
  }
  const invalidSelection = contract.fields.find((field) => {
    const value = textValue(configuration[field.key]);
    return field.type === "select" && value && field.options?.length && !field.options.includes(value);
  });
  if (invalidSelection) {
    throw routeInputError(
      `configuration field ${invalidSelection.key} must be one of: ${invalidSelection.options!.join(", ")}`
    );
  }
  return configuration;
}

export function dataConnectionConfiguredSourceCreateRequest({
  actor,
  projectId,
  request,
  savedAt = new Date().toISOString()
}: {
  actor?: string;
  projectId: string;
  request: DataConnectionCreateSourceRequest;
  savedAt?: string;
}): PlatformProjectResourceCreateRequest & { metadata: { dataConnection: DataConnectionConfiguredSourceResourceMetadata } } {
  const resourceId = ["data-connection", slug(projectId), slug(request.sourceId)].join("-");
  return {
    resourceId,
    name: request.name,
    kind: "link",
    resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
    icon: "database",
    status: "active",
    sourceUrl: dataConnectionConfiguredSourceUrl(projectId, resourceId),
    ...(actor ? { actor } : {}),
    tags: ["data-connection", request.sourceTypeId, "configured-source"],
    metadata: {
      dataConnection: {
        kind: DATA_CONNECTION_CONFIGURED_SOURCE_RESOURCE_KIND,
        sourceTypeId: request.sourceTypeId,
        connectionMode: request.connectionMode,
        egressPolicyId: request.egressPolicyId,
        credentialMode: request.credentialMode,
        configuration: request.configuration,
        locationPath: request.locationPath,
        ...(request.description ? { description: request.description } : {}),
        savedAt
      }
    }
  };
}

export function normalizeDataConnectionSaveDiscoveredSourceRequest(
  request: DataConnectionSaveDiscoveredSourceRequest
): DataConnectionSaveDiscoveredSourceRequest {
  const sourceTypeId = textValue(request.sourceTypeId);
  const objectRef = textValue(request.objectRef);
  if (!sourceTypeId) throw routeInputError("sourceTypeId is required");
  if (!objectRef) throw routeInputError("objectRef is required");
  const name = textValue(request.name) ?? objectRef;
  return {
    ...(textValue(request.sourceId) ? { sourceId: textValue(request.sourceId) } : {}),
    sourceTypeId,
    objectRef,
    name,
    ...(textValue(request.type) ? { type: textValue(request.type) } : {}),
    ...(textValue(request.path) ? { path: textValue(request.path) } : {}),
    ...(textValue(request.description) ? { description: textValue(request.description) } : {}),
    ...(typeof request.childCount === "number" && Number.isFinite(request.childCount) ? { childCount: Math.max(0, Math.floor(request.childCount)) } : {}),
    ...(request.metadata && typeof request.metadata === "object" ? { metadata: stringRecord(request.metadata) } : {})
  };
}

export function normalizeDataConnectionSourceIdentityUpdateRequest(
  request: DataConnectionSourceIdentityUpdateRequest
): DataConnectionSourceIdentityUpdateRequest {
  const normalized: DataConnectionSourceIdentityUpdateRequest = {};
  if (Object.hasOwn(request, "name")) {
    const name = textValue(request.name);
    if (!name) throw routeInputError("source name is required");
    normalized.name = name;
  }
  if (Object.hasOwn(request, "description")) {
    normalized.description = typeof request.description === "string"
      ? request.description.trim() || null
      : null;
  }
  if (normalized.name === undefined && !Object.hasOwn(normalized, "description")) {
    throw routeInputError("source name or description is required");
  }
  return normalized;
}

export function normalizeDataConnectionSourceConfigurationUpdateRequest(
  request: DataConnectionSourceConfigurationUpdateRequest
): DataConnectionSourceConfigurationUpdateRequest {
  if (!request.configuration || typeof request.configuration !== "object" || Array.isArray(request.configuration)) {
    throw routeInputError("source configuration is required");
  }
  return { configuration: stringRecord(request.configuration) };
}

export function normalizeDataConnectionSourceSecurityUpdateRequest(
  request: DataConnectionSourceSecurityUpdateRequest
): DataConnectionSourceSecurityUpdateRequest {
  if (!request.security || typeof request.security !== "object") {
    throw routeInputError("source security policy is required");
  }
  const security = dataConnectionSourceSecurityPolicy(request.security) ?? {
    markings: []
  };
  return { security };
}

export function dataConnectionDiscoveredSourceResourceId(
  request: Pick<DataConnectionSaveDiscoveredSourceRequest, "sourceId" | "sourceTypeId" | "objectRef">,
  projectId?: string
): string {
  const projectSlug = textValue(projectId);
  const parts = [
    "data-connection",
    ...(projectSlug ? [slug(projectSlug)] : []),
    slug(request.sourceTypeId),
    ...(request.sourceTypeId === "postgresql" && textValue(request.sourceId) ? [slug(request.sourceId!)] : []),
    slug(request.objectRef)
  ];
  return parts.join("-");
}

export function dataConnectionDiscoveredSourceLegacyResourceId(
  request: Pick<DataConnectionSaveDiscoveredSourceRequest, "sourceTypeId" | "objectRef">
): string {
  return dataConnectionDiscoveredSourceResourceId(request);
}

export function dataConnectionDiscoveredSourceCreateRequest({
  actor,
  projectId,
  registry,
  request,
  savedAt = new Date().toISOString()
}: {
  actor?: string;
  projectId?: string;
  registry: DataConnectionRegistryResponse;
  request: DataConnectionSaveDiscoveredSourceRequest;
  savedAt?: string;
}): PlatformProjectResourceCreateRequest {
  const sourceId = textValue(request.sourceId) ?? dataConnectionSourceIdForSourceType(request.sourceTypeId);
  const baseSource = registry.sources.find((source) => source.id === sourceId)
    ?? registry.sources.find((source) => source.kind === request.sourceTypeId);
  if (request.sourceId && baseSource?.id !== request.sourceId) {
    throw routeInputError(`source ${request.sourceId} is not visible for source type ${request.sourceTypeId}`);
  }
  const syncIds = dataConnectionDiscoveredSourceSyncIds({
    baseSource,
    objectRef: request.objectRef,
    registry,
    sourceId,
    sourceTypeId: request.sourceTypeId
  });
  return {
    resourceId: dataConnectionDiscoveredSourceResourceId(request, projectId),
    name: request.name || request.objectRef,
    kind: "link",
    resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
    icon: baseSource?.iconUrl ? "data-connection" : "database",
    status: "active",
    sourceUrl: dataConnectionDiscoveredSourceUrl(request),
    ...(actor ? { actor } : {}),
    tags: ["data-connection", request.sourceTypeId, request.type ?? "discovered-source"],
    metadata: {
      dataConnection: {
        kind: DATA_CONNECTION_SOURCE_RESOURCE_KIND,
        sourceTypeId: request.sourceTypeId,
        sourceId: baseSource?.id ?? sourceId,
        objectRef: request.objectRef,
        ...(request.type ? { objectType: request.type } : {}),
        ...(request.path ? { path: request.path } : {}),
        ...(request.description ? { description: request.description } : {}),
        ...(request.childCount !== undefined ? { childCount: request.childCount } : {}),
        ...(request.metadata ? { metadata: request.metadata } : {}),
        syncIds,
        savedAt
      } satisfies DataConnectionSourceResourceMetadata
    }
  };
}

function dataConnectionDiscoveredSourceUrl(
  request: Pick<DataConnectionSaveDiscoveredSourceRequest, "sourceId" | "sourceTypeId" | "objectRef">
): string {
  const params = new URLSearchParams({
    section: "dataConnection",
    sourceTypeId: request.sourceTypeId,
    objectRef: request.objectRef
  });
  if (request.sourceId) params.set("sourceId", request.sourceId);
  return `http://foundry.local/foundry/?${params.toString()}`;
}

export function dataConnectionDiscoveredSourceUpdateRequest(
  createRequest: PlatformProjectResourceCreateRequest,
  existing: PlatformProjectResourceRecord
): PlatformProjectResourceUpdateRequest {
  return {
    name: createRequest.name,
    kind: createRequest.kind,
    resourceType: createRequest.resourceType,
    icon: createRequest.icon,
    status: "active",
    sourceUrl: createRequest.sourceUrl,
    tags: Array.from(new Set([...(existing.tags ?? []), ...((createRequest.tags as string[] | undefined) ?? [])])),
    actor: createRequest.actor,
    metadata: {
      ...(existing.metadata ?? {}),
      ...(createRequest.metadata as Record<string, unknown> | undefined)
    }
  };
}

export function dataConnectionSourceIdentityUpdateRequest(
  existing: PlatformProjectResourceRecord,
  request: DataConnectionSourceIdentityUpdateRequest,
  actor?: string
): PlatformProjectResourceUpdateRequest {
  const metadata = dataConnectionSourceResourceMetadata(existing)
    ?? dataConnectionConfiguredSourceResourceMetadata(existing);
  if (!metadata) throw routeInputError("project resource is not a Data Connection source");
  const update: PlatformProjectResourceUpdateRequest = {
    ...(actor ? { actor } : {}),
    ...(metadata.kind === DATA_CONNECTION_CONFIGURED_SOURCE_RESOURCE_KIND
      ? { sourceUrl: dataConnectionConfiguredSourceUrl(existing.projectId, existing.resourceId) }
      : {})
  };
  if (request.name !== undefined) {
    update.name = request.name;
  }
  if (Object.hasOwn(request, "description")) {
    const existingMetadata = objectRecord(existing.metadata);
    const dataConnectionMetadata = objectRecord(existingMetadata.dataConnection);
    if (request.description) {
      dataConnectionMetadata.description = request.description;
    } else {
      delete dataConnectionMetadata.description;
    }
    update.metadata = {
      ...existingMetadata,
      dataConnection: dataConnectionMetadata
    };
  }
  return update;
}

export function dataConnectionSourceConfigurationResourceUpdateRequest(
  existing: PlatformProjectResourceRecord,
  request: DataConnectionSourceConfigurationUpdateRequest,
  actor?: string,
  savedAt = new Date().toISOString()
): PlatformProjectResourceUpdateRequest {
  if (!dataConnectionConfiguredSourceResourceMetadata(existing)) {
    throw routeInputError("project resource is not a configured Data Connection source");
  }
  const metadata = objectRecord(existing.metadata);
  const dataConnection = objectRecord(metadata.dataConnection);
  dataConnection.configuration = request.configuration;
  dataConnection.savedAt = savedAt;
  return {
    ...(actor ? { actor } : {}),
    metadata: { ...metadata, dataConnection }
  };
}

export function dataConnectionSourceSecurityResourceUpdateRequest(
  existing: PlatformProjectResourceRecord,
  request: DataConnectionSourceSecurityUpdateRequest,
  actor?: string
): PlatformProjectResourceUpdateRequest {
  if (!dataConnectionSourceResourceMetadata(existing) && !dataConnectionConfiguredSourceResourceMetadata(existing)) {
    throw routeInputError("project resource is not a Data Connection source");
  }
  const metadata = objectRecord(existing.metadata);
  const dataConnection = objectRecord(metadata.dataConnection);
  dataConnection.security = request.security;
  return {
    ...(actor ? { actor } : {}),
    metadata: { ...metadata, dataConnection }
  };
}

function dataConnectionConfiguredSourceUrl(projectId: string, resourceId: string): string {
  return `http://foundry.local/foundry/?${new URLSearchParams({
    section: "dataConnection",
    projectId,
    sourceId: resourceId,
    sourceTab: "overview"
  }).toString()}`;
}

export function dataConnectionSavedSourceResponse(
  resource: PlatformProjectResourceRecord,
  projectedSource: DataConnectionSource,
  generatedAt = new Date().toISOString()
): DataConnectionSaveDiscoveredSourceResponse {
  const metadata = dataConnectionSourceResourceMetadata(resource);
  if (!metadata) throw routeInputError("project resource is not a saved Data Connection source");
  return {
    ok: true,
    kind: "data_connection_saved_discovered_source",
    generatedAt,
    source: savedSourceResource(resource, metadata),
    projectedSource
  };
}

export function dataConnectionCreatedSourceResponse(
  resource: PlatformProjectResourceRecord,
  projectedSource: DataConnectionSource,
  generatedAt = new Date().toISOString()
): DataConnectionCreateSourceResponse {
  const metadata = dataConnectionConfiguredSourceResourceMetadata(resource);
  if (!metadata) throw routeInputError("project resource is not a configured Data Connection source");
  return {
    ok: true,
    kind: "data_connection_created_source",
    generatedAt,
    source: {
      projectId: resource.projectId,
      resourceId: resource.resourceId,
      resourceType: resource.resourceType,
      sourceId: resource.resourceId,
      sourceTypeId: metadata.sourceTypeId,
      name: resource.name,
      ...(metadata.description ? { description: metadata.description } : {}),
      syncIds: []
    },
    projectedSource
  };
}

export function dataConnectionSourceIdentityUpdateResponse(
  resource: PlatformProjectResourceRecord,
  generatedAt = new Date().toISOString()
): DataConnectionSourceIdentityUpdateResponse {
  const discoveredMetadata = dataConnectionSourceResourceMetadata(resource);
  const configuredMetadata = dataConnectionConfiguredSourceResourceMetadata(resource);
  if (!discoveredMetadata && !configuredMetadata) throw routeInputError("project resource is not a Data Connection source");
  return {
    ok: true,
    kind: "data_connection_source_identity_update",
    generatedAt,
    source: discoveredMetadata
      ? savedSourceResource(resource, discoveredMetadata)
      : configuredSavedSourceResource(resource, configuredMetadata!)
  };
}

export function dataConnectionSourceConfigurationUpdateResponse(
  resource: PlatformProjectResourceRecord,
  projectedSource: DataConnectionSource,
  generatedAt = new Date().toISOString()
): DataConnectionSourceConfigurationUpdateResponse {
  const metadata = dataConnectionConfiguredSourceResourceMetadata(resource);
  if (!metadata) throw routeInputError("project resource is not a configured Data Connection source");
  return {
    ok: true,
    kind: "data_connection_source_configuration_update",
    generatedAt,
    source: configuredSavedSourceResource(resource, metadata),
    projectedSource
  };
}

export function dataConnectionSourceSecurityUpdateResponse(
  resource: PlatformProjectResourceRecord,
  generatedAt = new Date().toISOString()
): DataConnectionSourceSecurityUpdateResponse {
  const security = dataConnectionSourceSecurityPolicyFromResource(resource) ?? { markings: [] };
  return {
    ok: true,
    kind: "data_connection_source_security_update",
    generatedAt,
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    sourceId: resource.resourceId,
    security
  };
}

function configuredSavedSourceResource(
  resource: PlatformProjectResourceRecord,
  metadata: DataConnectionConfiguredSourceResourceMetadata
): DataConnectionSavedSourceResource {
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType,
    sourceId: resource.resourceId,
    sourceTypeId: metadata.sourceTypeId,
    name: resource.name,
    ...(metadata.description ? { description: metadata.description } : {}),
    syncIds: metadata.sourceTypeId === FEM_SOURCE_TYPE ? [`${resource.resourceId}:${FEM_SYNC}`]
      : metadata.sourceTypeId === "public-web-knowledge" ? [`${resource.resourceId}:sync-web-pages`] : metadata.sourceTypeId === "postgresql"
      ? [configuredPostgresSyncId(resource.resourceId)]
      : metadata.sourceTypeId === "school-knowledge-documents"
        ? configuredSchoolKnowledgeSyncIds(resource.resourceId, metadata.configuration)
        : metadata.sourceTypeId === "gmail-personal"
          ? [configuredGmailSyncId(resource.resourceId, metadata.configuration)]
        : []
  };
}

export function applyDataConnectionProjectSourceResources(
  registry: DataConnectionRegistryResponse,
  resources: PlatformProjectResourceRecord[]
): DataConnectionRegistryResponse {
  const savedSources = resources
    .map((resource) => {
      const metadata = dataConnectionSourceResourceMetadata(resource);
      return metadata ? { resource, metadata } : null;
    })
    .filter((item): item is { resource: PlatformProjectResourceRecord; metadata: DataConnectionSourceResourceMetadata } => Boolean(item));
  const configuredSources = resources
    .map((resource) => {
      const metadata = dataConnectionConfiguredSourceResourceMetadata(resource);
      return metadata ? { resource, metadata } : null;
    })
    .filter((item): item is { resource: PlatformProjectResourceRecord; metadata: DataConnectionConfiguredSourceResourceMetadata } => Boolean(item));
  const syncConfigurations = resources
    .map((resource) => {
      const metadata = dataConnectionSyncConfigurationResourceMetadata(resource);
      return metadata ? { resource, metadata } : null;
    })
    .filter((item): item is { resource: PlatformProjectResourceRecord; metadata: DataConnectionSyncConfigurationResourceMetadata } => Boolean(item));
  // A sync contract is only meaningful when its project also owns a visible
  // Data Connection source resource. Do not let a stray config file mutate a
  // global connector catalog.
  if (!savedSources.length && !configuredSources.length) return registry;

  const sources = [...registry.sources];
  const syncs = [...registry.syncs];
  const agents = [...registry.agents];
  const webhooks = [...registry.webhooks];
  const sourceIds = new Set(sources.map((source) => source.id));
  const syncIds = new Set(syncs.map((sync) => sync.id));
  const agentIds = new Set(agents.map((agent) => agent.id));
  const webhookIds = new Set(webhooks.map((webhook) => webhook.id));
  const consumedSourceIds = new Set<string>();
  const consumedSyncIds = new Set<string>();
  const consumedAgentIds = new Set<string>();
  const consumedWebhookIds = new Set<string>();
  const unavailableConnectorGaps: string[] = [];

  for (const saved of savedSources) {
    const parent = configuredSources.find(candidate => candidate.resource.resourceId === saved.metadata.sourceId
      && candidate.resource.projectId === saved.resource.projectId
      && candidate.resource.status === "active" && candidate.metadata.sourceTypeId === saved.metadata.sourceTypeId);
    const connectorBase = registry.sources.find((source) => source.id === saved.metadata.sourceId)
      ?? registry.sources.find((source) => source.kind === saved.metadata.sourceTypeId);
    if (!connectorBase) {
      unavailableConnectorGaps.push(
        `Saved Data Connection source ${saved.resource.resourceId} is unavailable because connector ${saved.metadata.sourceTypeId} did not materialize.`
      );
      continue;
    }
    if (saved.metadata.sourceTypeId === "cad-drawing-open-source" && saved.metadata.sourceId.startsWith("data-connection-") && !parent) {
      unavailableConnectorGaps.push(`Saved CAD source ${saved.resource.resourceId} has no active configured parent in its project.`);
      continue;
    }
    const baseSource = parent ? {
      ...connectorBase,
      ...(configuredSourceEndpoint(parent.metadata.configuration) ? { endpoint: configuredSourceEndpoint(parent.metadata.configuration) } : {}),
      status: "partial" as const,
      health: { configured: false, summary: "Run a connection test for this saved source using its project runtime.", diagnostics: [] }
    } : connectorBase;
    consumedSourceIds.add(connectorBase.id);
    const savedSyncIds = new Set(dataConnectionDiscoveredSourceSyncIds({
      baseSource,
      declaredSyncIds: saved.metadata.syncIds,
      objectRef: saved.metadata.objectRef,
      registry,
      sourceId: saved.metadata.sourceId,
      sourceTypeId: saved.metadata.sourceTypeId
    }));
    const virtualSyncs = registry.syncs
      .filter((sync) => savedSyncIds.has(sync.id))
      .map((sync) => virtualSync(saved.resource, saved.metadata, sync));
    const virtualAgents = registry.agents
      .filter((agent) => agent.sourceId === baseSource.id)
      .map((agent) => virtualAgent(saved.resource, agent));
    const virtualWebhooks = registry.webhooks
      .filter((webhook) => webhook.sourceId === baseSource.id)
      .map((webhook) => virtualWebhook(saved.resource, webhook));
    savedSyncIds.forEach((id) => consumedSyncIds.add(id));
    registry.agents.filter((agent) => agent.sourceId === baseSource.id).forEach((agent) => consumedAgentIds.add(agent.id));
    registry.webhooks.filter((webhook) => webhook.sourceId === baseSource.id).forEach((webhook) => consumedWebhookIds.add(webhook.id));
    const virtualSource = virtualDataConnectionSource(saved.resource, saved.metadata, baseSource, virtualSyncs, virtualAgents, virtualWebhooks);
    if (!sourceIds.has(virtualSource.id)) {
      sourceIds.add(virtualSource.id);
      sources.push(virtualSource);
    }
    for (const sync of virtualSyncs) {
      if (syncIds.has(sync.id)) continue;
      syncIds.add(sync.id);
      syncs.push(sync);
    }
    for (const agent of virtualAgents) {
      if (agentIds.has(agent.id)) continue;
      agentIds.add(agent.id);
      agents.push(agent);
    }
    for (const webhook of virtualWebhooks) {
      if (webhookIds.has(webhook.id)) continue;
      webhookIds.add(webhook.id);
      webhooks.push(webhook);
    }
  }

  for (const configured of configuredSources) {
    const sourceType = registry.sourceTypes?.find((candidate) => candidate.id === configured.metadata.sourceTypeId);
    if (!sourceType) {
      unavailableConnectorGaps.push(
        `Configured Data Connection source ${configured.resource.resourceId} references unknown source type ${configured.metadata.sourceTypeId}.`
      );
      continue;
    }
    const baseSource = registry.sources.find((candidate) => candidate.kind === sourceType.id);
    const connectorSyncs = baseSource && sourceType.id !== "postgresql" && sourceType.id !== "rest-api" && sourceType.id !== "oceans-x-weather" && sourceType.id !== "oceans-x-vessel"
      ? registry.syncs
        .filter((sync) => sync.sourceId === baseSource.id)
        .map((sync) => configuredConnectorSync(configured.resource, baseSource, sync))
      : [];
    const projected = configuredDataConnectionSource(
      configured.resource,
      configured.metadata,
      sourceType,
      baseSource,
      connectorSyncs.map((sync) => sync.id)
    );
    if (!sourceIds.has(projected.id)) {
      sourceIds.add(projected.id);
      sources.push(projected);
    }
    for (const configuredSync of configuredDataConnectionSyncs(projected)) {
      if (syncIds.has(configuredSync.id)) continue;
      syncIds.add(configuredSync.id);
      syncs.push(configuredSync);
    }
    for (const sync of connectorSyncs) {
      if (syncIds.has(sync.id)) continue;
      syncIds.add(sync.id);
      syncs.push(sync);
    }
  }

  const projectedSources = sources.filter((source) => !consumedSourceIds.has(source.id));
  const projectedSyncs = applyDataConnectionSyncConfigurations(syncs, syncConfigurations)
    .filter((sync) => !consumedSyncIds.has(sync.id));
  const projectedAgents = agents.filter((agent) => !consumedAgentIds.has(agent.id));
  const projectedWebhooks = webhooks.filter((webhook) => !consumedWebhookIds.has(webhook.id));
  const next: DataConnectionRegistryResponse = {
    ...registry,
    sources: projectedSources,
    syncs: projectedSyncs,
    agents: projectedAgents,
    webhooks: projectedWebhooks,
    gaps: [...registry.gaps, ...unavailableConnectorGaps],
    summary: summarizeRegistry(projectedSources, projectedSyncs, projectedAgents, projectedWebhooks)
  };
  next.sourceInstances = [];
  return next;
}

function applyDataConnectionSyncConfigurations(
  syncs: DataConnectionSync[],
  resources: Array<{ resource: PlatformProjectResourceRecord; metadata: DataConnectionSyncConfigurationResourceMetadata }>
): DataConnectionSync[] {
  if (!resources.length) return syncs;
  return syncs.map((sync) => {
    const match = resources
      .map(({ metadata }) => metadata)
      .find((metadata) => syncConfigurationMatchesSync(metadata, sync));
    if (!match) return sync;
    return {
      ...sync,
      transactionType: match.configuration.transactionType,
      configuration: match.configuration
    };
  });
}

function syncConfigurationMatchesSync(
  metadata: DataConnectionSyncConfigurationResourceMetadata,
  sync: DataConnectionSync
): boolean {
  const syncIdMatches = sync.id === metadata.syncId
    || sync.connectorSyncId === metadata.syncId
    || sync.id.endsWith(`:${metadata.syncId}`);
  if (!syncIdMatches) return false;
  return sync.sourceId === metadata.sourceId
    || sync.connectorSourceId === metadata.sourceId
    || sync.sourceId.endsWith(`:${metadata.sourceId}`);
}

function configuredDataConnectionSource(
  resource: PlatformProjectResourceRecord,
  metadata: DataConnectionConfiguredSourceResourceMetadata,
  sourceType: NonNullable<DataConnectionRegistryResponse["sourceTypes"]>[number],
  baseSource: DataConnectionSource | undefined,
  connectorSyncIds: string[] = []
): DataConnectionSource {
  const endpoint = configuredSourceEndpoint(metadata.configuration);
  return {
    id: resource.resourceId,
    name: resource.name,
    kind: sourceType.id,
    status: "partial",
    runtime: baseSource?.runtime ?? configuredSourceRuntime(sourceType.id, metadata.connectionMode),
    system: sourceType.name,
    description: metadata.description ?? sourceType.description,
    owner: resource.createdBy || "platform",
    authMode: configuredSourceAuthMode(metadata.credentialMode),
    ...(endpoint ? { endpoint } : {}),
    ...(sourceType.iconUrl ? { iconUrl: sourceType.iconUrl } : {}),
    ontologyDataSources: [],
    capabilities: [...sourceType.capabilities],
    syncIds: sourceType.id === FEM_SOURCE_TYPE ? [`${resource.resourceId}:${FEM_SYNC}`]
      : sourceType.id === "public-web-knowledge" ? [`${resource.resourceId}:sync-web-pages`] : sourceType.id === "postgresql"
      ? [configuredPostgresSyncId(resource.resourceId)]
      : sourceType.id === "rest-api" || sourceType.id === "oceans-x-weather" || sourceType.id === "oceans-x-vessel"
        ? [configuredRestApiSyncId(resource.resourceId)]
        : sourceType.id === "school-knowledge-documents"
          ? configuredSchoolKnowledgeSyncIds(resource.resourceId, metadata.configuration)
          : sourceType.id === "gmail-personal"
            ? [configuredGmailSyncId(resource.resourceId, metadata.configuration)]
          : connectorSyncIds,
    agentIds: [],
    webhookIds: [],
    objectRefs: sourceType.id === FEM_SOURCE_TYPE ? [FEM_OBJECT] : sourceType.id === "gmail-personal"
      ? [configuredGmailObjectRef(metadata.configuration)]
      : [],
    ...dataConnectionSourceSecurityField(baseSource?.security, metadata.security),
    projectBindings: [{
      projectId: resource.projectId,
      resourceId: resource.resourceId,
      resourceType: resource.resourceType,
      origin: "configured_source",
      configurationOwner: "project",
      configuration: configuredSourceEditableConfiguration(metadata.configuration, sourceType)
    }],
    health: {
      configured: false,
      summary: "Source configuration is saved; run a connection test to verify its project runtime.",
      diagnostics: [`No source-specific connection test evidence is available for source type ${sourceType.id}.`]
    }
  };
}

function configuredConnectorSync(
  resource: PlatformProjectResourceRecord,
  baseSource: DataConnectionSource,
  sync: DataConnectionSync
): DataConnectionSync {
  return {
    ...sync,
    id: `${resource.resourceId}:${sync.id}`,
    sourceId: resource.resourceId,
    connectorSourceId: sync.connectorSourceId ?? baseSource.id,
    connectorSyncId: sync.connectorSyncId ?? sync.id
  };
}

function configuredSourceEditableConfiguration(
  configuration: Record<string, string>,
  sourceType: NonNullable<DataConnectionRegistryResponse["sourceTypes"]>[number]
): Record<string, string> {
  const secretKeys = new Set(sourceType.configuration?.fields
    .filter((field) => field.type === "secret")
    .map((field) => field.key) ?? []);
  return Object.fromEntries(Object.entries(configuration).filter(([key]) => !secretKeys.has(key)));
}

function configuredDataConnectionSyncs(source: DataConnectionSource): DataConnectionSync[] {
  if (source.kind === FEM_SOURCE_TYPE) return [{
    id: `${source.id}:${FEM_SYNC}`, sourceId: source.id, connectorSourceId: source.id, connectorSyncId: FEM_SYNC,
    name: source.name + " · DC", mode: "manual", transactionType: "snapshot", status: source.status,
    target: "FEM / DC resistance", description: "One row per verified conductor. Ideal terminal faces at 1 mV.",
    schedule: "On demand", tools: ["gmsh", "ElmerGrid", "ElmerSolver"],
    blockers: source.status === "blocked" ? [...source.health.diagnostics] : [], objectRefs: [FEM_OBJECT]
  }];
  if (source.kind === "public-web-knowledge") return [{id:`${source.id}:sync-web-pages`,sourceId:source.id,connectorSourceId:source.id,
    connectorSyncId:"sync-web-pages",name:`${source.name} citation snapshots`,mode:"batch",transactionType:"snapshot",status:source.status,
    target:"Web Knowledge/Pages",description:"Bounded public website collection with source URL, timestamp and checksum evidence.",
    schedule:"On demand",tools:["web.collect"],blockers:source.status==="blocked"?[...source.health.diagnostics]:[],objectRefs:["web:pages"]}];
  if (source.kind === "school-knowledge-documents") return configuredSchoolKnowledgeSyncs(source);
  if (source.kind === "gmail-personal") return configuredGmailSyncs(source);
  if (source.kind !== "postgresql" && source.kind !== "rest-api" && source.kind !== "oceans-x-weather" && source.kind !== "oceans-x-vessel") return [];
  const restApi = source.kind === "rest-api" || source.kind === "oceans-x-weather" || source.kind === "oceans-x-vessel";
  const configuredResponseFormatValue = source.projectBindings
    ?.find((binding) => binding.origin === "configured_source")
    ?.configuration?.responseFormat?.trim().toLowerCase();
  const configuredResponseFormat = configuredResponseFormatValue === "csv"
    ? "CSV"
    : configuredResponseFormatValue === "xml"
      ? "XML"
      : "JSON";
  const configuredResponseTool = configuredResponseFormat === "CSV"
    ? "rest.get_csv"
    : configuredResponseFormat === "XML"
      ? "rest.get_xml"
      : "rest.get_json";
  const id = restApi ? configuredRestApiSyncId(source.id) : configuredPostgresSyncId(source.id);
  return [{
    id,
    sourceId: source.id,
    connectorSourceId: source.id,
    connectorSyncId: id,
    name: restApi ? `${source.name} ${configuredResponseFormat} snapshots` : `${source.name} table snapshots`,
    mode: "batch",
    transactionType: "snapshot",
    status: source.status,
    target: restApi ? `Governed REST API ${configuredResponseFormat} snapshot` : "Governed PostgreSQL table snapshots",
    description: restApi
      ? `On-demand, read-only snapshot sync for the configured REST API ${configuredResponseFormat} records path.`
      : "On-demand snapshot sync for explicitly selected PostgreSQL tables.",
    schedule: "On demand",
    tools: restApi
      ? [configuredResponseTool, "rest.snapshot"]
      : ["postgres.information_schema", "postgres.snapshot"],
    blockers: source.status === "blocked" ? [...source.health.diagnostics] : [],
    objectRefs: restApi ? ["rest:records"] : []
  }];
}

function configuredGmailSyncs(source: DataConnectionSource): DataConnectionSync[] {
  const configuration = source.projectBindings
    ?.find((binding) => binding.origin === "configured_source")
    ?.configuration ?? {};
  const objectRef = configuredGmailObjectRef(configuration);
  const connectorSyncId = `sync-gmail-messages-${configuredGmailUserId(configuration)}`;
  return [{
    id: `${source.id}:${connectorSyncId}`,
    sourceId: source.id,
    connectorSourceId: source.id,
    connectorSyncId,
    name: `${source.name} governed message snapshots`,
    mode: "batch",
    transactionType: "snapshot",
    status: source.status,
    target: "Governed Gmail communication evidence",
    description: "On-demand bounded snapshot followed by Gmail history-cursor incremental synchronization.",
    schedule: "On demand",
    tools: ["gmail.users.messages", "gmail.users.history"],
    blockers: source.status === "blocked" ? [...source.health.diagnostics] : [],
    objectRefs: [objectRef]
  }];
}

function configuredGmailSyncId(sourceId: string, configuration: Record<string, string>): string {
  return `${sourceId}:sync-gmail-messages-${configuredGmailUserId(configuration)}`;
}

function configuredGmailObjectRef(configuration: Record<string, string>): string {
  return `gmail:${configuredGmailUserId(configuration)}:messages`;
}

function configuredGmailUserId(configuration: Record<string, string>): string {
  return textValue(configuration.userId) ?? "me";
}

function configuredSchoolKnowledgeSyncs(source: DataConnectionSource): DataConnectionSync[] {
  const documents = configuredSchoolKnowledgeDocuments(source.projectBindings
    ?.find((binding) => binding.origin === "configured_source")
    ?.configuration?.documentsJson);
  return documents.map((document) => {
    const connectorSyncId = `sync-school-knowledge-${document.id}`;
    return {
      id: `${source.id}:${connectorSyncId}`,
      sourceId: source.id,
      connectorSourceId: source.id,
      connectorSyncId,
      name: `School knowledge: ${document.title}`,
      mode: "batch",
      transactionType: "snapshot",
      status: source.status,
      target: "School Knowledge/Policy Clauses",
      description: `On-demand, read-only snapshot sync for the approved document ${document.title}.`,
      schedule: "On demand",
      tools: ["school-knowledge.documents", "school-knowledge.citation-chunks"],
      blockers: source.status === "blocked" ? [...source.health.diagnostics] : [],
      objectRefs: [`document:${document.id}`]
    };
  });
}

function configuredSchoolKnowledgeSyncIds(sourceId: string, configuration: Record<string, string>): string[] {
  return configuredSchoolKnowledgeDocuments(configuration.documentsJson)
    .map((document) => `${sourceId}:sync-school-knowledge-${document.id}`);
}

function configuredSchoolKnowledgeDocuments(value: string | undefined): Array<{ id: string; title: string }> {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((candidate) => {
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return [];
      const id = textValue((candidate as Record<string, unknown>).id);
      const title = textValue((candidate as Record<string, unknown>).title);
      return id && title ? [{ id, title }] : [];
    });
  } catch {
    return [];
  }
}

function configuredPostgresSyncId(sourceId: string): string {
  return `${sourceId}:sync-postgresql-tables`;
}

function configuredRestApiSyncId(sourceId: string): string {
  return `${sourceId}:sync-rest-records`;
}

function configuredSourceEndpoint(configuration: Record<string, string>): string | undefined {
  const endpointKeys = ["endpoint", "bucketUrl", "serviceEndpoint"];
  for (const key of endpointKeys) {
    const value = textValue(configuration[key]);
    if (value) return value;
  }
  return undefined;
}

function configuredSourceRuntime(
  sourceTypeId: string,
  connectionMode: DataConnectionCreateSourceRequest["connectionMode"]
): DataConnectionSource["runtime"] {
  if (sourceTypeId === "postgresql") return "postgres_client";
  if (sourceTypeId === "redis") return "redis_client";
  if (sourceTypeId === "amazon-s3") return "s3_client";
  if (connectionMode === "agent") return "external_http";
  return "external_http";
}

function configuredSourceAuthMode(credentialMode: string): DataConnectionSource["authMode"] {
  if (credentialMode === "none") return "none";
  if (credentialMode === "apiKey") return "api_key";
  if (credentialMode === "oauth2ClientCredentials") return "oauth2";
  if (credentialMode === "oauth2RefreshToken") return "oauth2";
  if (credentialMode === "runtime") return "local_runtime";
  return "basic";
}

function summarizeRegistry(
  sources: DataConnectionSource[],
  syncs: DataConnectionSync[],
  agents: DataConnectionAgent[],
  webhooks: DataConnectionWebhook[]
): DataConnectionRegistryResponse["summary"] {
  const items: Array<{ status: DataConnectionStatus }> = [
    ...sources,
    ...syncs,
    ...agents,
    ...webhooks
  ];
  return {
    sources: sources.length,
    syncs: syncs.length,
    agents: agents.length,
    webhooks: webhooks.length,
    ready: items.filter((item) => item.status === "ready").length,
    partial: items.filter((item) => item.status === "partial").length,
    blocked: items.filter((item) => item.status === "blocked").length,
    planned: items.filter((item) => item.status === "planned").length
  };
}

function virtualDataConnectionSource(
  resource: PlatformProjectResourceRecord,
  metadata: DataConnectionSourceResourceMetadata,
  baseSource: DataConnectionSource,
  syncs: DataConnectionSync[],
  agents: DataConnectionAgent[],
  webhooks: DataConnectionWebhook[]
): DataConnectionSource {
  return {
    ...baseSource,
    id: resource.resourceId,
    name: resource.name,
    description: metadata.description ?? baseSource.description,
    owner: resource.createdBy || baseSource.owner,
    status: baseSource.status,
    authMode: baseSource.authMode,
    syncIds: syncs.map((sync) => sync.id),
    agentIds: agents.map((agent) => agent.id),
    webhookIds: webhooks.map((webhook) => webhook.id),
    objectRefs: [metadata.objectRef],
    ...dataConnectionSourceSecurityField(baseSource.security, metadata.security),
    projectBindings: [{
      projectId: resource.projectId,
      resourceId: resource.resourceId,
      resourceType: resource.resourceType,
      origin: "configured_source",
      configurationOwner: "runtime"
    }],
    health: {
      ...baseSource.health,
      configured: baseSource.health.configured,
      summary: baseSource.health.summary,
      diagnostics: [
        `Saved object ref: ${metadata.objectRef}`,
        ...baseSource.health.diagnostics
      ]
    }
  };
}

function virtualAgent(
  resource: PlatformProjectResourceRecord,
  agent: DataConnectionAgent
): DataConnectionAgent {
  return {
    ...agent,
    id: `${resource.resourceId}:${agent.id}`,
    sourceId: resource.resourceId
  };
}

function virtualWebhook(
  resource: PlatformProjectResourceRecord,
  webhook: DataConnectionWebhook
): DataConnectionWebhook {
  return {
    ...webhook,
    id: `${resource.resourceId}:${webhook.id}`,
    sourceId: resource.resourceId
  };
}

function virtualSync(
  resource: PlatformProjectResourceRecord,
  metadata: DataConnectionSourceResourceMetadata,
  sync: DataConnectionSync
): DataConnectionSync {
  const outputPath = normalizedOutputFolderDisplayPath(metadata.metadata?.outputFolderPath ?? metadata.path);
  const scopedState = virtualSyncStateForObjectRef(sync, metadata.objectRef);
  return {
    ...sync,
    id: `${resource.resourceId}:${sync.id}`,
    sourceId: resource.resourceId,
    connectorSyncId: sync.id,
    connectorSourceId: metadata.sourceId,
    name: sync.name,
    status: scopedState.status,
    target: outputPath ? `${sync.target} / ${outputPath}` : sync.target,
    rows: metadata.childCount ?? sync.rows,
    objectRefs: scopedState.objectRefs,
    blockers: scopedState.blockers,
    ...(scopedState.readiness ? { readiness: scopedState.readiness } : {})
  };
}

function virtualSyncStateForObjectRef(
  sync: DataConnectionSync,
  objectRef: string
): Pick<DataConnectionSync, "status" | "objectRefs" | "blockers" | "readiness"> {
  const readiness = sync.readiness;
  if (!readiness?.requiredObjectRefs.includes(objectRef)) {
    return {
      status: sync.status,
      objectRefs: sync.objectRefs?.length ? [...sync.objectRefs] : [objectRef],
      blockers: [...sync.blockers],
      ...(readiness ? { readiness } : {})
    };
  }

  const domain = /^(?:entityset|navigation):([^/]+)\//i.exec(objectRef)?.[1];
  const unknownDomains = domain
    ? readiness.unknownDomains.filter((candidate) => candidate.toLowerCase() === domain.toLowerCase())
    : [];
  const available = readiness.availableObjectRefs.includes(objectRef);
  const missing = readiness.missingObjectRefs.includes(objectRef);
  const scopedReadiness: NonNullable<DataConnectionSync["readiness"]> = {
    requiredObjectRefs: [objectRef],
    availableObjectRefs: available ? [objectRef] : [],
    missingObjectRefs: missing ? [objectRef] : [],
    unknownDomains
  };
  if (available && !missing && unknownDomains.length === 0) {
    return {
      status: "ready",
      objectRefs: [objectRef],
      blockers: [],
      readiness: scopedReadiness
    };
  }
  return {
    status: "blocked",
    objectRefs: [],
    blockers: [`Saved source object scope is unavailable or unverified: ${objectRef}.`],
    readiness: scopedReadiness
  };
}

function normalizedOutputFolderDisplayPath(path: string | undefined): string | undefined {
  const trimmed = path?.trim();
  if (!trimmed) return undefined;
  const separator = trimmed.includes("/") ? "/" : " / ";
  const parts = trimmed.split(separator).map((part) => part.trim()).filter(Boolean);
  const normalizedParts = parts.filter((part, index) => index === 0 || part.toLowerCase() !== parts[index - 1]?.toLowerCase());
  const normalized = normalizedParts.join(separator);
  return normalized;
}

export function dataConnectionSourceResourceMetadata(
  resource: PlatformProjectResourceRecord
): DataConnectionSourceResourceMetadata | null {
  if (resource.resourceType !== DATA_CONNECTION_SOURCE_RESOURCE_TYPE) return null;
  const metadata = resource.metadata?.dataConnection;
  if (!metadata || typeof metadata !== "object") return null;
  const value = metadata as Record<string, unknown>;
  if (value.kind !== DATA_CONNECTION_SOURCE_RESOURCE_KIND) return null;
  const sourceTypeId = textValue(value.sourceTypeId);
  const sourceId = textValue(value.sourceId);
  const objectRef = textValue(value.objectRef);
  if (!sourceTypeId || !sourceId || !objectRef) return null;
  return {
    kind: DATA_CONNECTION_SOURCE_RESOURCE_KIND,
    sourceTypeId,
    sourceId,
    objectRef,
    ...(textValue(value.objectType) ? { objectType: textValue(value.objectType) } : {}),
    ...(textValue(value.path) ? { path: textValue(value.path) } : {}),
    ...(textValue(value.description) ? { description: textValue(value.description) } : {}),
    ...(typeof value.childCount === "number" && Number.isFinite(value.childCount) ? { childCount: Math.max(0, Math.floor(value.childCount)) } : {}),
    ...(value.metadata && typeof value.metadata === "object" ? { metadata: stringRecord(value.metadata as Record<string, unknown>) } : {}),
    ...(dataConnectionSourceSecurityPolicy(value.security) ? { security: dataConnectionSourceSecurityPolicy(value.security)! } : {}),
    syncIds: Array.isArray(value.syncIds) ? value.syncIds.map(textValue).filter((item): item is string => Boolean(item)) : [],
    savedAt: textValue(value.savedAt) ?? resource.updatedAt
  };
}

export function dataConnectionSyncConfigurationResourceMetadata(
  resource: PlatformProjectResourceRecord
): DataConnectionSyncConfigurationResourceMetadata | null {
  if (resource.resourceType !== DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_TYPE || resource.status === "archived") return null;
  const metadata = objectRecord(resource.metadata);
  const value = objectRecord(metadata.dataConnection ?? metadata);
  if (value.kind !== DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_KIND || value.version !== 1) return null;
  const sourceId = textValue(value.sourceId);
  const syncId = textValue(value.syncId);
  const configuration = dataConnectionSyncConfiguration(value.configuration);
  if (!sourceId || !syncId || !configuration) return null;
  return {
    kind: DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_KIND,
    sourceId,
    syncId,
    version: 1,
    configuration,
    savedAt: textValue(value.savedAt) ?? resource.updatedAt
  };
}

function dataConnectionSyncConfiguration(value: unknown): DataConnectionSyncConfiguration | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.version !== 1 || !isSyncTransactionType(record.transactionType) || typeof record.allowSchemaChanges !== "boolean") {
    return null;
  }
  const maximumDurationMs = positiveInteger(record.maximumDurationMs);
  if (record.maximumDurationMs !== undefined && maximumDurationMs === undefined) return null;
  const timestampValue = record.timestampWithoutTimezone;
  let timestampWithoutTimezone: DataConnectionSyncConfiguration["timestampWithoutTimezone"] | undefined;
  if (timestampValue !== undefined) {
    if (!timestampValue || typeof timestampValue !== "object" || Array.isArray(timestampValue)) return null;
    const timestamp = timestampValue as Record<string, unknown>;
    if (timestamp.mode !== "string" && timestamp.mode !== "timestamp" && timestamp.mode !== "long") return null;
    const timezone = textValue(timestamp.timezone);
    if (timestamp.mode === "timestamp" && (!timezone || !isValidDataConnectionTimeZone(timezone))) return null;
    timestampWithoutTimezone = {
      mode: timestamp.mode,
      ...(timezone ? { timezone } : {})
    };
  }
  return {
    version: 1,
    transactionType: record.transactionType,
    allowSchemaChanges: record.allowSchemaChanges,
    ...(maximumDurationMs !== undefined ? { maximumDurationMs } : {}),
    ...(timestampWithoutTimezone ? { timestampWithoutTimezone } : {})
  };
}

function isSyncTransactionType(value: unknown): value is DataConnectionSyncConfiguration["transactionType"] {
  return value === "snapshot" || value === "append" || value === "update";
}

function positiveInteger(value: unknown): number | undefined {
  const numeric = Math.trunc(Number(value));
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

export function dataConnectionConfiguredSourceResourceMetadata(
  resource: PlatformProjectResourceRecord
): DataConnectionConfiguredSourceResourceMetadata | null {
  if (resource.resourceType !== DATA_CONNECTION_SOURCE_RESOURCE_TYPE) return null;
  const metadata = resource.metadata?.dataConnection;
  if (!metadata || typeof metadata !== "object") return null;
  const value = metadata as Record<string, unknown>;
  if (value.kind !== DATA_CONNECTION_CONFIGURED_SOURCE_RESOURCE_KIND) return null;
  const sourceTypeId = textValue(value.sourceTypeId);
  const credentialMode = textValue(value.credentialMode);
  const egressPolicyId = textValue(value.egressPolicyId);
  const locationPath = textValue(value.locationPath);
  const connectionMode = value.connectionMode;
  if (!sourceTypeId || !credentialMode || !egressPolicyId || !locationPath) return null;
  if (connectionMode !== "direct" && connectionMode !== "agent") return null;
  return {
    kind: DATA_CONNECTION_CONFIGURED_SOURCE_RESOURCE_KIND,
    sourceTypeId,
    connectionMode,
    egressPolicyId,
    credentialMode,
    configuration: value.configuration && typeof value.configuration === "object"
      ? stringRecord(value.configuration as Record<string, unknown>)
      : {},
    locationPath,
    ...(textValue(value.description) ? { description: textValue(value.description) } : {}),
    ...(dataConnectionSourceSecurityPolicy(value.security) ? { security: dataConnectionSourceSecurityPolicy(value.security)! } : {}),
    savedAt: textValue(value.savedAt) ?? resource.updatedAt
  };
}

export function dataConnectionSourceSecurityPolicy(value: unknown): DataConnectionSourceAccessPolicy | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const policyId = textValue(record.policyId);
  const markings = stringArray(record.markings);
  const read = dataConnectionAccessPrincipalSet(record.read);
  const operate = dataConnectionAccessPrincipalSet(record.operate);
  const manage = dataConnectionAccessPrincipalSet(record.manage);
  if (!policyId && !markings.length && !read && !operate && !manage) return null;
  return {
    ...(policyId ? { policyId } : {}),
    markings,
    ...(read ? { read } : {}),
    ...(operate ? { operate } : {}),
    ...(manage ? { manage } : {})
  };
}

export function dataConnectionSourceSecurityPolicyFromResource(
  resource: PlatformProjectResourceRecord
): DataConnectionSourceAccessPolicy | null {
  return dataConnectionSourceResourceMetadata(resource)?.security
    ?? dataConnectionConfiguredSourceResourceMetadata(resource)?.security
    ?? null;
}

function dataConnectionAccessPrincipalSet(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const actors = stringArray(record.actors);
  const groups = stringArray(record.groups);
  return actors.length || groups.length ? { actors, groups } : null;
}

function mergeDataConnectionSourceSecurity(
  base: DataConnectionSourceAccessPolicy | undefined,
  override: DataConnectionSourceAccessPolicy | undefined
): DataConnectionSourceAccessPolicy | undefined {
  if (!base && !override) return undefined;
  const policyId = override?.policyId ?? base?.policyId;
  const read = override?.read ?? base?.read;
  const operate = override?.operate ?? base?.operate;
  const manage = override?.manage ?? base?.manage;
  return {
    ...(policyId ? { policyId } : {}),
    markings: Array.from(new Set([...(base?.markings ?? []), ...(override?.markings ?? [])])),
    ...(read ? { read: clonePrincipalSet(read) } : {}),
    ...(operate ? { operate: clonePrincipalSet(operate) } : {}),
    ...(manage ? { manage: clonePrincipalSet(manage) } : {})
  };
}

function dataConnectionSourceSecurityField(
  base: DataConnectionSourceAccessPolicy | undefined,
  override: DataConnectionSourceAccessPolicy | undefined
): { security?: DataConnectionSourceAccessPolicy } {
  const security = mergeDataConnectionSourceSecurity(base, override);
  return security ? { security } : {};
}

function clonePrincipalSet(value: NonNullable<DataConnectionSourceAccessPolicy["read"]>) {
  return { actors: [...value.actors], groups: [...value.groups] };
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? Array.from(new Set(value.map(textValue).filter((item): item is string => Boolean(item))))
    : [];
}

function savedSourceResource(
  resource: PlatformProjectResourceRecord,
  metadata: DataConnectionSourceResourceMetadata
): DataConnectionSavedSourceResource {
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType,
    sourceId: resource.resourceId,
    sourceTypeId: metadata.sourceTypeId,
    objectRef: metadata.objectRef,
    name: resource.name,
    ...(metadata.description ? { description: metadata.description } : {}),
    syncIds: metadata.syncIds.map((syncId) => `${resource.resourceId}:${syncId}`)
  };
}

function dataConnectionSourceIdForSourceType(sourceTypeId: string): string {
  if (sourceTypeId === "codebeamer-rest") return CODEBEAMER_SOURCE_ID;
  if (sourceTypeId === "windchill-wrs") return WINDCHILL_SOURCE_ID;
  if (sourceTypeId === "postgresql") return POSTGRES_SOURCE_ID;
  if (sourceTypeId === "redis") return REDIS_SOURCE_ID;
  if (sourceTypeId === "amazon-s3") return S3_SOURCE_ID;
  return `source-${sourceTypeId}`;
}

function sourceSystemName(sourceTypeId: string): string {
  if (sourceTypeId === "codebeamer-rest") return "PTC Codebeamer";
  if (sourceTypeId === "windchill-wrs") return "PTC Windchill";
  return sourceTypeId;
}

function dataConnectionDiscoveredSourceSyncIds({
  baseSource,
  declaredSyncIds,
  objectRef,
  registry,
  sourceId,
  sourceTypeId
}: {
  baseSource?: DataConnectionSource;
  declaredSyncIds?: string[];
  objectRef: string;
  registry: DataConnectionRegistryResponse;
  sourceId: string;
  sourceTypeId: string;
}): string[] {
  const normalizedDeclaredSyncIds = (declaredSyncIds ?? []).flatMap((declaredSyncId) => {
    const exact = registry.syncs.find((sync) => sync.id === declaredSyncId || sync.connectorSyncId === declaredSyncId);
    if (exact) return [exact.id];
    const connector = registry.syncs.find((sync) =>
      declaredSyncId.endsWith(`:${sync.id}`)
      || Boolean(sync.connectorSyncId && declaredSyncId.endsWith(`:${sync.connectorSyncId}`))
    );
    return connector ? [connector.id] : [];
  });
  const candidateSyncIds = normalizedDeclaredSyncIds.length
    ? normalizedDeclaredSyncIds
    : baseSource?.syncIds.length
      ? baseSource.syncIds
      : registry.syncs.filter((sync) => sync.sourceId === sourceId || sync.sourceId === baseSource?.id).map((sync) => sync.id);
  const scopedSyncIds = sourceTypeScopedSyncIds(sourceTypeId, objectRef);
  if (!scopedSyncIds.length) return candidateSyncIds;
  const matchingSyncIds = candidateSyncIds.filter((syncId) => {
    const sync = registry.syncs.find((candidate) => candidate.id === syncId);
    return scopedSyncIds.some((scopedSyncId) =>
      syncId === scopedSyncId
      || syncId.endsWith(`:${scopedSyncId}`)
      || sync?.connectorSyncId === scopedSyncId
    );
  });
  return matchingSyncIds.length ? matchingSyncIds : candidateSyncIds;
}

function sourceTypeScopedSyncIds(sourceTypeId: string, objectRef: string): string[] {
  const normalizedRef = objectRef.trim();
  if (sourceTypeId === "codebeamer-rest" && /^tracker:[^:\s]+$/i.test(normalizedRef)) return [CODEBEAMER_SYNC_ID];
  if (sourceTypeId !== "windchill-wrs") return [];
  const entityRef = /^entityset:([^/]+)\/([^/]+)$/i.exec(normalizedRef);
  if (!entityRef) {
    if (/^domain:[^:\s]+$/i.test(normalizedRef)) return [WINDCHILL_SYNC_ID];
    return [];
  }
  const domain = entityRef[1]?.toLowerCase();
  const entitySet = entityRef[2]?.toLowerCase();
  if (domain === "dataadmin") return [WINDCHILL_DATA_ADMIN_SYNC_ID];
  if (domain === "prodmgmt" && ["parts", "partuses"].includes(entitySet ?? "")) return [WINDCHILL_PARTS_SYNC_ID];
  if (domain === "docmgmt" && ["documents", "documentcontents", "documentuses"].includes(entitySet ?? "")) return [WINDCHILL_DOCUMENTS_SYNC_ID];
  if (domain === "caddocumentmgmt" && ["caddocuments", "caddocumentuses", "buildrules"].includes(entitySet ?? "")) return [WINDCHILL_CAD_SYNC_ID];
  if (domain === "changemgmt" && ["changerequests", "changenotices", "changetasks", "changeables"].includes(entitySet ?? "")) return [WINDCHILL_CHANGE_SYNC_ID];
  if (domain === "principalmgmt") return [WINDCHILL_PRINCIPAL_SYNC_ID];
  return [WINDCHILL_SYNC_ID];
}

function slug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "source";
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringRecord(value: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, entry]) => [key.trim(), typeof entry === "string" ? entry.trim() : String(entry ?? "").trim()] as const)
      .filter(([key, entry]) => Boolean(key && entry))
  );
}

function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

function routeInputError(message: string): Error & { status: number } {
  const error = new Error(message) as Error & { status: number };
  error.status = 400;
  return error;
}
