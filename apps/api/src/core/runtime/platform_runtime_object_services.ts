import type { DataConnectionService } from "../../data_connection/service_contract.js";
import type { PlatformPersistenceWriteOperation } from "../persistence/platform_persistence_service.js";
import type { AnalysisWorkspaceResponse } from "#shared/analysis";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type {
  PlatformObjectLinkTraversalRequest,
  PlatformObjectLinkTraversalResponse,
  PlatformObjectLinkAggregationRequest,
  PlatformObjectLinkAggregationResponse,
  PlatformObjectAggregationRequest,
  PlatformObjectAggregationResponse,
  PlatformObjectHistoryReadOptions,
  PlatformObjectHistoryResponse,
  PlatformObjectProviderRegistryResponse,
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetHistoryFrameReadOptions,
  PlatformObjectSetHistoryFrameResponse,
  PlatformObjectSetIndexRebuildPreflightReadOptions,
  PlatformObjectSetIndexRebuildPreflightResponse,
  PlatformObjectSetPolicyResponse,
  PlatformObjectSetPolicyRegistryResponse,
  PlatformObjectSetPolicySaveRequest,
  PlatformObjectSetQueryResponse,
  PlatformObjectSetSaveRequest,
  PlatformSavedObjectSetDeleteRequest,
  PlatformSavedObjectSetDeleteResponse,
  PlatformSavedObjectSetListResponse,
  PlatformSavedObjectSetResponse
} from "#shared/objects";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type {
  SimulationCapabilitiesResponse,
  SimulationEventsQuery,
  SimulationEventsResponse,
  SimulationMetricRollupQueryRequest,
  SimulationMetricRollupQueryResult,
  SimulationMetricSeriesQueryRequest,
  SimulationMetricSeriesQueryResult,
  SimulationMetricsQuery,
  SimulationMetricsResponse,
  SimulationProposalEvidenceQuery,
  SimulationProposalEvidenceResponse,
  SimulationShadowComparisonRequest,
  SimulationShadowComparisonResponse,
  SimulationSpatialRegionMembershipQuery,
  SimulationSpatialRegionMembershipResponse,
  SimulationSpatialRegionsQuery,
  SimulationSpatialRegionsResponse,
  SimulationRunCreateRequest,
  SimulationRunResponse,
  SimulationRunsResponse,
  SimulationScenarioCreateRequest,
  SimulationScenarioResponse,
  SimulationScenariosResponse,
  SimulationStateQuery,
  SimulationStateResponse,
  SimulationTickAdvanceRequest,
  SimulationTickPreviewResponse,
  SimulationTickResponse
} from "#shared/simulation";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/project_context_filtering.js";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";

export type PlatformObjectOntologyValidationField =
  | "providers"
  | "objectTypes"
  | "links"
  | "dataSources"
  | "properties";

export interface PlatformObjectOntologyValidationIssue {
  severity: "error" | "warning";
  field: PlatformObjectOntologyValidationField;
  value: string;
  recordId?: string;
  message: string;
}

export interface PlatformObjectOntologyValidationResult {
  ok: boolean;
  generatedAt: string;
  summary: {
    providers: number;
    records: number;
    objectTypes: number;
    links: number;
    errors: number;
    warnings: number;
  };
  issues: PlatformObjectOntologyValidationIssue[];
}

export interface PlatformObjectIndexRebuildResult {
  ok: true;
  kind: "platform_object_index_rebuild";
  generatedAt: string;
  snapshotId?: string;
  writeProjection?: PlatformDatasetKernelTransactionProjectionReadModel;
  publishReceipt?: PlatformDatasetKernelProjectionPublishReceipt;
  activeView?: PlatformDatasetKernelActiveView;
  totalObjects: number;
  totalLinks: number;
  providers: number;
  objectTypes: Record<string, number>;
  writeMode?: "snapshot_replace" | "ontology_bind" | "project_replace";
  projectId?: string;
  expectedLatestSnapshotId?: string | null;
  idempotencyKey?: string;
  approvalId?: string;
}

export interface PlatformObjectIndexRebuildOptions {
  ontologyVersionId?: string;
}

export interface PlatformObjectIndexProjectRebuildOptions {
  projectId: string;
  expectedLatestSnapshotId: string | null;
  idempotencyKey: string;
  approvalId: string;
}

