import type {
  DataConnectionHealth,
  DataConnectionRuntime,
  DataConnectionEgressMode,
  DataConnectionSource,
  DataConnectionStatus,
  DataConnectionSourceType,
  DataConnectionSourceTypeOperation,
  DataConnectionSyncMode,
  DataConnectionSyncReadiness,
  DataConnectionSyncRunRecord,
  DataConnectionSyncSnapshot,
  DataConnectionSyncTransactionType,
  DataConnectionWorkerType
} from "./data_connection_core.js";
import type {
  DataConnectionSchemaField,
  DataConnectionSourcePreviewResponse
} from "./data_connection_operations.js";
import type { PageEnvelope } from "../../pagination.js";

export type DataConnectionConnectorRuntimePlacement =
  | "api_adapter"
  | "connector_package"
  | "connector_service"
  | "external_runtime";

export type DataConnectionConnectorAuthMode =
  | "none"
  | "basic"
  | "api_key"
  | "oauth_client_credentials"
  | "platform_secret"
  | "local_runtime";

export type DataConnectionConnectorCapability =
  | "test_connection"
  | "discover_sources"
  | "inspect_schema"
  | "preview_records"
  | "plan_sync"
  | "run_sync"
  | "webhook_events"
  | "governed_writeback"
  | "governed_delete"
  | "governed_link_writeback"
  | (string & {});

export type DataConnectionConnectorOperation = DataConnectionSourceTypeOperation;

export const DATA_CONNECTION_CONNECTOR_SYNC_STREAM_MEDIA_TYPE = "application/x-foundry-connector-sync-ndjson";
export const DATA_CONNECTION_CONNECTOR_SYNC_STREAM_VERSION = 2;

export interface DataConnectionConnectorAuthDescriptor {
  mode: DataConnectionConnectorAuthMode;
  secretRefRequired: boolean;
  fields: Array<{
    name: string;
    label: string;
    secret: boolean;
    required: boolean;
    description?: string;
  }>;
}

export interface DataConnectionConnectorRuntimeDescriptor {
  placement: DataConnectionConnectorRuntimePlacement;
  adapterId: string;
  packageName?: string;
  serviceName?: string;
  image?: string;
  entrypoint?: string;
  notes?: string[];
  /** Required before an out-of-process runSync may return row-bearing artifacts. */
  artifactTransport?: "platform_blob_ndjson_v1";
  worker?: {
    type: DataConnectionWorkerType;
    isolation: "shared_process" | "service_process" | "job_container";
  };
  network?: {
    egress: DataConnectionEgressMode[];
    defaultEgress?: DataConnectionEgressMode;
    /** Agent proxy is a network path only and cannot execute connector capabilities. */
    agentProxyRole?: "network_only";
  };
}

/** Connector execution may run on an Agent only when the manifest says so explicitly. */
export function dataConnectionConnectorUsesLegacyAgentWorker(
  manifest: DataConnectionConnectorManifest
): boolean {
  return manifest.runtime.worker?.type === "agent_worker";
}

export interface DataConnectionConnectorManifest {
  id: string;
  sourceTypeId: string;
  name: string;
  vendor: string;
  family: string;
  protocol: string;
  version: string;
  status: DataConnectionSourceType["status"];
  capabilities: DataConnectionConnectorCapability[];
  operations: DataConnectionConnectorOperation[];
  auth: DataConnectionConnectorAuthDescriptor;
  runtime: DataConnectionConnectorRuntimeDescriptor;
  tags: string[];
  configSchema?: {
    version: string;
    fields: Array<{
      name: string;
      type: "string" | "number" | "boolean" | "secret" | "select" | "multiselect";
      required: boolean;
      label: string;
      description?: string;
      options?: string[];
    }>;
  };
  governance: {
    dataClassification: string[];
    networkPolicy: string;
    writebackPolicy: string;
    auditEvents: string[];
  };
}

export type DataConnectionConnectorAgentTopologyMode =
  | "local_agent"
  | "lan_service"
  | "reverse_tunnel";

export type DataConnectionConnectorAgentReachability =
  | "platform_calls_agent"
  | "agent_calls_platform";

export type DataConnectionConnectorAgentDispatchEgressDecision =
  | "allowed"
  | "blocked"
  | "not_applicable";

