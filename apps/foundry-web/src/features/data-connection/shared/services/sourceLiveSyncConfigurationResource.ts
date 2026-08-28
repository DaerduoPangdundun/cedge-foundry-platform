import type {
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionSyncConfiguration,
  DataConnectionSyncTransactionType
} from "#shared/data-connection";
import { ApiError, apiGet, apiPatch, apiPost } from "../../../../shared/api";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse
} from "../../../../shared/types";

const SYNC_CONFIGURATION_RESOURCE_TYPE = "data-connection-sync-configuration";
const SYNC_CONFIGURATION_RESOURCE_KIND = "data_connection_sync_configuration";
const SYNC_CONFIGURATION_RESOURCE_VERSION = 1;
const SYNC_CONFIGURATION_RESOURCE_TAG = "sync-configuration";

export interface SourceLiveSyncConfigurationSnapshot {
  allowSchemaChanges: boolean;
  objectRefs: string[];
  planDiagnostics: string[];
  savedAt: string;
  sourceId: string;
  sourceName: string;
  syncId: string;
  syncName: string;
  target: string;
  transactionType: DataConnectionSyncTransactionType;
  maximumDurationMs?: number;
  timestampWithoutTimezone?: DataConnectionSyncConfiguration["timestampWithoutTimezone"];
  version: typeof SYNC_CONFIGURATION_RESOURCE_VERSION;
}

interface SourceLiveSyncConfigurationResourceMetadata {
  configuration: SourceLiveSyncConfigurationSnapshot;
  kind: typeof SYNC_CONFIGURATION_RESOURCE_KIND;
  sourceId: string;
  syncId: string;
  version: typeof SYNC_CONFIGURATION_RESOURCE_VERSION;
}

export function sourceLiveSyncConfigurationResourceId({
  projectId,
  sourceId,
  syncId
}: {
  projectId: string;
  sourceId: string;
  syncId: string;
}): string {
  return `data-connection-sync-config:${projectId}:${sourceId}:${syncId}`;
}

export function sourceLiveSyncConfigurationFromProjectResource(
  resource: PlatformProjectResourceRecord | null | undefined,
  request: {
    sourceId: string;
    syncId: string;
  }
): SourceLiveSyncConfigurationSnapshot | null {
  if (!resource || resource.resourceType !== SYNC_CONFIGURATION_RESOURCE_TYPE || resource.status === "archived") return null;
  const metadata = sourceLiveSyncConfigurationResourceMetadata(resource.metadata);
  if (!metadata || metadata.sourceId !== request.sourceId || metadata.syncId !== request.syncId) return null;
  return metadata.configuration;
}

export async function readSourceLiveSyncConfiguration({
  projectId,
  sourceId,
  syncId
}: {
  projectId: string | null;
  sourceId: string;
  syncId: string | null;
}): Promise<SourceLiveSyncConfigurationSnapshot | null> {
  if (!projectId || !syncId) return null;
  const resource = await readSourceLiveSyncConfigurationResource({ projectId, sourceId, syncId });
  return sourceLiveSyncConfigurationFromProjectResource(resource, { sourceId, syncId });
}