export interface PlatformObjectIndexCompactionResult {
  ok: true;
  kind: "platform_object_index_compaction";
  generatedAt: string;
  latestSnapshotId?: string;
  retainedSnapshots: number;
  staleSnapshotIds: string[];
  deferredSnapshotIds: string[];
  stalePrimitiveTransactionIds: string[];
  deferredPrimitiveTransactionIds: string[];
  snapshotRowsDeleted: number;
  objectRowsDeleted: number;
  linkRowsDeleted: number;
  providerRowsDeleted: number;
  primitiveRowsDeleted: number;
  referenceRowsWritten: number;
  providerReferenceRowsWritten: number;
  linkReferenceRowsWritten: number;
  storageSegmentsRetained: number;
  deltaSquashDeferred: boolean;
  mutationRowLimit: number;
  committedTransactions: number;
  transactionStatementTimeoutMs: number;
}

export type PlatformSavedObjectSetReadOptions =
  Pick<PlatformObjectQueryRequest, "objectIdsLimit" | "objectIdsCursor">;

export type PlatformObjectQueryReadOptions = {
  /**
   * Server-owned response-page ceiling for trusted bulk read surfaces.
   * Public query routes keep the default preview ceiling unless they opt into
   * a separately governed endpoint.
   */
  maximumResponseRecords?: number;
};

/**
 * Server-owned link path used to derive a process ObjectSet from an already
 * authorized Saved ObjectSet. Direction is expressed from source to target.
 */
export interface PlatformObjectSavedSetMembershipTraversal {
  sourceObjectTypeId: string;
  targetObjectTypeId: string;
  linkTypeId: string;
  direction: "outgoing" | "incoming";
}

export type PlatformObjectSavedSetMembershipRetention =
  | {
      kind: "current_property";
      afterTraversal: number;
      objectTypeId: string;
      propertyId: string;
      values: readonly string[];
    }
  | {
      kind: "current_property_not_in";
      afterTraversal: number;
      objectTypeId: string;
      propertyId: string;
      values: readonly string[];
    }
  | {
      kind: "process_log";
      afterTraversal: number;
      processObjectTypeId: string;
      logObjectTypeId: string;
      fields: {
        processId: string;
        oldState: string;
        newState: string;
        timestamp: string;
        actionTypeRid?: string;
      };
      occurrence: "ever" | "last";
      states?: readonly string[];
      transitions?: readonly { oldState: string; newState: string }[];
      actionTypeRids?: readonly string[];
    }
  | {
      kind: "process_path";
      afterTraversal: number;
      processObjectTypeId: string;
      logObjectTypeId: string;
      fields: { processId: string; timestamp: string; path: string };
      paths: readonly (readonly string[])[];
    }
  | {
      kind: "process_duration";
      afterTraversal: number;
      processObjectTypeId: string;
      logObjectTypeId: string;
      fields: {
        processId: string;
        oldState: string;
        newState: string;
        timestamp: string;
        durationMillis: string;
        actionTypeRid?: string;
      };
      ranges: readonly { minInclusive: number; maxExclusive?: number }[];
      oldStates?: readonly string[];
      transitions?: readonly { oldState: string; newState: string }[];
      actionTypeRids?: readonly string[];
    }
  | {
      kind: "process_conformance";
      afterTraversal: number;
      processObjectTypeId: string;
      logObjectTypeId: string;
      fields: {
        processId: string;
        oldState: string;
        newState: string;
        actionTypeRid?: string;
      };
      result: "deviating";
      allowedStates: readonly string[];
      allowedTransitions: readonly { oldState: string; newState: string }[];
      allowedActionTypeRids?: readonly string[];
    };

export interface PlatformObjectSavedSetMembershipScope {
  sourceObjectSetId: string;
  sourceObjectTypeId: string;
  traversal: readonly PlatformObjectSavedSetMembershipTraversal[];
  retention?: PlatformObjectSavedSetMembershipRetention;
}

export type PlatformObjectSavedSetMembershipExpression =
  | { kind: "empty" }
  | { kind: "scope"; scope: PlatformObjectSavedSetMembershipScope }
  | {
      kind: "union" | "intersection";
      operands: readonly PlatformObjectSavedSetMembershipExpression[];
    }
  | {
      kind: "difference";
      base: PlatformObjectSavedSetMembershipExpression;
      subtract: PlatformObjectSavedSetMembershipExpression;
    };

/**
 * Internal aggregation contract for joining a target Object property to the
 * exact, governed membership of a Saved ObjectSet. It is intentionally absent
 * from the public Objects route model: the service authorizes the Saved
 * ObjectSet before the Object Index may execute the semi-join.
 */
export interface PlatformObjectSavedSetMembershipAggregationRequest {
  membership: PlatformObjectSavedSetMembershipExpression;
  targetIdentity:
    | { kind: "object_id" }
    | { kind: "property"; propertyId: string };
  aggregation: PlatformObjectAggregationRequest;
}

/**
 * Internal, governed query over objects whose identity belongs to a Saved
 * ObjectSet-derived membership. The membership scope is server-owned and is
 * deliberately not part of the public Objects query route model.
 */
