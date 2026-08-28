import type {
  DataConnectionAgent,
  DataConnectionConnectorDiscoverSourcesRequest,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorInspectSchemaRequest,
  DataConnectionConnectorInspectSchemaResponse,
  DataConnectionConnectorManifest,
  DataConnectionConnectorPlanSyncRequest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorPreviewRecordsRequest,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionConnectorTestConnectionRequest,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionConnectorWriteBackRequest,
  DataConnectionConnectorWriteBackResponse,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse,
  DataConnectionSourceType,
  DataConnectionSync,
  DataConnectionWebhook
} from "#shared/data-connection";
import type { DataConnectionConnectorArtifactStore } from "./connector_artifact_store.js";

export interface DataConnectionConnectorCatalog {
  sourceTypes: DataConnectionSourceType[];
  sources: DataConnectionSource[];
  syncs: DataConnectionSync[];
  agents: DataConnectionAgent[];
  webhooks: DataConnectionWebhook[];
  governance: DataConnectionRegistryResponse["governance"];
}

export interface DataConnectionConnectorExecutionOptions {
  signal?: AbortSignal;
  artifactStore?: DataConnectionConnectorArtifactStore;
}

export interface DataConnectionConnectorSyncRuntime {
  plan?(
    request: DataConnectionConnectorPlanSyncRequest,
    options?: DataConnectionConnectorExecutionOptions
  ): Promise<DataConnectionConnectorPlanSyncResponse> | DataConnectionConnectorPlanSyncResponse;
  run?(
    request: DataConnectionConnectorRunSyncRequest,
    options?: DataConnectionConnectorExecutionOptions
  ): Promise<DataConnectionConnectorRunSyncResponse> | DataConnectionConnectorRunSyncResponse;
}

export interface DataConnectionConnectorWritebackRuntime {
  execute(
    request: DataConnectionConnectorWriteBackRequest,
    options?: DataConnectionConnectorExecutionOptions
  ): Promise<DataConnectionConnectorWriteBackResponse> | DataConnectionConnectorWriteBackResponse;
}

export interface DataConnectionConnectorAdapter {
  manifest: DataConnectionConnectorManifest;
  sourceIds?: string[];
  /** Executable materialization contracts owned by this loaded adapter. */
  capabilityContracts?: DataConnectionSourceType["capabilityContracts"];
  /**
   * Runtime factories that are instantiated only after a project source exists.
   * Registry materialization uses this evidence instead of treating a
   * configuration schema as proof that connector operations are executable.
   */
  configuredSourceRuntime?: {
    sourceTypeIds: string[];
    operations: DataConnectionConnectorManifest["operations"];
    capabilityContracts?: DataConnectionSourceType["capabilityContracts"];
  };
  catalog(
    generatedAt: string,
    options?: DataConnectionConnectorExecutionOptions
  ): Promise<DataConnectionConnectorCatalog> | DataConnectionConnectorCatalog;
  sourceSchema?(sourceId: string): Promise<DataConnectionSourceSchemaResponse | null> | DataConnectionSourceSchemaResponse | null;
  sourcePreview?(
    sourceId: string,
    request?: DataConnectionSourcePreviewRequest
  ): Promise<DataConnectionSourcePreviewResponse | null> | DataConnectionSourcePreviewResponse | null;
  testConnection?(
    request: DataConnectionConnectorTestConnectionRequest,
    options?: DataConnectionConnectorExecutionOptions
  ): Promise<DataConnectionConnectorTestConnectionResponse> | DataConnectionConnectorTestConnectionResponse;
  discoverSources?(
    request: DataConnectionConnectorDiscoverSourcesRequest,
    options?: DataConnectionConnectorExecutionOptions
  ): Promise<DataConnectionConnectorDiscoverSourcesResponse> | DataConnectionConnectorDiscoverSourcesResponse;
  inspectSchema?(
    request: DataConnectionConnectorInspectSchemaRequest,
    options?: DataConnectionConnectorExecutionOptions
  ): Promise<DataConnectionConnectorInspectSchemaResponse> | DataConnectionConnectorInspectSchemaResponse;
  previewRecords?(
    request: DataConnectionConnectorPreviewRecordsRequest,
    options?: DataConnectionConnectorExecutionOptions
  ): Promise<DataConnectionConnectorPreviewRecordsResponse> | DataConnectionConnectorPreviewRecordsResponse;
  sync?: DataConnectionConnectorSyncRuntime;
  writeback?: DataConnectionConnectorWritebackRuntime;
}

export function connectorAdapterOperationNames(
  adapter: DataConnectionConnectorAdapter
): DataConnectionConnectorManifest["operations"] {
  const operations: DataConnectionConnectorManifest["operations"] = [];
  if (adapter.testConnection) operations.push("testConnection");
  if (adapter.discoverSources) operations.push("discoverSources");
  if (adapter.inspectSchema) operations.push("inspectSchema");
  if (adapter.previewRecords) operations.push("previewRecords");
  if (adapter.sync?.plan) operations.push("planSync");
  if (adapter.sync?.run) operations.push("runSync");
  if (adapter.writeback?.execute) operations.push("writeBackRecords");
  return operations;
}