export interface DataConnectionConnectorAgentDispatchEgress {
  kind: "data_connection_connector_agent_dispatch_egress";
  decision: DataConnectionConnectorAgentDispatchEgressDecision;
  rule:
    | "local_loopback"
    | "allowlisted_host"
    | "reverse_tunnel"
    | "invalid_endpoint"
    | "topology_mismatch"
    | "host_not_allowlisted"
    | "insecure_http_blocked";
  evaluatedAt: string;
  endpoint?: string;
  protocol?: "http" | "https";
  hostname?: string;
  diagnostics: DataConnectionConnectorDiagnostic[];
}

export interface DataConnectionConnectorAgentRegistrationRequest {
  kind: "data_connection_connector_agent_registration_request";
  agentId: string;
  displayName: string;
  topologyMode: DataConnectionConnectorAgentTopologyMode;
  reachability: DataConnectionConnectorAgentReachability;
  endpoint?: string;
  tunnelId?: string;
  connectorManifests: DataConnectionConnectorManifest[];
  capabilities: string[];
  claimToken?: string;
  generatedAt: string;
}

export interface DataConnectionConnectorAgentLease {
  kind: "data_connection_connector_agent_lease";
  agentId: string;
  leaseId: string;
  topologyMode: DataConnectionConnectorAgentTopologyMode;
  expiresAt: string;
  heartbeatIntervalSeconds: number;
  dispatchMode: "direct_http" | "reverse_tunnel";
}

export interface DataConnectionConnectorAgentRegistrationResponse {
  ok: boolean;
  kind: "data_connection_connector_agent_registration_response";
  generatedAt: string;
  lease?: DataConnectionConnectorAgentLease;
  dispatchEgress?: DataConnectionConnectorAgentDispatchEgress;
  diagnostics: DataConnectionConnectorDiagnostic[];
}

export interface DataConnectionConnectorAgentHeartbeatRequest {
  kind: "data_connection_connector_agent_heartbeat_request";
  agentId: string;
  leaseId: string;
  generatedAt: string;
  status: DataConnectionStatus;
  connectorIds: string[];
  diagnostics: DataConnectionConnectorDiagnostic[];
}

export interface DataConnectionConnectorAgentHeartbeatResponse {
  ok: boolean;
  kind: "data_connection_connector_agent_heartbeat_response";
  generatedAt: string;
  accepted: boolean;
  nextHeartbeatIntervalSeconds: number;
  diagnostics: DataConnectionConnectorDiagnostic[];
}

export interface DataConnectionConnectorAgentRecord {
  agentId: string;
  displayName: string;
  topologyMode: DataConnectionConnectorAgentTopologyMode;
  reachability: DataConnectionConnectorAgentReachability;
  endpoint?: string;
  tunnelId?: string;
  connectorIds: string[];
  claimFingerprint?: string;
  status: DataConnectionStatus;
  lease?: DataConnectionConnectorAgentLease;
  dispatchEgress?: DataConnectionConnectorAgentDispatchEgress;
  registeredAt: string;
  lastHeartbeatAt?: string;
  diagnostics: DataConnectionConnectorDiagnostic[];
}

export interface DataConnectionConnectorAgentsResponse extends PageEnvelope<DataConnectionConnectorAgentRecord, DataConnectionConnectorAgentCursor> {
    ok: boolean;
    kind: "data_connection_connector_agents";
    generatedAt: string;
}

export interface DataConnectionConnectorAgentCursor {
  agentId: string;
}

export interface DataConnectionConnectorRequestBase {
  connectorId: string;
  sourceTypeId: string;
  idempotencyKey?: string;
  sourceId?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
  branchName?: string;
  requestedBy?: string;
  config?: Record<string, unknown>;
  secretRef?: string;
}

export interface DataConnectionConnectorTestConnectionRequest extends DataConnectionConnectorRequestBase {
  operation: "testConnection";
}

export interface DataConnectionConnectorDiscoverSourcesRequest extends DataConnectionConnectorRequestBase {
  operation: "discoverSources";
  query?: string;
  limit?: number;
}

export interface DataConnectionConnectorInspectSchemaRequest extends DataConnectionConnectorRequestBase {
  operation: "inspectSchema";
  objectRef: string;
}

