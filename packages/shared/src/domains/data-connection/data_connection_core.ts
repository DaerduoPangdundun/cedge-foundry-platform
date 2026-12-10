import type { PlatformSecretRef } from "../../secrets.js";
import type { DataConnectionSchemaField, DataConnectionSyncRunExecutionScope } from "./data_connection_operations.js";

export type DataConnectionStatus = "ready" | "partial" | "blocked" | "planned";
export type DataConnectionSourceKind =
  | "exported_dataset"
  | "local_store"
  | "public_dataset"
  | "derived"
  | "webhook"
  | (string & {});
export type DataConnectionRuntime =
  | "live_wrs_client"
  | "local_filesystem"
  | "local_store"
  | "derived_runtime"
  | "external_http"
  | "postgres_client"
  | "redis_client"
  | "s3_client";
export type DataConnectionSyncMode =
  | "manual"
  | "batch"
  | "incremental"
  | "derived"
  | "webhook"
  | "streaming";
export type DataConnectionWebhookDirection = "inbound" | "outbound";
export type DataConnectionOperationType =
  | "test_source"
  | "check_agent"
  | "test_webhook"
  | "function_source_request"
  | "validate_config"
  | "writeback_records";
export type DataConnectionOperationTargetKind = "source" | "agent" | "webhook" | "configuration" | "connector_object";
export type DataConnectionWebhookHttpMethod = "POST" | "PUT" | "PATCH";
export type DataConnectionWebhookDispatchMode = "dry_run" | "live";
export type DataConnectionSyncTransactionType = "snapshot" | "append" | "update";
export type DataConnectionSyncTimestampWithoutTimezoneMode = "string" | "timestamp" | "long";

/**
 * Project-owned batch sync contract. Connector catalogs provide defaults, but
 * a project resource may override these values and the execution path must
 * consume the projected contract rather than a UI-only copy.
 */
export interface DataConnectionSyncConfiguration {
  version: 1;
  transactionType: DataConnectionSyncTransactionType;
  maximumDurationMs?: number;
  allowSchemaChanges: boolean;
  timestampWithoutTimezone?: {
    mode: DataConnectionSyncTimestampWithoutTimezoneMode;
    timezone?: string;
  };
}
export type DataConnectionWorkerType = "foundry_worker" | "agent_worker" | "local_runtime";
export type DataConnectionEgressMode = "direct_egress" | "agent_proxy";
export type DataConnectionSourceTypeRuntimeAvailability =
  | "executable"
  | "configuration_only"
  | "unavailable";
export type DataConnectionSourceTypeCreationAvailability =
  | "wizard"
  | "preconfigured"
  | "unavailable";
export type DataConnectionSourceTypeOperation =
  | "testConnection"
  | "discoverSources"
  | "inspectSchema"
  | "previewRecords"
  | "planSync"
  | "runSync"
  | "writeBackRecords";
export type DataConnectionCapabilityKind =
  | "batch_sync"
  | "iceberg_sync"
  | "streaming_sync"
  | "cdc_sync"
  | "media_sync"
  | "file_export"
  | "table_export"
  | "stream_export"
  | "webhook"
  | "virtual_table"
  | "virtual_media"
  | "source_exploration"
  | "use_in_code"
  | "hyper_auto"
  | "governed_writeback"
  | "governed_branch_writeback"
  | "governed_delete"
  | "governed_link_writeback";
export type DataConnectionCapabilityAvailability =
  | "available"
  | "conditional"
  | "planned";
export type DataConnectionContinuousDeliverySemantics = "at_least_once";
export type DataConnectionContinuousCheckpointKind =
  | "postgres_lsn"
  | "kafka_offset"
  | "kinesis_sequence"
  | "pubsub_ack_id"
  | "redis_stream_id"
  | "edge_sequence";

export interface DataConnectionContinuousExecutionContract {
  deliverySemantics: DataConnectionContinuousDeliverySemantics;
  checkpointKind: DataConnectionContinuousCheckpointKind;
  acknowledgment: "after_atomic_materialization_commit";
  lease: {
    singleActiveConsumer: true;
    defaultDurationMs: number;
  };
  retry: {
    strategy: "exponential_backoff";
    preservesCheckpoint: true;
  };
  cancellation: {
    cooperative: true;
    checkpointPreserved: true;
    pausePreventsDispatch: true;
  };
}

export interface DataConnectionStreamingExecutionContract {
  destination: {
    kind: "stream";
    projectScoped: true;
  };
  schema: {
    required: true;
    inferFromSource: boolean;
    explicitOverride: boolean;
    rejectIncompatibleRecords: true;
  };
  throughput: {
    partitioned: true;
    approximateMegabytesPerSecondPerPartition: 5;
    compressionSupported: boolean;
  };
  storage: {
    hotBuffer: true;
    coldStorageArchive: true;
    hybridReads: true;
    rowTransactionBoundary: true;
  };
}