export interface PlatformObjectSavedSetMembershipQueryRequest {
  membership: PlatformObjectSavedSetMembershipExpression;
  targetIdentity:
    | { kind: "object_id" }
    | { kind: "property"; propertyId: string };
  query: PlatformObjectQueryRequest & { objectTypeId: string };
}

export type PlatformObjectProviderRegistryScope = PlatformProjectContextFilters & {
  scope?: "all" | "global" | "project";
};

export interface PlatformObjectService {
  query(
    request: PlatformObjectQueryRequest,
    access?: PlatformObjectSetAccessRequest,
    options?: PlatformObjectQueryReadOptions
  ): Promise<PlatformObjectQueryResponse>;
  aggregate?(request: PlatformObjectAggregationRequest, access?: PlatformObjectSetAccessRequest): Promise<PlatformObjectAggregationResponse>;
  aggregateBySavedObjectSetMembership?(
    request: PlatformObjectSavedSetMembershipAggregationRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectAggregationResponse>;
  queryBySavedObjectSetMembership?(
    request: PlatformObjectSavedSetMembershipQueryRequest,
    access?: PlatformObjectSetAccessRequest,
    options?: PlatformObjectQueryReadOptions
  ): Promise<PlatformObjectQueryResponse>;
  aggregateLinks?(
    request: PlatformObjectLinkAggregationRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectLinkAggregationResponse>;
  choropleth?(
    request: import("#shared/map-choropleth").PlatformMapChoroplethRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<import("#shared/map-choropleth").PlatformMapChoroplethResponse>;
  objectSet(request: PlatformObjectQueryRequest, access?: PlatformObjectSetAccessRequest): Promise<PlatformObjectSetQueryResponse>;
  objectTileProvider?(
    request: import("#shared/map-object-tiles").PlatformMapObjectTileProviderRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<import("#shared/map-object-tiles").PlatformMapObjectTileProviderResponse>;
  objectTile?(
    request: import("#shared/map-object-tiles").PlatformMapObjectTileReadRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<import("#shared/map-object-tiles").PlatformMapObjectTileReadResult | null>;
  saveObjectSet?(request: PlatformObjectSetSaveRequest, access?: PlatformObjectSetAccessRequest): Promise<PlatformSavedObjectSetResponse>;
  /**
   * Produces a governed, atomic write plan without mutating persistence. This
   * is reserved for multi-resource transactions such as Marketplace installs.
   */
  planSavedObjectSetInstallation?(
    request: PlatformObjectSetSaveRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<{
    objectSet: PlatformSavedObjectSetResponse;
    operations: PlatformPersistenceWriteOperation[];
  }>;
  listSavedObjectSets?(limit: number, access?: PlatformObjectSetAccessRequest): Promise<PlatformSavedObjectSetListResponse>;
  getSavedObjectSet?(objectSetId: string, access?: PlatformObjectSetAccessRequest, options?: PlatformSavedObjectSetReadOptions): Promise<PlatformSavedObjectSetResponse | null>;
  deleteSavedObjectSet?(
    objectSetId: string,
    request: PlatformSavedObjectSetDeleteRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformSavedObjectSetDeleteResponse | null>;
  listObjectSetPolicies?(access?: PlatformObjectSetAccessRequest): Promise<PlatformObjectSetPolicyRegistryResponse>;
  saveObjectSetPolicy?(request: PlatformObjectSetPolicySaveRequest, access?: PlatformObjectSetAccessRequest): Promise<PlatformObjectSetPolicyResponse>;
  traverse(request: PlatformObjectLinkTraversalRequest, access?: PlatformObjectSetAccessRequest): Promise<PlatformObjectLinkTraversalResponse>;
  search(query: string, limit: number, access?: PlatformObjectSetAccessRequest): Promise<PlatformObjectQueryResponse>;
  get(
    objectTypeId: string,
    objectId: string,
    access?: PlatformObjectSetAccessRequest,
    scope?: Pick<PlatformObjectQueryRequest, "scope">
  ): Promise<PlatformObjectRecord | null>;
  explainSecurity?(
    objectTypeId: string,
    objectId: string,
    access?: PlatformObjectSetAccessRequest,
    scope?: Pick<PlatformObjectQueryRequest, "scope">
  ): Promise<import("#shared/objects").PlatformObjectSecurityExplainResponse | null>;
  history?(
    objectTypeId: string,
    objectId: string,
    options?: PlatformObjectHistoryReadOptions,
    access?: PlatformObjectSetAccessRequest,
    scope?: Pick<PlatformObjectQueryRequest, "scope">
  ): Promise<PlatformObjectHistoryResponse | null>;
  historyFrame?(
    objectSetId: string,
    options: PlatformObjectSetHistoryFrameReadOptions,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectSetHistoryFrameResponse | null>;
  indexRebuildPreflight?(
    objectSetId: string,
    options: PlatformObjectSetIndexRebuildPreflightReadOptions,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectSetIndexRebuildPreflightResponse | null>;
  providers?(
    scope?: PlatformObjectProviderRegistryScope,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectProviderRegistryResponse>;
  validateOntologyProviders?(
    ontology: OntologyRegistryResponse,
    scope?: PlatformObjectProviderRegistryScope
  ): Promise<PlatformObjectOntologyValidationResult>;
  validateOntology?(ontology: OntologyRegistryResponse): Promise<PlatformObjectOntologyValidationResult>;
  rebuildIndex?(access?: PlatformObjectSetAccessRequest, options?: PlatformObjectIndexRebuildOptions): Promise<PlatformObjectIndexRebuildResult>;
  rebuildProjectIndex?(
    options: PlatformObjectIndexProjectRebuildOptions,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectIndexRebuildResult>;
  compactIndex?(options?: { retainSnapshots?: number; limit?: number }): Promise<PlatformObjectIndexCompactionResult>;
}

export interface PlatformDataConnectionObjectRecordExtensionContext {
  ontology: OntologyRegistryResponse;
  dataConnection?: DataConnectionService;
  access?: PlatformObjectSetAccessRequest;
}

export type PlatformDataConnectionObjectRecordExtension = (
  context: PlatformDataConnectionObjectRecordExtensionContext
) => PlatformObjectRecord[] | Promise<PlatformObjectRecord[]>;

export type PlatformObjectProviderRegistryExtension = (
  ontology: OntologyRegistryResponse
) => PlatformObjectProviderRegistryResponse | undefined;

export interface PlatformAnalysisWorkspaceOptions extends PlatformObjectSetAccessRequest {
  locale?: string;
  objectSetLimit?: number;
  persistObjectSets?: boolean;
}

export interface PlatformAnalysisService {
  workspace(options?: PlatformAnalysisWorkspaceOptions): Promise<AnalysisWorkspaceResponse>;
}

export interface PlatformSimulationService {
  capabilities(): SimulationCapabilitiesResponse;
  listScenarios(limit?: number, scope?: SimulationProjectContext): Promise<SimulationScenariosResponse>;
  createScenario(request: SimulationScenarioCreateRequest, scope?: SimulationProjectContext): Promise<SimulationScenarioResponse>;
  getScenario(scenarioId: string, scope?: SimulationProjectContext): Promise<SimulationScenarioResponse | null>;
  createRun(scenarioId: string, request: SimulationRunCreateRequest, scope?: SimulationProjectContext): Promise<SimulationRunResponse>;
  listRuns(scenarioId: string, limit?: number, scope?: SimulationProjectContext): Promise<SimulationRunsResponse>;
  getRun(runId: string, scope?: SimulationProjectContext): Promise<SimulationRunResponse | null>;
  advanceRunTick(runId: string, request: SimulationTickAdvanceRequest, scope?: SimulationProjectContext): Promise<SimulationTickResponse>;
  previewRunTick(runId: string, request: SimulationTickAdvanceRequest, scope?: SimulationProjectContext): Promise<SimulationTickPreviewResponse>;
  listEvents(runId: string, query?: SimulationEventsQuery, scope?: SimulationProjectContext): Promise<SimulationEventsResponse>;
  listMetrics(runId: string, query?: SimulationMetricsQuery, scope?: SimulationProjectContext): Promise<SimulationMetricsResponse>;
  rollupMetrics(request: SimulationMetricRollupQueryRequest, scope?: SimulationProjectContext): Promise<SimulationMetricRollupQueryResult>;
  metricSeries(request: SimulationMetricSeriesQueryRequest, scope?: SimulationProjectContext): Promise<SimulationMetricSeriesQueryResult>;
  proposalEvidence(
    request: SimulationProposalEvidenceQuery,
    scope?: SimulationProjectContext
  ): Promise<SimulationProposalEvidenceResponse>;
  compareShadow(
    request: SimulationShadowComparisonRequest,
    scope?: SimulationProjectContext
  ): Promise<SimulationShadowComparisonResponse>;
  spatialRegionMembership(
    request: SimulationSpatialRegionMembershipQuery,
    scope?: SimulationProjectContext
  ): Promise<SimulationSpatialRegionMembershipResponse>;
  spatialRegions(
    request: SimulationSpatialRegionsQuery,
    scope?: SimulationProjectContext
  ): Promise<SimulationSpatialRegionsResponse>;
  listState(runId: string, query?: SimulationStateQuery, scope?: SimulationProjectContext): Promise<SimulationStateResponse>;
}

export type SimulationProjectContext = PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope;