export interface DataConnectionConnectorPreviewRecordsRequest extends DataConnectionConnectorRequestBase {
  operation: "previewRecords";
  objectRef: string;
  fieldNames?: string[];
  limit?: number;
  filters?: Record<string, string | string[]>;
  offset?: number;
  expectedSnapshotId?: string;
}

export interface DataConnectionConnectorPlanSyncRequest extends DataConnectionConnectorRequestBase {
  operation: "planSync";
  syncIds?: string[];
  objectRefs: string[];
  targetFolder?: string;
  mode?: DataConnectionSyncMode;
  transactionType?: DataConnectionSyncTransactionType;
}

export interface DataConnectionConnectorRunSyncRequest extends DataConnectionConnectorRequestBase {
  operation: "runSync";
  syncIds: string[];
  objectRefs?: string[];
  dryRun?: boolean;
  transactionType?: DataConnectionSyncTransactionType;
  sourceCursor?: string;
  checkpointBefore?: string;
}

export type DataConnectionConnectorWriteBackAction = "create" | "update" | "delete" | "compute";
export type DataConnectionConnectorWriteBackStatus = "completed" | "blocked";

export interface DataConnectionConnectorWriteBackRecord {
  recordId?: string;
  fields: Record<string, unknown>;
  currentFields?: Record<string, unknown>;
  expectedRevision?: string | number;
}

export interface DataConnectionConnectorWriteBackRequest extends DataConnectionConnectorRequestBase {
  operation: "writeBackRecords";
  objectRef: string;
  action: DataConnectionConnectorWriteBackAction;
  records: DataConnectionConnectorWriteBackRecord[];
  dryRun?: boolean;
  justification?: string;
}

export type DataConnectionConnectorRequest =
  | DataConnectionConnectorTestConnectionRequest
  | DataConnectionConnectorDiscoverSourcesRequest
  | DataConnectionConnectorInspectSchemaRequest
  | DataConnectionConnectorPreviewRecordsRequest
  | DataConnectionConnectorPlanSyncRequest
  | DataConnectionConnectorRunSyncRequest
  | DataConnectionConnectorWriteBackRequest;

export interface DataConnectionConnectorDiagnostic {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
  target?: string;
}

export interface DataConnectionConnectorObjectRef {
  objectRef: string;
  syncId?: string;
  name: string;
  type: string;
  path?: string;
  description?: string;
  childCount?: number;
  metadata?: Record<string, string>;
}

export interface DataConnectionConnectorSyncPlan {
  syncId: string;
  sourceId?: string;
  name: string;
  mode: DataConnectionSyncMode;
  transactionType?: DataConnectionSyncTransactionType;
  target: string;
  objectRefs: string[];
  blockers: string[];
}

export interface DataConnectionConnectorResponseBase {
  ok: boolean;
  kind: "data_connection_connector_response";
  generatedAt: string;
  connectorId: string;
  sourceTypeId: string;
  operation: DataConnectionConnectorOperation;
  diagnostics: DataConnectionConnectorDiagnostic[];
}

export interface DataConnectionConnectorTestConnectionResponse extends DataConnectionConnectorResponseBase {
  operation: "testConnection";
  status: DataConnectionStatus;
  summary: string;
  healthEvidence?: DataConnectionConnectorHealthEvidence;
}

export interface DataConnectionConnectorHealthEvidence {
  configurationWitness?: string;
  checkedAt: string;
  sourceTypeId: string;
  connectorSourceId: string;
  source: {
    status: DataConnectionStatus;
    configured: boolean;
    summary: string;
    diagnostics: string[];
  };
  syncs: Array<{
    syncId: string;
    status: DataConnectionStatus;
    objectRefs: string[];
    blockers: string[];
    readiness?: DataConnectionSyncReadiness;
  }>;
  agents: Array<{
    agentId: string;
    status: DataConnectionStatus;
    diagnostics: string[];
  }>;
}

export interface DataConnectionConnectorDiscoverSourcesResponse extends DataConnectionConnectorResponseBase {
  operation: "discoverSources";
  sources: DataConnectionConnectorObjectRef[];
}

export interface DataConnectionSaveDiscoveredSourceRequest {
  sourceId?: string;
  sourceTypeId: string;
  objectRef: string;
  name?: string;
  type?: string;
  path?: string;
  description?: string;
  childCount?: number;
  metadata?: Record<string, string>;
}