export type DataConnectionMaterializationTargetKind =
  | "dataset"
  | "stream"
  | "media_set"
  | "iceberg_table"
  | "virtual_table"
  | "virtual_media"
  | "external_export"
  | "external_system"
  | "connector_snapshot"
  | "mirror_dataset";

export interface DataConnectionCapabilityContract {
  kind: DataConnectionCapabilityKind;
  availability: DataConnectionCapabilityAvailability;
  operations: DataConnectionSourceTypeOperation[];
  workerTypes: DataConnectionWorkerType[];
  targetKinds: DataConnectionMaterializationTargetKind[];
  transactionTypes?: DataConnectionSyncTransactionType[];
  continuousExecution?: DataConnectionContinuousExecutionContract;
  streamingExecution?: DataConnectionStreamingExecutionContract;
  prerequisites?: string[];
  limitations?: string[];
}

export interface DataConnectionMaterializationTarget {
  kind: DataConnectionMaterializationTargetKind;
  resourceId?: string;
  displayName?: string;
  projectId?: string;
  path?: string;
}

export type DataConnectionMaterializationPhase =
  | "not_started"
  | "staged"
  | "validated"
  | "committed"
  | "aborted"
  | "dry_run";

export interface DataConnectionMaterializationTransaction {
  transactionId: string;
  versionId: string;
  phase: DataConnectionMaterializationPhase;
  target: DataConnectionMaterializationTarget;
  targets: DataConnectionMaterializationTarget[];
  stagingExpiresAt?: string;
  stagedAt?: string;
  validatedAt?: string;
  committedAt?: string;
  abortedAt?: string;
  diagnostics: string[];
}

export interface DataConnectionHealth {
  /** Opaque native configuration identity; never a credential or permission grant. */
  configurationWitness?: string;
  configured: boolean;
  lastCheckedAt?: string;
  summary?: string;
  diagnostics: string[];
}

export interface DataConnectionProjectResourceBinding {
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  dataSourceId?: string;
  origin: "ontology_dataset" | "configured_source" | "mirror_output_dataset";
  configurationOwner?: "project" | "runtime";
  configuration?: Record<string, string>;
}

export interface DataConnectionSecurityMarkings {
  policyId?: string;
  markings: string[];
}

export interface DataConnectionAccessPrincipalSet {
  actors: string[];
  groups: string[];
}

export interface DataConnectionSourceAccessPolicy extends DataConnectionSecurityMarkings {
  read?: DataConnectionAccessPrincipalSet;
  operate?: DataConnectionAccessPrincipalSet;
  manage?: DataConnectionAccessPrincipalSet;
}

export interface DataConnectionSource {
  id: string;
  rid?: string;
  name: string;
  kind: DataConnectionSourceKind;
  status: DataConnectionStatus;
  runtime: DataConnectionRuntime;
  system: string;
  description: string;
  owner: string;
  authMode: "none" | "basic" | "oauth2" | "api_key" | "local_runtime" | "platform_persistence" | "proposal_gate" | "planned";
  endpoint?: string;
  codeImport?: {
    apiName: string;
    allowImport: boolean;
    enableExports: boolean;
    certificateChainConfigured: boolean;
    allowPipelineImport?: boolean;
    secretNames?: string[];
  };
  iconUrl?: string;
  credentialRef?: PlatformSecretRef;
  credentialRotation?: DataConnectionSourceCredentialRotationPolicy;
  ontologyDataSources: string[];
  capabilities: string[];
  syncIds: string[];
  agentIds: string[];
  webhookIds: string[];
  objectRefs?: string[];
  projectBindings?: DataConnectionProjectResourceBinding[];
  security?: DataConnectionSourceAccessPolicy;
  health: DataConnectionHealth;
}

export interface DataConnectionSourceAccessRecord {
  projectId: string;
  sourceId: string;
  actor: string;
  lastViewedAt: string;
}

export interface DataConnectionSourceAccessesResponse {
  ok: true;
  kind: "data_connection_source_accesses";
  generatedAt: string;
  accesses: DataConnectionSourceAccessRecord[];
}

export interface DataConnectionSourceAccessResponse {
  ok: true;
  kind: "data_connection_source_access";
  generatedAt: string;
  access: DataConnectionSourceAccessRecord;
}

export interface DataConnectionSourceSecurityUpdateRequest {
  security: DataConnectionSourceAccessPolicy;
}

export interface DataConnectionSourceSecurityUpdateResponse {
  ok: true;
  kind: "data_connection_source_security_update";
  generatedAt: string;
  projectId: string;
  resourceId: string;
  sourceId: string;
  security: DataConnectionSourceAccessPolicy;
}

