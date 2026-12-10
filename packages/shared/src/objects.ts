import type { PlatformPrincipal } from "./identity.js";
import type { SpatialBounds, SpatialReference } from "./spatial.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelLineageReadModel
} from "./platform_dataset_kernel.js";
import type {
  PlatformStorageKernelReadSurfaceContract
} from "./platform_storage_kernel.js";
import type { PipelineEventReplaySourceDeclaration } from "./pipeline.js";
import type { PageEnvelope, PageInfo } from "./pagination.js";
import type {
  PlatformObjectFilterExpression,
  PlatformObjectTimeSeriesValueSelection
} from "./domains/objects/object_filter_expression.js";
export * from "./domains/objects/object_search_syntax.js";
export * from "./domains/objects/object_property_filters.js";
export * from "./domains/objects/object_filter_expression.js";

export type PlatformObjectProperties = Record<string, unknown>;

export type PlatformObjectProviderMode = "dataset" | "local_store" | "tool" | "live" | "derived";
export type PlatformObjectTotalMode = "exact" | "lower_bound";

export interface PlatformObjectProviderLineage {
  dataConnectionSourceId?: string;
  sourceInstanceId?: string;
  syncIds?: string[];
  latestSyncSnapshotId?: string;
  providerVersion?: string;
  pluginId?: string;
}

export interface PlatformObjectSourceReference {
  sourceSystem?: string;
  dataSourceId?: string;
  recordId?: string;
  providerId?: string;
  dataConnectionSourceId?: string;
  sourceInstanceId?: string;
  syncIds?: string[];
  latestSyncSnapshotId?: string;
  providerVersion?: string;
  pluginId?: string;
}

export interface PlatformObjectRecord {
  objectTypeId: string;
  objectId: string;
  displayName?: string;
  properties: PlatformObjectProperties;
  /** Platform-owned, versioned declarations for spatial point projections. */
  spatial?: PlatformObjectSpatialProjection;
  /** Values for explicitly published Ontology time-series properties. */
  timeSeries?: PlatformObjectTimeSeriesProjection;
  links?: Record<string, string[]>;
  source?: PlatformObjectSourceReference;
  updatedAt?: string;
  /** Server-generated cell-security evidence; callers must never supply this as authority. */
  security?: PlatformObjectSecurityProjection;
}

export interface PlatformObjectSecurityProjection {
  decision: "allowed";
  mode: "object_policy" | "datasource_policy" | "unrestricted";
  objectPolicyIds: string[];
  propertyPolicyIds: string[];
  redactedPropertyIds: string[];
  evaluatedAt: string;
}

export interface PlatformObjectSecurityDecision {
  ok: boolean;
  mode: PlatformObjectSecurityProjection["mode"];
  objectPolicyIds: string[];
  propertyPolicyIds: string[];
  redactedPropertyIds: string[];
  reason: string;
}

export interface PlatformObjectSecurityExplainResponse {
  ok: true;
  kind: "object_security_explain";
  generatedAt: string;
  objectTypeId: string;
  objectId: string;
  principalId?: string;
  decision: PlatformObjectSecurityDecision;
  record?: PlatformObjectRecord;
}

export interface PlatformObjectSpatialPointBinding {
  bindingId: string;
  longitudePropertyId: string;
  latitudePropertyId: string;
  /** Published Ontology Searchable render-hint eligibility for tile-backed queries. */
  searchable?: boolean;
  spatialReference?: SpatialReference;
}

export interface PlatformObjectSpatialTrackBinding {
  bindingId: string;
  latitudeTimeSeriesPropertyId: string;
  longitudeTimeSeriesPropertyId: string;
  /** Published Ontology Searchable render-hint eligibility for indexed track queries. */
  searchable?: boolean;
  spatialReference?: SpatialReference;
}

export interface PlatformObjectSpatialShapeBinding {
  bindingId: string;
  propertyId: string;
  /** Published Ontology Searchable render-hint eligibility for tile-backed queries. */
  searchable?: boolean;
  spatialReference?: SpatialReference;
}

/** Ontology-declared H3 cell property. Renderable on Map, but intentionally not spatially indexed. */
export interface PlatformObjectSpatialH3Binding {
  bindingId: string;
  propertyId: string;
}