export interface DataConnectionCreateSourceRequest {
  sourceId: string;
  sourceTypeId: string;
  name: string;
  description?: string;
  locationPath: string;
  connectionMode: "direct" | "agent";
  egressPolicyId: string;
  credentialMode: string;
  configuration: Record<string, string>;
}

export interface DataConnectionSourceIdentityUpdateRequest {
  name?: string;
  description?: string | null;
}

export interface DataConnectionSourceConfigurationUpdateRequest {
  configuration: Record<string, string>;
}

export interface DataConnectionSavedSourceResource {
  projectId: string;
  resourceId: string;
  resourceType: string;
  sourceId: string;
  sourceTypeId: string;
  objectRef?: string;
  name: string;
  description?: string;
  syncIds: string[];
}

export interface DataConnectionSaveDiscoveredSourceResponse {
  ok: boolean;
  kind: "data_connection_saved_discovered_source";
  generatedAt: string;
  source: DataConnectionSavedSourceResource;
  projectedSource: DataConnectionSource;
}

export interface DataConnectionCreateSourceResponse {
  ok: boolean;
  kind: "data_connection_created_source";
  generatedAt: string;
  source: DataConnectionSavedSourceResource;
  projectedSource: DataConnectionSource;
}

export interface DataConnectionSourceIdentityUpdateResponse {
  ok: boolean;
  kind: "data_connection_source_identity_update";
  generatedAt: string;
  source: DataConnectionSavedSourceResource;
}

export interface DataConnectionSourceConfigurationUpdateResponse {
  ok: boolean;
  kind: "data_connection_source_configuration_update";
  generatedAt: string;
  source: DataConnectionSavedSourceResource;
  projectedSource: DataConnectionSource;
}

export interface DataConnectionConnectorInspectSchemaResponse extends DataConnectionConnectorResponseBase {
  operation: "inspectSchema";
  schema: DataConnectionSchemaField[];
  rowCount?: number;
}

export interface DataConnectionConnectorPreviewRecordsResponse extends DataConnectionConnectorResponseBase {
  /** Source/runtime/page-bound optional CAD evidence; consumers validate its typed policy. */
  cadNativeMetadata?: Record<string, unknown>;
  operation: "previewRecords";
  fields: DataConnectionSchemaField[];
  rows: string[][];
  rowCount: number;
  masked: boolean;
  page?: { offset: number; returnedRows: number; totalRows: number; nextOffset: number | null; snapshotId: string; sourceSha256?: string };
}

export interface DataConnectionConnectorPlanSyncResponse extends DataConnectionConnectorResponseBase {
  operation: "planSync";
  plans: DataConnectionConnectorSyncPlan[];
}

export interface DataConnectionConnectorRunSyncResponse extends DataConnectionConnectorResponseBase {
  operation: "runSync";
  runs: DataConnectionSyncRunRecord[];
}

export interface DataConnectionConnectorWriteBackResult {
  recordId?: string;
  objectRef?: string;
  expectedRevision?: string | number;
  currentRevision?: string | number;
  fieldConflicts?: DataConnectionConnectorWriteBackFieldConflict[];
  status: DataConnectionConnectorWriteBackStatus;
  dryRun: boolean;
  /** The request may have changed the remote record without a confirmed result. */
  outcomeUncertain?: true;
  detail: string;
  blockers: string[];
}

export interface DataConnectionConnectorWriteBackFieldConflict {
  field: string;
  proposedValue: unknown;
  currentValue?: unknown;
  baselineValue?: unknown;
}

export interface DataConnectionConnectorWriteBackResponse extends DataConnectionConnectorResponseBase {
  operation: "writeBackRecords";
  action: DataConnectionConnectorWriteBackAction;
  dryRun: boolean;
  writes: DataConnectionConnectorWriteBackResult[];
}

export type DataConnectionConnectorResponse =
  | DataConnectionConnectorTestConnectionResponse
  | DataConnectionConnectorDiscoverSourcesResponse
  | DataConnectionConnectorInspectSchemaResponse
  | DataConnectionConnectorPreviewRecordsResponse
  | DataConnectionConnectorPlanSyncResponse
  | DataConnectionConnectorRunSyncResponse
  | DataConnectionConnectorWriteBackResponse;