export interface DataConnectionSourceInstance {
  instanceId: string;
  sourceId: string;
  sourceName: string;
  kind: DataConnectionSourceKind;
  status: DataConnectionStatus;
  runtime: DataConnectionRuntime;
  system: string;
  owner: string;
  authMode: DataConnectionSource["authMode"];
  endpoint?: string;
  iconUrl?: string;
  ontologyDataSources: string[];
  capabilityIds: string[];
  syncIds: string[];
  agentIds: string[];
  webhookIds: string[];
  projectBindings?: DataConnectionProjectResourceBinding[];
  security?: DataConnectionSourceAccessPolicy;
  health: DataConnectionHealth;
  createdAt: string;
  updatedAt: string;
  credentialRef?: PlatformSecretRef;
  credentialRotation?: DataConnectionSourceCredentialRotationPolicy;
  securityPolicyId?: string;
  credentialBoundary: {
    mode: DataConnectionSource["authMode"];
    configured: boolean;
    reference?: string;
    status?: DataConnectionSourceCredentialStatus;
    nextRotationAt?: string;
  };
  provenance: {
    provider: "registry_projection";
    registryVersion: string;
    configurationMode: "configuration_required" | "configured_overlay";
  };
}

export type DataConnectionSourceCredentialStatus =
  | "not_required"
  | "missing"
  | "configured"
  | "rotation_due"
  | "expired";

export interface DataConnectionSourceCredentialRotationPolicy {
  intervalDays: number;
  warnBeforeDays?: number;
}

export interface DataConnectionSourceCredentialRotationState {
  policy: DataConnectionSourceCredentialRotationPolicy;
  lastRotatedAt?: string;
  nextRotationAt?: string;
  status: DataConnectionSourceCredentialStatus;
}

export interface DataConnectionSourceCredentialRecord {
  credentialId: string;
  sourceId: string;
  sourceName: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  authMode: DataConnectionSource["authMode"];
  required: boolean;
  status: DataConnectionSourceCredentialStatus;
  secretRef?: PlatformSecretRef;
  rotation?: DataConnectionSourceCredentialRotationState;
  diagnostics: string[];
  generatedAt: string;
}

export interface DataConnectionSourceCredentialsResponse {
  ok: boolean;
  kind: "data_connection_source_credentials";
  generatedAt: string;
  credentials: DataConnectionSourceCredentialRecord[];
  summary: {
    total: number;
    required: number;
    configured: number;
    missing: number;
    rotationDue: number;
    expired: number;
  };
}

export interface DataConnectionSourceCredentialRotateRequest {
  sourceId: string;
  value?: string;
  values?: Record<string, string>;
  label?: string;
  rotationIntervalDays?: number;
  requestedBy?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
}

export interface DataConnectionSourceCredentialRotateResponse {
  ok: boolean;
  kind: "data_connection_source_credential_rotate";
  generatedAt: string;
  credential: DataConnectionSourceCredentialRecord;
}

export interface DataConnectionSourceType {
  id: string;
  name: string;
  vendor?: string;
  family: string;
  protocol?: string;
  status: "generally_available" | "beta" | "experimental" | "planned";
  description: string;
  icon: string;
  iconUrl?: string;
  displayOrder?: number;
  capabilities: string[];
  /** Provider-neutral capabilities consumed by products such as Agent Studio. */
  semanticCapabilities?: string[];
  /** Catalog claims before they are intersected with loaded runtime evidence. */
  declaredCapabilities?: string[];
  /** Capabilities derived from callable operations on loaded adapters. */
  effectiveCapabilities?: string[];
  capabilityContracts?: DataConnectionCapabilityContract[];
  /** Catalog maturity before runtime fail-closed projection. */
  declaredStatus?: DataConnectionSourceType["status"];
  runtimeAvailability?: DataConnectionSourceTypeRuntimeAvailability;
  creationAvailability?: DataConnectionSourceTypeCreationAvailability;
  runtimeSummary?: string;
  effectiveOperations?: DataConnectionSourceTypeOperation[];
  runtimeAdapterIds?: string[];
  runtimeDiagnostics?: string[];
  workerSupport: DataConnectionWorkerType[];
  /** Network paths are independent from the worker that executes connector capabilities. */
  egressSupport?: DataConnectionEgressMode[];
  setupRequirements: string[];
  configuration?: DataConnectionSourceConfiguration;
  recommended?: boolean;
}

export interface DataConnectionSourceConfigurationField {
  key: string;
  label: string;
  type: "string" | "number" | "boolean" | "secret" | "select" | "multiselect";
  required: boolean;
  description?: string;
  defaultValue?: string;
  options?: string[];
}