export interface PlatformObjectSpatialProjection {
  pointBindings: PlatformObjectSpatialPointBinding[];
  trackBindings?: PlatformObjectSpatialTrackBinding[];
  shapeBindings?: PlatformObjectSpatialShapeBinding[];
  h3Bindings?: PlatformObjectSpatialH3Binding[];
  /** Numeric Ontology property containing a display-only circle radius in meters. */
  radiusPropertyId?: string;
}

export interface PlatformObjectTimeSeriesSample {
  timestamp: string;
  value: number;
}

export interface PlatformObjectTimeSeriesProjection {
  properties: Record<string, PlatformObjectTimeSeriesSample[]>;
}

export type PlatformObjectQueryScope = "global" | "project" | "all";
export type PlatformObjectStorageReadSurfaceSource =
  | "object_query_source"
  | "object_index_projection";

export interface PlatformObjectStorageReadSurfaceContract extends PlatformStorageKernelReadSurfaceContract {
  source: PlatformObjectStorageReadSurfaceSource;
  snapshotId?: string;
}

export interface PlatformObjectStorageKernelMetadata {
  readSurface: PlatformObjectStorageReadSurfaceContract;
  activeView?: PlatformDatasetKernelActiveView;
  kernelRead?: PlatformObjectIndexDatasetKernelReadDiagnostic;
}

export interface PlatformObjectIndexDatasetKernelReadDiagnostic {
  kind: "object_index_dataset_kernel_read_diagnostic";
  datasetId: string;
  planId: string;
  status: string;
  recommendedAction: string;
  failedProofStep?: string;
  activeViewTransactionId?: string;
  ledgerTransactionId?: string;
  proofSource?: "projection_head" | "primitive_chain";
}

export interface PlatformObjectQueryRequest {
  objectTypeId?: string;
  query?: string;
  filters?: PlatformObjectProperties;
  filterExpression?: PlatformObjectFilterExpression;
  limit?: number;
  /** Opaque keyset cursor for paged record reads. */
  cursor?: string;
  objectIdsLimit?: number;
  objectIdsCursor?: string;
  /** Maximum real samples returned for each published time-series property. */
  timeSeriesBuckets?: number;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  scope?: PlatformObjectQueryScope;
  /** Server-owned authorization partition for materialized ObjectSets and tiles. */
  securityContextDigest?: string;
}

export interface PlatformObjectAggregationRequest {
  objectTypeId: string;
  /** Text search applied to the same governed records as the Object Index query. */
  query?: string;
  /** Omit groupBy to compute one scalar metric across the filtered ObjectSet. */
  groupBy?: PlatformObjectAggregationGroupBy;
  segmentBy?: PlatformObjectAggregationGroupBy;
  metric: PlatformObjectAggregationMetric;
  filterExpression?: PlatformObjectFilterExpression;
  limit?: number;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  scope?: PlatformObjectQueryScope;
}

export type PlatformObjectAggregationMetricOperation =
  | "count"
  | "sum"
  | "average"
  | "median"
  | "min"
  | "max"
  | "cardinality";

export interface PlatformObjectAggregationMetric {
  operation: PlatformObjectAggregationMetricOperation;
  /** Required by every metric except count. */
  propertyId?: string;
  /**
   * Explicit value type for reducers whose result follows the Ontology
   * property type. Omitted means number for backward-compatible numeric use.
   */
  valueType?: "number" | "date" | "timestamp";
  /** Resolve the metric property from a published time series at this instant. */
  timeSeries?: PlatformObjectTimeSeriesValueSelection;
}

export interface PlatformObjectAggregationRange {
  min: number;
  max: number;
  label?: string;
}

export type PlatformObjectAggregationTemporalUnit =
  | "year"
  | "quarter"
  | "month"
  | "week"
  | "day"
  | "hour"
  | "minute"
  | "second";

type PlatformObjectAggregationGroupSource = {
  /** Omit for an ordinary Ontology property. */
  timeSeries?: PlatformObjectTimeSeriesValueSelection;
};

