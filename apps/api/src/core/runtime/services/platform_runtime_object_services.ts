export type {PlatformSimulationService, SimulationProjectContext} from "../../../platform/simulation/simulation_service_contract.js";
export type {PlatformAnalysisService, PlatformAnalysisWorkspaceOptions} from "../../../platform/analysis/analysis_read_contract.js";
import type { DataConnectionService } from "../../../data_connection/service_contract.js";
import type { PlatformPersistenceWriteOperation } from "../../persistence/platform_persistence_service.js";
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
import type { PlatformTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformProjectContextFilters } from "../../../platform/projects/access/project_context_filtering.js";
import type { OntologyObjectIndexCountRequest, OntologyObjectIndexReadResult } from "../../../platform/objects/index/platform_object_index_lifecycle.js";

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
  /** Adds internal bookkeeping to the same transaction as Object Index publication. */
  prepareCommit?: (publication: PlatformObjectIndexRebuildPublication) => PlatformPersistenceWriteOperation[];
}

export type PlatformObjectSourceReadMode = "best_effort" | "complete";

export type PlatformObjectIndexRebuildPublication = Pick<PlatformObjectIndexRebuildResult,
  "generatedAt" | "totalObjects" | "totalLinks" | "providers" | "objectTypes"> & {
  snapshotId: string;
  writeMode: NonNullable<PlatformObjectIndexRebuildResult["writeMode"]>;
};

export interface PlatformObjectIndexProjectRebuildOptions extends PlatformObjectIndexRebuildOptions {
  projectId: string;
  expectedLatestSnapshotId: string | null;
  idempotencyKey: string;
  approvalId: string;
}

export interface PlatformObjectIndexCompactionOptions extends PlatformTenantScope {
  namespace?: string;
  retainSnapshots?: number;
  limit?: number;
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
  linkEndpointReferenceRowsWritten?: number;
  storageSegmentsRetained: number;
  storageSegmentGcPending?: boolean;
  deltaSquashDeferred: boolean;
  checkpointPending?: boolean;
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
      fields: { processId: string; timestamp: string; path: string; historyComplete?: string };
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
      newStates?: readonly string[];
      transitions?: readonly { oldState: string; newState: string }[];
      actionTypeRids?: readonly string[];
    }
  | {
      kind: "process_history";
      afterTraversal: number;
      processObjectTypeId: string;
      logObjectTypeId: string;
      fields: { processId: string; historyComplete: string; historySegmentId?: string };
      result: "incomplete";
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

export type PlatformObjectProviderRegistryScope = PlatformProjectContextFilters & PlatformTenantScope & {
  scope?: "all" | "global" | "project";
};

/** Trusted native IO fence; callbacks and signals are never accepted from request JSON. */
export interface PlatformObjectReadExecutionOptions {signal?:AbortSignal;authorize?:()=>Promise<void>}
export interface PlatformObjectService {
  query(
    request: PlatformObjectQueryRequest,
    access?: PlatformObjectSetAccessRequest,
    options?: PlatformObjectQueryReadOptions
  ): Promise<PlatformObjectQueryResponse>;
  aggregate?(request: PlatformObjectAggregationRequest, access?: PlatformObjectSetAccessRequest): Promise<PlatformObjectAggregationResponse>;
  readOntologyIndexCounts?(
    request: OntologyObjectIndexCountRequest,
    access: PlatformObjectSetAccessRequest
  ): Promise<OntologyObjectIndexReadResult>;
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
    access?: PlatformObjectSetAccessRequest,
    options?:PlatformObjectReadExecutionOptions
  ): Promise<import("#shared/map-object-tiles").PlatformMapObjectTileReadResult | null>;
  readExistingObjectTileProvider?(
    request:import("#shared/map-object-tiles").PlatformMapExistingObjectTileProviderRequest,
    access?:PlatformObjectSetAccessRequest,
    options?:PlatformObjectReadExecutionOptions
  ):Promise<import("#shared/map-object-tiles").PlatformMapObjectTileProviderResponse|null>;
  /** Private native snapshot selection; never accepted from request JSON. */
  readExistingObjectTileSnapshotWitness?(
    request:import("#shared/map-object-tiles").PlatformMapExistingObjectTileProviderRequest,
    access?:PlatformObjectSetAccessRequest,
    options?:PlatformObjectReadExecutionOptions
  ):Promise<import("../../../platform/objects/spatial/platform_object_tile_witness.js").PlatformObjectTileSnapshotWitness|null>;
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
  compactIndex?(options?: PlatformObjectIndexCompactionOptions): Promise<PlatformObjectIndexCompactionResult>;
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