export interface DataConnectionSourceCredentialMode {
  id: string;
  label: string;
  fields: DataConnectionSourceConfigurationField[];
}

export interface DataConnectionSourceConfiguration {
  version: string;
  connectionModes: Array<"direct" | "agent">;
  defaultConnectionMode: "direct" | "agent";
  fields: DataConnectionSourceConfigurationField[];
  credentialModes: DataConnectionSourceCredentialMode[];
}

export interface DataConnectionSync {
  id: string;
  sourceId: string;
  connectorSyncId?: string;
  connectorSourceId?: string;
  name: string;
  mode: DataConnectionSyncMode;
  transactionType?: DataConnectionSyncTransactionType;
  configuration?: DataConnectionSyncConfiguration;
  status: DataConnectionStatus;
  target: string;
  materializationTarget?: DataConnectionMaterializationTarget;
  description: string;
  schedule: string;
  rows?: number;
  lastRunAt?: string;
  tools: string[];
  blockers: string[];
  objectRefs?: string[];
  readiness?: DataConnectionSyncReadiness;
}

export interface DataConnectionSyncReadiness {
  requiredObjectRefs: string[];
  availableObjectRefs: string[];
  missingObjectRefs: string[];
  unknownDomains: string[];
}

export type DataConnectionSyncRunStatus = "completed" | "blocked" | "queued";

export interface DataConnectionSyncArtifactRowDataReference {
  kind: "platform_blob_ndjson_rows";
  version: 1;
  blobRef: string;
  sha256: string;
  sizeBytes: number;
  rowCount: number;
  mediaType: "application/x-ndjson";
  encoding: "utf-8";
}

export interface DataConnectionSyncArtifactStreamRow {
  row?: string[];
  payload?: Record<string, unknown>;
  rowKey?: string;
  changeOperation?: "insert" | "update" | "delete";
}

export interface DataConnectionSyncArtifact {
  artifactId: string;
  kind: "sample_table" | "snapshot_table" | "change_events" | "profile_summary" | "manifest";
  name: string;
  entityRef?: string;
  fields?: DataConnectionSchemaField[];
  rows?: string[][];
  /** Bounded-memory alternative to inline rows for large connector results. */
  rowDataReference?: DataConnectionSyncArtifactRowDataReference;
  changeOperations?: Array<"insert" | "update" | "delete">;
  rowKeys?: string[];
  rowCount?: number;
  truncated?: boolean;
  generatedAt: string;
  security?: DataConnectionSourceAccessPolicy;
  metadata?: Record<string, string>;
}

export interface DataConnectionSyncRunRecord {
  runId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  branchName?: string;
  sourceInstanceId?: string;
  snapshotId?: string;
  syncId: string;
  syncName: string;
  sourceId: string;
  sourceName: string;
  status: DataConnectionSyncRunStatus;
  mode: DataConnectionSyncMode;
  transactionType?: DataConnectionSyncTransactionType;
  executionScope?: DataConnectionSyncRunExecutionScope;
  objectRefs?: string[];
  sourceCursor?: string;
  checkpointBefore?: string;
  checkpointAfter?: string;
  target: string;
  materializationTarget?: DataConnectionMaterializationTarget;
  materializationTargets?: DataConnectionMaterializationTarget[];
  materialization?: DataConnectionMaterializationTransaction;
  dryRun: boolean;
  rows?: number;
  startedAt: string;
  finishedAt: string;
  detail: string;
  blockers: string[];
  toolNames: string[];
  security?: DataConnectionSourceAccessPolicy;
  artifacts?: DataConnectionSyncArtifact[];
}

export interface DataConnectionSyncSnapshot {
  snapshotId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  branchName?: string;
  runId: string;
  syncId: string;
  syncName: string;
  sourceId: string;
  sourceInstanceId: string;
  status: DataConnectionSyncRunStatus;
  mode: DataConnectionSyncMode;
  transactionType?: DataConnectionSyncTransactionType;
  executionScope?: DataConnectionSyncRunExecutionScope;
  objectRefs?: string[];
  target: string;
  materializationTarget?: DataConnectionMaterializationTarget;
  materializationTargets?: DataConnectionMaterializationTarget[];
  materialization?: DataConnectionMaterializationTransaction;
  dryRun: boolean;
  rows?: number;
  startedAt: string;
  finishedAt: string;
  ontologyDataSources: string[];
  toolNames: string[];
  blockers: string[];
  security?: DataConnectionSourceAccessPolicy;
  artifacts?: DataConnectionSyncArtifact[];
  schemaDigest: string;
  contentDigest: string;
  sourceCursor?: string;
  providerVersion: string;
  diagnostics: string[];
  provenance: {
    provider: "sync_run";
    registryVersion: string;
    sourceInstanceId: string;
  };
}