export type PlatformObjectAggregationGroupBy = PlatformObjectAggregationGroupSource & (
  {
      kind: "values";
      propertyId: string;
      selection: "top" | "exact";
    }
  | {
      kind: "ranges";
      propertyId: string;
      ranges: PlatformObjectAggregationRange[];
    }
  | {
      kind: "fixed_width";
      propertyId: string;
      width: number;
    }
  | {
      kind: "temporal";
      propertyId: string;
      valueType: "date" | "timestamp";
      unit: PlatformObjectAggregationTemporalUnit;
      size?: number;
    }
);

export interface PlatformObjectAggregationBucket {
  key: unknown;
  objectCount: number;
  metricValue: number | string | null;
  segments?: PlatformObjectAggregationBucket[];
}

export interface PlatformObjectAggregationResponse {
  ok: true;
  kind: "object_aggregation";
  generatedAt: string;
  objectTypeId: string;
  groupBy?: PlatformObjectAggregationGroupBy;
  segmentBy?: PlatformObjectAggregationGroupBy;
  metric: PlatformObjectAggregationMetric;
  totalObjects: number;
  /** Present only for an aggregation without groupBy. */
  value?: number | string | null;
  buckets: PlatformObjectAggregationBucket[];
  storage?: PlatformObjectStorageKernelMetadata;
}

export interface PlatformObjectSetLineage {
  providerIds: string[];
  dataSourceIds: string[];
  dataConnectionSourceIds: string[];
  sourceInstanceIds: string[];
  syncIds: string[];
  syncSnapshotIds: string[];
  sourceSystems: string[];
  providerVersions: string[];
  recordCount: number;
}

export type PlatformObjectSetAccessMode = "read" | "write" | "use";

export interface PlatformObjectSetPrincipal extends PlatformPrincipal {}

export interface PlatformObjectDatasourceAccessProof {
  /** Server-owned proof source; request parsers must never accept this from clients. */
  source: "project_acl" | "datasource_acl" | "system";
  projectIds?: string[];
  dataSourceIds?: string[];
  verifiedAt?: string;
}

export interface PlatformObjectSetAccessRequest {
  organizationId?: string;
  spaceId?: string;
  mode?: PlatformObjectSetAccessMode;
  principal?: PlatformObjectSetPrincipal;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  scope?: PlatformObjectQueryScope;
  /** Server-owned datasource authorization evidence produced after authoritative ACL checks. */
  datasourceAccess?: PlatformObjectDatasourceAccessProof;
}

export interface PlatformObjectSetAccessDecision {
  ok: boolean;
  mode: PlatformObjectSetAccessMode;
  checkedAt: string;
  principal?: PlatformObjectSetPrincipal;
  policyId?: string;
  reason?: string;
  requiredPermissions?: string[];
}

export type PlatformObjectSetPolicyStatus = "draft" | "active" | "retired";