export async function writeSourceLiveSyncConfiguration({
  configuration,
  projectId
}: {
  configuration: SourceLiveSyncConfigurationSnapshot;
  projectId: string | null;
}): Promise<PlatformProjectResourceRecord | null> {
  if (!projectId) return null;
  const body = sourceLiveSyncConfigurationResourceBody({ configuration, projectId });
  const resourcePath = sourceLiveSyncConfigurationResourcePath({
    projectId,
    sourceId: configuration.sourceId,
    syncId: configuration.syncId
  });
  try {
    const response = await apiPatch<PlatformProjectResourceResponse>(resourcePath, body);
    return response.resource;
  } catch (error) {
    if (!isMissingProjectResource(error)) throw error;
    const response = await apiPost<PlatformProjectResourceResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/resources`,
      body
    );
    return response.resource;
  }
}

export function sourceLiveSyncConfigurationSnapshot({
  objectRefs,
  allowSchemaChanges = false,
  maximumDurationMs,
  plan,
  savedAt,
  sourceId,
  sourceName,
  syncId,
  syncName,
  target,
  transactionType,
  timestampWithoutTimezone
}: {
  allowSchemaChanges?: boolean;
  objectRefs: string[];
  maximumDurationMs?: number;
  plan: DataConnectionConnectorPlanSyncResponse | null;
  savedAt: string;
  sourceId: string;
  sourceName: string;
  syncId: string;
  syncName: string;
  target: string;
  transactionType: DataConnectionSyncTransactionType;
  timestampWithoutTimezone?: DataConnectionSyncConfiguration["timestampWithoutTimezone"];
}): SourceLiveSyncConfigurationSnapshot {
  const normalizedMaximumDurationMs = typeof maximumDurationMs === "number" && Number.isFinite(maximumDurationMs) && maximumDurationMs > 0
    ? Math.trunc(maximumDurationMs)
    : undefined;
  return {
    allowSchemaChanges,
    objectRefs: [...new Set(objectRefs.map((value) => value.trim()).filter(Boolean))],
    planDiagnostics: plan?.diagnostics.map((diagnostic) => diagnostic.message) ?? [],
    savedAt,
    sourceId,
    sourceName,
    syncId,
    syncName,
    target,
    transactionType,
    ...(normalizedMaximumDurationMs !== undefined ? { maximumDurationMs: normalizedMaximumDurationMs } : {}),
    ...(timestampWithoutTimezone ? { timestampWithoutTimezone } : {}),
    version: SYNC_CONFIGURATION_RESOURCE_VERSION
  };
}

async function readSourceLiveSyncConfigurationResource(request: {
  projectId: string;
  sourceId: string;
  syncId: string;
}): Promise<PlatformProjectResourceRecord | null> {
  try {
    const response = await apiGet<PlatformProjectResourceResponse>(sourceLiveSyncConfigurationResourcePath(request));
    return response.resource;
  } catch (error) {
    if (isMissingProjectResource(error)) return null;
    throw error;
  }
}

function sourceLiveSyncConfigurationResourcePath(request: {
  projectId: string;
  sourceId: string;
  syncId: string;
}): string {
  return `/api/projects/${encodeURIComponent(request.projectId)}/resources/${encodeURIComponent(sourceLiveSyncConfigurationResourceId(request))}`;
}

function isMissingProjectResource(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

function sourceLiveSyncConfigurationResourceBody({
  configuration,
  projectId
}: {
  configuration: SourceLiveSyncConfigurationSnapshot;
  projectId: string;
}) {
  return {
    resourceId: sourceLiveSyncConfigurationResourceId({
      projectId,
      sourceId: configuration.sourceId,
      syncId: configuration.syncId
    }),
    name: `${configuration.syncName} sync configuration`,
    kind: "file",
    resourceType: SYNC_CONFIGURATION_RESOURCE_TYPE,
    icon: "exchange",
    status: "active",
    section: "dataConnection",
    tags: [
      "data-connection",
      SYNC_CONFIGURATION_RESOURCE_TAG,
      `source:${configuration.sourceId}`,
      `sync:${configuration.syncId}`,
      `transaction:${configuration.transactionType}`
    ],
    metadata: sourceLiveSyncConfigurationMetadataEnvelope(configuration)
  };
}

function sourceLiveSyncConfigurationMetadataEnvelope(
  configuration: SourceLiveSyncConfigurationSnapshot
): SourceLiveSyncConfigurationResourceMetadata {
  return {
    configuration,
    kind: SYNC_CONFIGURATION_RESOURCE_KIND,
    sourceId: configuration.sourceId,
    syncId: configuration.syncId,
    version: SYNC_CONFIGURATION_RESOURCE_VERSION
  };
}

function sourceLiveSyncConfigurationResourceMetadata(
  value: unknown
): SourceLiveSyncConfigurationResourceMetadata | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Partial<SourceLiveSyncConfigurationResourceMetadata>;
  if (record.kind !== SYNC_CONFIGURATION_RESOURCE_KIND || record.version !== SYNC_CONFIGURATION_RESOURCE_VERSION) return null;
  if (typeof record.sourceId !== "string" || !record.sourceId) return null;
  if (typeof record.syncId !== "string" || !record.syncId) return null;
  if (!sourceLiveSyncConfigurationSnapshotMetadata(record.configuration)) return null;
  return record as SourceLiveSyncConfigurationResourceMetadata;
}

function sourceLiveSyncConfigurationSnapshotMetadata(value: unknown): SourceLiveSyncConfigurationSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Partial<SourceLiveSyncConfigurationSnapshot>;
  if (record.version !== SYNC_CONFIGURATION_RESOURCE_VERSION) return null;
  if (typeof record.allowSchemaChanges !== "boolean") return null;
  if (!isSyncTransactionType(record.transactionType)) return null;
  if (typeof record.sourceId !== "string" || !record.sourceId) return null;
  if (typeof record.sourceName !== "string") return null;
  if (typeof record.syncId !== "string" || !record.syncId) return null;
  if (typeof record.syncName !== "string") return null;
  if (typeof record.target !== "string") return null;
  if (typeof record.savedAt !== "string" || Number.isNaN(Date.parse(record.savedAt))) return null;
  if (!Array.isArray(record.objectRefs) || !record.objectRefs.every((item) => typeof item === "string")) return null;
  if (!Array.isArray(record.planDiagnostics) || !record.planDiagnostics.every((item) => typeof item === "string")) return null;
  if (record.maximumDurationMs !== undefined && (typeof record.maximumDurationMs !== "number" || !Number.isFinite(record.maximumDurationMs) || record.maximumDurationMs <= 0)) return null;
  return record as SourceLiveSyncConfigurationSnapshot;
}

function isSyncTransactionType(value: unknown): value is DataConnectionSyncTransactionType {
  return value === "snapshot" || value === "append" || value === "update";
}