export interface PlatformObjectSetPolicyDescriptor {
  policyId: string;
  label: string;
  description?: string;
  status?: PlatformObjectSetPolicyStatus;
  public?: boolean;
  modes: PlatformObjectSetAccessMode[];
  /** @deprecated Saved ObjectSet sharing uses groupIds or explicit ObjectSet permissions. */
  roles?: string[];
  groupIds?: string[];
  permissions?: string[];
  source?: "builtin" | "custom" | "observed";
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PlatformObjectSetPolicySaveRequest {
  policyId: string;
  expectedUpdatedAt: string | null;
  label?: string;
  description?: string;
  status?: PlatformObjectSetPolicyStatus;
  public?: boolean;
  modes?: PlatformObjectSetAccessMode[];
  /** @deprecated New policies must use groupIds or explicit ObjectSet permissions. */
  roles?: string[];
  groupIds?: string[];
  permissions?: string[];
  actor?: string;
}

export interface PlatformObjectSetPolicyResponse {
  ok: true;
  kind: "object_set_policy";
  generatedAt: string;
  policy: PlatformObjectSetPolicyDescriptor;
}

export interface PlatformObjectSetPolicyRegistryResponse {
  ok: true;
  kind: "object_set_policy_registry";
  generatedAt: string;
  total: number;
  policies: PlatformObjectSetPolicyDescriptor[];
}

export type PlatformObjectTraversalDirection = "outgoing" | "incoming";
export const PLATFORM_OBJECT_LINK_AGGREGATION_MAX_OBJECT_IDS = 10_000;

export interface PlatformObjectLinkTraversalRequest {
  objectTypeId: string;
  objectId: string;
  linkTypeId: string;
  direction?: PlatformObjectTraversalDirection;
  limit?: number;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

export interface PlatformObjectLinkAggregationRequest {
  objectTypeId: string;
  objectIds: string[];
  linkTypeId: string;
  linkedObjectTypeId: string;
  direction?: PlatformObjectTraversalDirection;
  filterExpression?: PlatformObjectFilterExpression;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  scope?: PlatformObjectQueryScope;
}

export interface PlatformObjectLinkAggregationGroup {
  sourceObjectId: string;
  objectCount: number;
}

export interface PlatformObjectLinkAggregationResponse {
  ok: true;
  kind: "object_link_aggregation";
  generatedAt: string;
  objectTypeId: string;
  linkedObjectTypeId: string;
  linkTypeId: string;
  direction: PlatformObjectTraversalDirection;
  sourceObjectCount: number;
  totalLinkedObjects: number;
  groups: PlatformObjectLinkAggregationGroup[];
}

export interface PlatformObjectQueryResponse extends PageEnvelope<PlatformObjectRecord, string> {
  ok: true;
  kind: "object_query";
  generatedAt: string;
  objectTypeId?: string;
  query?: string;
  queryMode?: "search" | "sql";
  /** Whether this API can apply text search to Object Index aggregation. */
  supportsTextAggregation?: true;
  total: number;
  totalMode?: PlatformObjectTotalMode;
  cursor?: string;
  timeSeriesProjection?: {
    buckets: number;
    truncated: boolean;
  };
  columns?: string[];
  rows?: Array<Record<string, unknown>>;
  kernel?: PlatformDatasetKernelLineageReadModel;
  storage?: PlatformObjectStorageKernelMetadata;
}

export interface PlatformObjectRecordResponse {
  ok: true;
  kind: "object_record";
  generatedAt: string;
  record: PlatformObjectRecord;
  kernel?: PlatformDatasetKernelLineageReadModel;
}

export interface PlatformObjectHistoryReadOptions {
  limit?: number;
  from?: string;
  to?: string;
  cursor?: string;
  objectSetId?: string;
}

export interface PlatformObjectHistoryVersion {
  snapshotId: string;
  indexedAt: string;
  state: "present" | "absent";
  record?: PlatformObjectRecord;
}

export interface PlatformObjectHistoryResponse {
  ok: true;
  kind: "object_history";
  generatedAt: string;
  objectTypeId: string;
  objectId: string;
  source: "object_index_snapshots";
  coverage: "available" | "partial" | "unavailable";
  query: {
    from?: string;
    to?: string;
    cursor?: string;
    objectSetId?: string;
  };
  page: PageInfo<string>;
  items: PlatformObjectHistoryVersion[];
  diagnostics: string[];
}

export interface PlatformObjectSetHistoryFrameReadOptions {
  at: string;
  objectTypeId?: string;
  limit?: number;
  cursor?: string;
  spatialWindow?: PlatformObjectSetHistorySpatialWindow;
}

export interface PlatformObjectSetHistorySpatialWindow {
  bounds: SpatialBounds;
  longitudePropertyId: string;
  latitudePropertyId: string;
  targetFeatures?: number;
}

export interface PlatformObjectSetHistorySpatialDensity {
  matchedObjects: number;
  targetFeatures: number;
  aggregationRequired: boolean;
  mode: "detail" | "grid_representatives";
  returnedFeatures?: number;
  grid?: { columns: number; rows: number };
}

export interface PlatformObjectSetHistorySpatialCluster {
  count: number;
  cell: { column: number; row: number; columns: number; rows: number };
}

export interface PlatformObjectSetHistorySpatialExecution {
  engine: "memory" | "postgres_postgis_grid";
  cache: "disabled" | "miss" | "hit";
  elapsedMs: number;
  queryTimeoutMs?: number;
}

export interface PlatformObjectSetHistoryCoverageSummary {
  membershipMembers: number;
  snapshotObjects: number;
  spatiallyEligibleObjects: number;
  absentObjects: number;
  snapshotCoverageRatio: number;
  spatialCoverageRatio: number;
  state: "available" | "partial" | "unavailable";
}

export type PlatformObjectSetHistoryFrameMemberState = "present" | "absent" | "unknown";

export interface PlatformObjectSetHistoryFrameMember {
  objectTypeId?: string;
  objectId: string;
  ordinal: number;
  state: PlatformObjectSetHistoryFrameMemberState;
  record?: PlatformObjectRecord;
  spatialCluster?: PlatformObjectSetHistorySpatialCluster;
}

export interface PlatformObjectSetHistoryFrameResponse {
  ok: true;
  kind: "object_set_history_frame";
  generatedAt: string;
  objectSetId: string;
  objectTypeId?: string;
  source: "object_index_snapshots";
  coverage: "available" | "partial" | "unavailable";
  query: {
    at: string;
    objectTypeId?: string;
    cursor?: string;
    spatialWindow?: PlatformObjectSetHistorySpatialWindow;
  };
  spatialDensity?: PlatformObjectSetHistorySpatialDensity;
  spatialExecution?: PlatformObjectSetHistorySpatialExecution;
  historyCoverage?: PlatformObjectSetHistoryCoverageSummary;
  membership: {
    version: string;
    savedAt: string;
    total: number;
    totalMode?: PlatformObjectTotalMode;
  };
  snapshot?: {
    snapshotId: string;
    indexedAt: string;
  };
  page: PageInfo<string> & {
    total: number;
    totalMode?: PlatformObjectTotalMode;
    cursor?: string;
  };
  items: PlatformObjectSetHistoryFrameMember[];
  diagnostics: string[];
}

export interface PlatformObjectSetIndexRebuildPreflightReadOptions {
  at: string;
  objectTypeId?: string;
  longitudePropertyId: string;
  latitudePropertyId: string;
}

export interface PlatformObjectSetIndexRebuildPreflightResponse {
  ok: true;
  kind: "object_set_index_rebuild_preflight";
  generatedAt: string;
  objectSetId: string;
  objectTypeId?: string;
  readOnly: true;
  scope: {
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    projectionTarget: "project" | "tenant";
  };
  membership: {
    version: string;
    total: number;
    scanned: number;
    scanLimit: number;
    truncated: boolean;
  };
  trigger: {
    requestedAt: string;
    coverage: PlatformObjectSetHistoryCoverageSummary;
    snapshot?: { snapshotId: string; indexedAt: string };
  };
  current: {
    snapshot?: { snapshotId: string; indexedAt: string };
    coverage: PlatformObjectSetHistoryCoverageSummary;
  };
  historicalRecovery: {
    requestedAtState: PlatformObjectSetHistoryCoverageSummary["state"];
    rebuildBoundary: "current_projection_only";
    currentIndexRebuildCanBackfillRequestedAt: false;
    requiredMechanism: "none" | "governed_event_replay";
    authoritativeEventSourceValidated: false;
    executable: false;
  };
  authoritativeSource: {
    matchedObjects: number;
    spatiallyEligibleObjects: number;
    missingObjects: number;
  };
  forecast: {
    coverageAfterRebuild: PlatformObjectSetHistoryCoverageSummary;
    recoveredObjects: number;
  };
  recommendation: {
    state: "no_action" | "ready_for_review" | "blocked";
    action: "none" | "enqueue_object_index_rebuild" | "restore_authoritative_source" | "repair_coordinate_mapping";
    reason: string;
  };
  governance: {
    executionExposed: false;
    materializationKind: "object_index_rebuild";
    requiresDedicatedProjectProjection: boolean;
    requiredGates: string[];
  };
  projectionPlan?: {
    targetKind: "project_object_index" | "tenant_object_index";
    projectId?: string;
    expectedSnapshotId: string | null;
    membershipVersion: string;
    idempotencyKey: string;
    approvalRequired: true;
    executable: false;
  };
  diagnostics: string[];
}

export interface PlatformObjectSetEventReplayPreflightReadOptions {
  at: string;
  objectTypeId?: string;
  longitudePropertyId: string;
  latitudePropertyId: string;
}

export interface PlatformObjectEventReplaySourceCandidate {
  providerId: string;
  dataSourceId: string;
  objectTypeId: string;
  projectId: string;
  /** Present only when the provider is actually bound to a project resource. */
  resourceId?: string;
  outputId?: string;
  outputName?: string;
  deploymentArtifactId?: string;
  declaration?: PipelineEventReplaySourceDeclaration;
  evidence: {
    deployed: boolean;
    immutableArtifact: boolean;
    onboardingValidated: boolean;
    schemaValidated: boolean;
    identityValidated: boolean;
    orderingValidated: boolean;
    operationSemanticsValidated: boolean;
    licenceValidated: boolean;
    retentionPolicyValidated: boolean;
    retentionWindowValidated: boolean;
    requestedAtCovered: boolean;
    eventRows: number;
    earliestEventAt?: string;
    latestEventAt?: string;
    latestCompletenessWatermarkAt?: string;
    retentionStartAt?: string;
    licenceValidUntil?: string;
    licenceValidityMode?: "fixed_term" | "perpetual";
    sourceContractDigest?: string;
  };
  status: "validated" | "blocked" | "not_declared";
  blockers: string[];
}

export interface PlatformObjectSetEventReplayPreflightResponse {
  ok: true;
  kind: "object_set_event_replay_preflight";
  generatedAt: string;
  objectSetId: string;
  objectTypeId?: string;
  requestedAt: string;
  spatial: {
    longitudePropertyId: string;
    latitudePropertyId: string;
  };
  readOnly: true;
  scope: {
    projectId: string;
    resourceId?: string;
    resourceType?: string;
  };
  membership: {
    version: string;
    total: number;
  };
  historicalRecovery: PlatformObjectSetIndexRebuildPreflightResponse["historicalRecovery"];
  sources: PlatformObjectEventReplaySourceCandidate[];
  qualification: {
    candidates: number;
    declared: number;
    validated: number;
    authoritativeEventSourceValidated: boolean;
    requestedAtCovered: boolean;
    executable: false;
    blockers: string[];
  };
  replayPlan?: PlatformObjectEventReplayPlan;
  staging?: PlatformObjectEventReplayStagingProjection;
  publicationGate: PlatformObjectEventReplayPublicationGate;
  governance: {
    executionExposed: false;
    requiredGates: string[];
  };
  diagnostics: string[];
}

export interface PlatformObjectEventReplayPublicationGate {
  state: "ready_for_publish_implementation" | "blocked";
  completeHistoricalBaseValidated: boolean;
  historicalBase?: {
    snapshotId: string;
    indexedAt: string;
    membershipVersion: string;
    membershipMembers: number;
    snapshotObjects: number;
    spatiallyEligibleObjects: number;
    rollbackAnchorDigest: string;
  };
  officialHistoryWriteAllowed: false;
  blockers: string[];
}

export interface PlatformObjectEventReplayAdapterDescriptor {
  adapterId: string;
  version: string;
  payloadMode: "full_object_state" | "domain_event";
  supportedModes: Array<"append_events" | "change_log">;
  deterministic: true;
  isolatedStagingRequired: true;
}

export interface PlatformObjectEventReplayPlan {
  planVersion: 1;
  planDigest: string;
  projectId: string;
  objectSetId: string;
  objectTypeId: string;
  membershipVersion: string;
  requestedAt: string;
  spatial: {
    longitudePropertyId: string;
    latitudePropertyId: string;
  };
  source: {
    providerId: string;
    dataSourceId: string;
    resourceId: string;
    outputId: string;
    deploymentArtifactId: string;
    evidenceDigest: string;
  };
  adapter: PlatformObjectEventReplayAdapterDescriptor;
  target: {
    kind: "isolated_event_replay_staging";
    officialHistoryWriteAllowed: false;
    expectedObjectIndexSnapshotId: string | null;
  };
  approvalRequired: true;
  executable: false;
}

export interface PlatformObjectEventReplayStagingProjection {
  kind: "event_replay_staging_projection";
  planDigest: string;
  generatedAt: string;
  readOnly: true;
  publishExposed: false;
  officialHistoryWritten: false;
  inputEvents: number;
  appliedEvents: number;
  ignoredFutureEvents: number;
  stagedObjects: number;
  upserts: number;
  deletes: number;
  identityDigest: string;
  blockers: string[];
}

export interface PlatformObjectEventReplayApprovalIntegrity {
  planDigest: string;
  evidenceDigest: string;
  stagingIdentityDigest: string;
  membershipVersion: string;
  requestedAt: string;
  expectedObjectIndexSnapshotId: string | null;
  rollbackAnchorDigest: string | null;
  longitudePropertyId: string;
  latitudePropertyId: string;
}

export interface PlatformObjectEventReplayApprovalReadResponse {
  ok: true;
  kind: "object_event_replay_approval";
  generatedAt: string;
  projectId: string;
  objectSetId: string;
  approval: {
    approvalId: string;
    status: "pending" | "approved" | "rejected";
    requestedBy: string;
    reviewedBy?: string;
    requestedAt: string;
    reviewedAt?: string;
    immutable: true;
  };
  integrity: PlatformObjectEventReplayApprovalIntegrity;
  publication: {
    executionExposed: false;
    officialHistoryWriteAllowed: false;
    requiredNextGate: "complete_historical_base_snapshot" | "historical_append_cas_and_dataset_kernel_ledger";
  };
}

export interface PlatformObjectIndexRebuildMaterializationReconciliation {
  ok: true;
  kind: "object_index_rebuild_materialization_reconciliation";
  generatedAt: string;
  projectId: string;
  job: {
    jobId: string;
    status: "queued" | "running" | "succeeded" | "failed" | "canceled";
    updatedAt: string;
    outputSnapshotId?: string;
  };
  approval: {
    approvalId: string;
    status: "pending" | "approved" | "rejected";
    requestedBy: string;
    reviewedBy?: string;
    immutable: true;
  };
  integrity: {
    approvalIntact: boolean;
    projectMatches: boolean;
    planMatches: boolean;
  };
  reconciliation: {
    state: "awaiting_execution" | "executing" | "published" | "failed" | "canceled" | "inconsistent";
    requiresOperatorAction: boolean;
  };
  diagnostics: string[];
}

export interface PlatformObjectEventReplayMaterializationReconciliation {
  ok: true;
  kind: "object_event_replay_materialization_reconciliation";
  generatedAt: string;
  projectId: string;
  objectSetId: string;
  job: {
    jobId: string;
    status: "queued" | "running" | "succeeded" | "failed" | "canceled";
    updatedAt: string;
    outputSnapshotId?: string;
    historicalTransactionId?: string;
  };
  approval: {
    approvalId: string;
    status: "pending" | "approved" | "rejected";
    requestedBy: string;
    reviewedBy?: string;
    immutable: true;
  };
  integrity: {
    approvalIntact: boolean;
    projectMatches: boolean;
    planMatches: boolean;
    rollbackAnchorMatches: boolean;
    ledgerContractMatches: boolean;
  };
  publication: {
    historicalSnapshotPresent: boolean;
    historicalLedgerPresent: boolean;
    currentActiveViewUnchanged: boolean;
  };
  reconciliation: {
    state: "awaiting_execution" | "executing" | "published" | "failed" | "canceled" | "inconsistent";
    requiresOperatorAction: boolean;
  };
  diagnostics: string[];
}

export interface PlatformObjectSetQueryResponse {
  ok: true;
  kind: "object_set";
  generatedAt: string;
  objectSetId: string;
  objectTypeId?: string;
  query?: string;
  total: number;
  objectIds: string[];
  objectIdsTotal?: number;
  objectIdsTotalMode?: PlatformObjectTotalMode;
  objectIdsHasMore?: boolean;
  objectIdsLimit?: number;
  objectIdsCursor?: string;
  nextObjectIdsCursor?: string;
  records: PlatformObjectRecord[];
  lineage?: PlatformObjectSetLineage;
  kernel?: PlatformDatasetKernelLineageReadModel;
}

export interface PlatformObjectSetSaveRequest {
  objectSetId?: string;
  name?: string;
  description?: string;
  owner?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  query: PlatformObjectQueryRequest;
  derivation?: PlatformObjectSetDerivation;
  securityPolicyId?: string;
  /** Fail closed when the evaluated query has no governed members. */
  requireNonEmpty?: boolean;
}

export interface PlatformSavedObjectSetDeleteRequest {
  expectedMembershipVersion: string;
  requireEmpty?: boolean;
}

export interface PlatformSavedObjectSetDeleteResponse {
  ok: true;
  kind: "platform_saved_object_set_delete";
  objectSetId: string;
  membershipVersion: string;
  deletedAt: string;
}

export const PLATFORM_SAVED_OBJECT_SET_MAX_LINK_DEPTH = 8;

/**
 * Declarative ObjectSet algebra evaluated against one immutable Object Index
 * snapshot. Link-target derivations keep application context synchronized with
 * a governed source ObjectSet without persisting copied target identifiers.
 */
export interface PlatformObjectSetLinkTargetsDerivation {
  kind: "link_targets";
  sourceObjectSetId: string;
  linkTypeIds: string[];
  targetObjectTypeId: string;
  direction?: "outgoing";
}

export type PlatformObjectSetDerivation = PlatformObjectSetLinkTargetsDerivation;

export interface PlatformSavedObjectSetRecord {
  objectSetId: string;
  sourceObjectSetId: string;
  name: string;
  description?: string;
  owner?: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  query: PlatformObjectQueryRequest;
  derivation?: PlatformObjectSetDerivation;
  objectTypeId?: string;
  queryText?: string;
  total: number;
  objectIds: string[];
  objectIdsTotal?: number;
  objectIdsTotalMode?: PlatformObjectTotalMode;
  objectIdsHasMore?: boolean;
  objectIdsLimit?: number;
  objectIdsCursor?: string;
  nextObjectIdsCursor?: string;
  membershipVersion: string;
  lineage?: PlatformObjectSetLineage;
  lineageVersion?: string;
  savedAt: string;
  updatedAt: string;
  securityPolicyId?: string;
}

export interface PlatformSavedObjectSetResponse {
  ok: true;
  kind: "saved_object_set";
  generatedAt: string;
  objectSet: PlatformSavedObjectSetRecord;
  records: PlatformObjectRecord[];
  kernel?: PlatformDatasetKernelLineageReadModel;
  access?: PlatformObjectSetAccessDecision;
}

export interface PlatformSavedObjectSetListResponse {
  ok: true;
  kind: "saved_object_sets";
  generatedAt: string;
  total: number;
  objectSets: PlatformSavedObjectSetRecord[];
  access?: PlatformObjectSetAccessDecision;
}

export interface PlatformObjectLinkTraversalResponse {
  ok: true;
  kind: "object_link_traversal";
  generatedAt: string;
  source: PlatformObjectRecord | null;
  linkTypeId: string;
  direction: PlatformObjectTraversalDirection;
  total: number;
  objectIds: string[];
  missingObjectIds: string[];
  records: PlatformObjectRecord[];
  kernel?: PlatformDatasetKernelLineageReadModel;
}

export interface PlatformObjectProviderLinkMetadata {
  linkTypeId: string;
  /** Published target type; object IDs are only unique within an Object type. */
  targetObjectTypeId?: string;
}

export interface PlatformObjectProviderMetadata {
  id: string;
  objectTypeId: string;
  dataSourceId: string;
  mode: PlatformObjectProviderMode;
  primaryKey: string;
  displayField: string;
  fallbackIdPrefix?: string;
  lineage?: PlatformObjectProviderLineage;
  spatial?: PlatformObjectSpatialProjection;
  links: PlatformObjectProviderLinkMetadata[];
}

export interface PlatformObjectProviderRegistryResponse {
  ok: true;
  kind: "object_provider_registry";
  generatedAt: string;
  summary: {
    providers: number;
    objectTypes: number;
    dataSources: number;
    links: number;
    modes: Record<string, number>;
  };
  providers: PlatformObjectProviderMetadata[];
  kernel?: PlatformDatasetKernelLineageReadModel;
}
