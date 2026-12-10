import type {
  PlatformObjectAggregationBucket,
  PlatformObjectAggregationGroupBy,
  PlatformObjectAggregationMetric,
  PlatformObjectFilterExpression,
  PlatformObjectLinkAggregationGroup,
  PlatformObjectProviderMetadata,
  PlatformObjectProviderRegistryResponse,
  PlatformObjectQueryRequest,
  PlatformObjectRecord,
  PlatformObjectSetLineage,
  PlatformObjectSetPolicyDescriptor,
  PlatformObjectSetHistorySpatialWindow,
  PlatformObjectTotalMode,
  PlatformSavedObjectSetRecord
} from "#shared/objects";
import type { ParsedSqlQuery } from "../query/platform_object_query.js";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import type { PlatformMapObjectTileCoverage } from "#shared/map-object-tiles";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export const ONTOLOGY_OBJECT_INDEX_REBUILD_JOB_ID_PREFIX = "object-index:ontology-version:";

export interface PlatformObjectLinkRecord {
  sourceObjectTypeId: string;
  sourceObjectId: string;
  linkTypeId: string;
  targetObjectId: string;
  targetObjectTypeId?: string;
  updatedAt: string;
}

export interface PlatformObjectIndexObjectRef {
  objectTypeId: string;
  objectId: string;
}

export interface PlatformObjectIndexSnapshot {
  snapshotId: string;
  indexedAt: string;
  /** Active ontology version bound to this immutable object projection. */
  ontologyVersionId?: string;
  /** Digest of object/provider content, intentionally independent of ontology version. */
  contentSignature?: string;
  /** Time an ontology version was bound to an unchanged immutable snapshot. */
  ontologyBoundAt?: string;
  /** Prior logical snapshot used by a project-scoped physical delta layer. */
  parentSnapshotId?: string;
  /** Data-source prefix fully replaced by this delta layer. */
  replacementDataSourcePrefix?: string;
  /** Number of project delta layers since the last physical full snapshot. */
  deltaDepth?: number;
  totalObjects: number;
  totalLinks: number;
  objectTypes: Record<string, number>;
}

export interface PlatformObjectIndexSnapshotCompactionOptions extends PlatformTenantScope {
  /** Total snapshots to retain, including the latest snapshot. */
  retainSnapshots?: number;
  limit?: number;
}

export interface PlatformObjectIndexSnapshotCompactionResult {
  latestSnapshotId?: string;
  /** Target total snapshot count, including the latest snapshot. */
  retainedSnapshots: number;
  staleSnapshotIds: string[];
  /** Candidates waiting for their retained link endpoints to be recorded. */
  deferredSnapshotIds?: string[];
  stalePrimitiveTransactionIds: string[];
  /** Primitive transactions that still contain rows after this bounded cleanup batch. */
  deferredPrimitiveTransactionIds?: string[];
  snapshotRowsDeleted: number;
  objectRowsDeleted: number;
  linkRowsDeleted: number;
  providerRowsDeleted: number;
  primitiveRowsDeleted: number;
  /** Narrow object references written instead of duplicating full payload/index rows. */
  referenceRowsWritten?: number;
  /** Narrow provider references written without mutating sealed provider rows. */
  providerReferenceRowsWritten?: number;
  /** Narrow link references written without mutating sealed link rows. */
  linkReferenceRowsWritten?: number;
  /** Original endpoint versions preserved this batch before retiring link snapshots. */
  linkEndpointReferenceRowsWritten?: number;
  /** True when a required delta squash needs another compaction transaction. */
  deltaSquashDeferred?: boolean;
  /** Committed checkpoint work requires another background batch. */
  checkpointPending?: boolean;
  /** Maximum physical row mutations admitted into one compaction transaction. */
  mutationRowLimit?: number;
  /** Independently committed, retry-safe transaction phases completed by this run. */
  committedTransactions?: number;
  /** Per-phase PostgreSQL statement timeout used by compaction. */
  transactionStatementTimeoutMs?: number;
  /** Physical snapshots retained only as referenced storage segments. */
  storageSegmentsRetained?: number;
  /** A storage GC batch reached its row/scan limit and must continue in another job. */
  storageSegmentGcPending?: boolean;
}

export interface PlatformObjectIndexHistoryCursor {
  indexedAt: string;
  snapshotId: string;
}

export interface PlatformObjectIndexHistoryOptions extends PlatformTenantScope {
  security: PlatformObjectIndexSecurityPlan;
  limit?: number;
  from?: string;
  to?: string;
  cursor?: string;
}

export interface PlatformObjectIndexHistoryEntry {
  snapshot: PlatformObjectIndexSnapshot;
  record: PlatformObjectRecord | null;
}

export interface PlatformObjectIndexHistoryPage {
  entries: PlatformObjectIndexHistoryEntry[];
  hasMore: boolean;
  nextCursor?: string;
}

export interface PlatformObjectIndexFrame {
  snapshot: PlatformObjectIndexSnapshot | null;
  records: PlatformObjectRecord[];
}

export interface PlatformSavedObjectSetCursor {
  updatedAt: string;
  objectSetId: string;
}

export interface PlatformSavedObjectSetPageOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: PlatformSavedObjectSetCursor;
}

export interface PlatformSavedObjectSetPage {
  objectSets: PlatformSavedObjectSetRecord[];
  nextCursor?: PlatformSavedObjectSetCursor;
}

export interface PlatformObjectSetPolicyCursor {
  updatedAt: string;
  policyId: string;
}

export interface PlatformObjectSetPolicyPageOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: PlatformObjectSetPolicyCursor;
}

export interface PlatformObjectSetPolicyPage {
  policies: PlatformObjectSetPolicyDescriptor[];
  nextCursor?: PlatformObjectSetPolicyCursor;
}

export interface PlatformObjectIndexRecordLookupOptions extends PlatformTenantScope {
  security: PlatformObjectIndexSecurityPlan;
  expectedSnapshotId?: string;
}

export interface PlatformObjectIndexObjectListOptions extends PlatformTenantScope {
  objectTypeId?: string;
  providerId?: string;
  query?: string;
  filters?: PlatformObjectQueryRequest["filters"];
  filterExpression?: PlatformObjectQueryRequest["filterExpression"];
  projectId?: string;
  resourceId?: string;
  scope?: PlatformObjectQueryRequest["scope"];
  limit?: number;
  cursor?: string;
  /** Bind this page to an earlier read of the same live Object Index. */
  expectedSnapshotId?: string;
  /** Server-owned object-security plan; mandatory for every online object read. */
  security: PlatformObjectIndexSecurityPlan;
  /** Server-owned Saved ObjectSet semi-join; never parsed from public routes. */
  savedSetMembership?: PlatformObjectIndexSavedSetMembershipScope;
  /** Server-owned set algebra for dynamic ObjectSet outputs. */
  savedSetMembershipExpression?: {
    expression: PlatformObjectIndexSavedSetMembershipExpression;
    targetIdentity: PlatformObjectIndexSavedSetMembershipScope["targetIdentity"];
  };
}

export type PlatformObjectIndexSecurityPlan =
  | {
      kind: "object_security";
      objectTypes: OntologyObjectTypeDefinition[];
      principal: import("#shared/objects").PlatformObjectSetPrincipal;
      /** Authoritative server-owned datasource ACL evidence for datasource-inherited types. */
      datasourceAccess?: import("#shared/objects").PlatformObjectSetAccessRequest["datasourceAccess"];
      recordEvidence?: import("../evidence/platform_object_record_evidence.js").PlatformObjectRecordEvidence;
    }
  | {
      kind: "object_security_disabled";
      reason: "registry_not_configured" | "trusted_maintenance";
    };

export interface PlatformObjectIndexObjectQueryResult {
  snapshotId?: string;
  total: number;
  totalMode?: PlatformObjectTotalMode;
  hasMore?: boolean;
  nextCursor?: string;
  records: PlatformObjectRecord[];
}

export interface PlatformObjectIndexSqlQueryOptions extends PlatformObjectIndexObjectListOptions {
  objectTypeId: string;
  plan: ParsedSqlQuery;
  limit: number;
}

export interface PlatformObjectIndexSqlQueryResult {
  snapshotId: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  total: number;
}

export interface PlatformObjectIndexObjectTypeCounts {
  total: number;
  objectTypes: Record<string, number>;
}

export type PlatformObjectIndexOntologyCountOptions = Pick<PlatformObjectIndexObjectListOptions,
  "organizationId" | "spaceId" | "projectId" | "resourceId" | "scope" | "security"> & {
  expectedActiveOntologyVersionId?: string;
};

export interface PlatformObjectIndexOntologyCountFrame {
  activeOntologyVersionId?: string;
  snapshot?: Pick<PlatformObjectIndexSnapshot, "snapshotId" | "indexedAt" | "ontologyVersionId">;
  rebuildPending: boolean;
  objectTypes?: Record<string, number>;
}

export interface PlatformObjectIndexAggregationOptions extends PlatformObjectIndexObjectListOptions {
  objectTypeId: string;
  groupBy?: PlatformObjectAggregationGroupBy;
  segmentBy?: PlatformObjectAggregationGroupBy;
  metric: PlatformObjectAggregationMetric;
}

export interface PlatformObjectIndexSavedSetMembershipTraversal {
  sourceObjectTypeId: string;
  targetObjectTypeId: string;
  linkTypeId: string;
  direction: "outgoing" | "incoming";
}

export interface PlatformObjectIndexSavedSetMembershipScope {
  /** Server-resolved saved query; never accepted from a public request. */
  currentSourceQuery?: PlatformObjectIndexObjectListOptions;
  sourceObjectSetId: string;
  sourceObjectTypeId: string;
  targetIdentity:
    | { kind: "object_id" }
    | { kind: "property"; propertyId: string };
  traversal: readonly PlatformObjectIndexSavedSetMembershipTraversal[];
  retention?: PlatformObjectIndexSavedSetMembershipRetention;
}

export type PlatformObjectIndexSavedSetMembershipRetention =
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

export type PlatformObjectIndexSavedSetMembershipExpression =
  | { kind: "empty" }
  | {
      kind: "scope";
      scope: Omit<PlatformObjectIndexSavedSetMembershipScope, "targetIdentity">;
    }
  | {
      kind: "union" | "intersection";
      operands: readonly PlatformObjectIndexSavedSetMembershipExpression[];
    }
  | {
      kind: "difference";
      base: PlatformObjectIndexSavedSetMembershipExpression;
      subtract: PlatformObjectIndexSavedSetMembershipExpression;
    };

export interface PlatformObjectIndexAggregationResult {
  totalObjects: number;
  value?: number | string | null;
  buckets: PlatformObjectAggregationBucket[];
}

export interface PlatformObjectIndexObjectIdQueryResult {
  snapshotId?: string;
  total: number;
  totalMode?: PlatformObjectTotalMode;
  hasMore?: boolean;
  objectIds: string[];
  nextCursor?: string;
}

export type PlatformObjectSetMemberCollectionKind = "object_set" | "saved_object_set";

export interface PlatformObjectSetMemberRecord {
  collectionKind: PlatformObjectSetMemberCollectionKind;
  objectSetId: string;
  objectTypeId?: string;
  objectId: string;
  ordinal: number;
}

export interface PlatformObjectSetMemberListOptions extends PlatformTenantScope {
  limit?: number;
  cursor?: string;
  objectTypeId?: string;
  expectedMembershipVersion?: string;
}

export interface PlatformObjectSetMemberQueryResult {
  total: number;
  totalMode?: PlatformObjectTotalMode;
  hasMore?: boolean;
  limit: number;
  cursor?: string;
  nextCursor?: string;
  members: PlatformObjectSetMemberRecord[];
}

export interface PlatformObjectSetHistoryWindowOptions extends PlatformObjectSetMemberListOptions {
  at: string;
  spatialWindow: PlatformObjectSetHistorySpatialWindow;
  security: PlatformObjectIndexSecurityPlan;
}

export interface PlatformObjectSetHistoryWindowResult {
  snapshot: PlatformObjectIndexSnapshot | null;
  page: PlatformObjectSetMemberQueryResult;
  records: PlatformObjectRecord[];
  spatialDensity?: {
    matchedObjects: number;
    targetFeatures: number;
    aggregationRequired: boolean;
    mode: "detail" | "grid_representatives";
    returnedFeatures?: number;
    grid?: { columns: number; rows: number };
  };
  spatialClusters?: Array<{
    objectTypeId?: string;
    objectId: string;
    count: number;
    cell: { column: number; row: number; columns: number; rows: number };
  }>;
  spatialExecution?: {
    engine: "memory" | "postgres_postgis_grid";
    elapsedMs: number;
    queryTimeoutMs?: number;
  };
  historyCoverage?: {
    membershipMembers: number;
    snapshotObjects: number;
    spatiallyEligibleObjects: number;
    absentObjects: number;
    snapshotCoverageRatio: number;
    spatialCoverageRatio: number;
    state: "available" | "partial" | "unavailable";
  };
}

export function platformObjectSetHistoryCoverageSummary(input: {
  membershipMembers: number;
  snapshotObjects: number;
  spatiallyEligibleObjects: number;
}): NonNullable<PlatformObjectSetHistoryWindowResult["historyCoverage"]> {
  const membershipMembers = Math.max(0, Math.floor(input.membershipMembers));
  const snapshotObjects = Math.max(0, Math.min(membershipMembers, Math.floor(input.snapshotObjects)));
  const spatiallyEligibleObjects = Math.max(0, Math.min(snapshotObjects, Math.floor(input.spatiallyEligibleObjects)));
  const ratio = (value: number) => membershipMembers === 0 ? 1 : value / membershipMembers;
  return {
    membershipMembers,
    snapshotObjects,
    spatiallyEligibleObjects,
    absentObjects: membershipMembers - snapshotObjects,
    snapshotCoverageRatio: ratio(snapshotObjects),
    spatialCoverageRatio: ratio(spatiallyEligibleObjects),
    state: membershipMembers === 0 || spatiallyEligibleObjects === membershipMembers
      ? "available"
      : spatiallyEligibleObjects === 0
        ? "unavailable"
        : "partial"
  };
}

export interface PlatformObjectIndexLinkListOptions extends PlatformTenantScope {
  expectedSnapshotId?: string;
  sourceObjectTypeId?: string;
  sourceObjectId?: string;
  sourceObjectIds?: string[];
  targetObjectTypeId?: string;
  targetObjectId?: string;
  linkTypeId?: string;
  linkTypeIds?: string[];
  limit?: number;
  /** Mandatory server-owned plans for both link endpoints. */
  sourceSecurity: PlatformObjectIndexSecurityPlan;
  linkedSecurity: PlatformObjectIndexSecurityPlan;
}

export interface PlatformObjectIndexLinkAggregationOptions extends PlatformTenantScope {
  objectTypeId: string;
  objectIds: string[];
  linkedObjectTypeId: string;
  linkTypeId: string;
  direction: "outgoing" | "incoming";
  filterExpression?: PlatformObjectFilterExpression;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  scope?: PlatformObjectQueryRequest["scope"];
  /** Server-owned row-security plans for both ends of the link. */
  sourceSecurity: PlatformObjectIndexObjectListOptions["security"];
  linkedSecurity: PlatformObjectIndexObjectListOptions["security"];
}

export interface PlatformObjectIndexLinkAggregationResult {
  groups: PlatformObjectLinkAggregationGroup[];
}

export interface PlatformObjectSetIndexRecord {
  objectSetId: string;
  request: PlatformObjectQueryRequest;
  generatedAt: string;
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
  lineage?: PlatformObjectSetLineage;
  lineageVersion?: string;
}

export interface PlatformObjectSetUpsertOperation extends PlatformTenantScope {
  kind: "object-set.upsert";
  namespace: string;
  objectSet: PlatformObjectSetIndexRecord;
}

export interface PlatformSavedObjectSetUpsertOperation extends PlatformTenantScope {
  kind: "saved-object-set.upsert";
  namespace: string;
  objectSet: PlatformSavedObjectSetRecord;
}

export interface PlatformSavedObjectSetDeleteOperation extends PlatformTenantScope {
  kind: "saved-object-set.delete";
  namespace: string;
  objectSetId: string;
  expectedMembershipVersion: string;
  expectedRecord?: PlatformSavedObjectSetRecord;
  expectedSourceRecords?: readonly PlatformSavedObjectSetRecord[];
  expectedIndexSnapshotId?: string | null;
}

export interface PlatformObjectSetMembersReplaceFromQueryOperation extends PlatformTenantScope {
  kind: "object-set-members.replace-from-query";
  namespace: string;
  collectionKind: PlatformObjectSetMemberCollectionKind;
  objectSetId: string;
  query: PlatformObjectIndexObjectListOptions;
}

export interface PlatformObjectSetPolicyUpsertOperation extends PlatformTenantScope {
  kind: "object-set-policy.upsert";
  namespace: string;
  policy: PlatformObjectSetPolicyDescriptor;
  expectedUpdatedAt?: string | null;
}

export interface PlatformObjectIndexReplaceOperation extends PlatformTenantScope {
  kind: "object-index.replace";
  namespace: string;
  indexedAt: string;
  providers: PlatformObjectProviderMetadata[];
  objects: PlatformObjectRecord[];
  links: PlatformObjectLinkRecord[];
  snapshot: PlatformObjectIndexSnapshot;
  expectedActiveOntologyVersionId?: string;
}

/**
 * Atomically points an ontology version at the current immutable snapshot when
 * its object/provider content digest is unchanged. No object rows are copied.
 */
export interface PlatformObjectIndexBindOntologyOperation extends PlatformTenantScope {
  kind: "object-index.bind-ontology";
  namespace: string;
  expectedLatestSnapshotId: string;
  ontologyVersionId: string;
  contentSignature: string;
  boundAt: string;
  expectedActiveOntologyVersionId?: string;
}

/**
 * Atomically publishes a new tenant Object Index snapshot while replacing only
 * records owned by one project. The persistence backend stores a physical delta
 * layer and advances active-row locators without copying retained projects. The
 * compare-and-swap base prevents a stale plan from overwriting a concurrently
 * published snapshot.
 */
export interface PlatformObjectIndexReplaceProjectOperation extends PlatformTenantScope {
  kind: "object-index.replace-project";
  namespace: string;
  projectId: string;
  expectedLatestSnapshotId: string | null;
  indexedAt: string;
  providers: PlatformObjectProviderMetadata[];
  objects: PlatformObjectRecord[];
  links: PlatformObjectLinkRecord[];
  snapshot: PlatformObjectIndexSnapshot;
  expectedActiveOntologyVersionId?: string;
}

/**
 * Atomically appends a historical snapshot by overlaying an exact set of
 * object refs on a retained base snapshot. It never changes the current/latest
 * Object Index view. Both the retained base and the current latest snapshot
 * are compare-and-swap anchors, so a stale replay approval cannot publish.
 */
export interface PlatformObjectIndexAppendHistoricalProjectOperation extends PlatformTenantScope {
  kind: "object-index.append-historical-project";
  namespace: string;
  projectId: string;
  baseSnapshotId: string;
  expectedLatestSnapshotId: string;
  rollbackAnchorDigest: string;
  planDigest: string;
  approvalId: string;
  indexedAt: string;
  replaceRefs: PlatformObjectIndexObjectRef[];
  providers: PlatformObjectProviderMetadata[];
  objects: PlatformObjectRecord[];
  links: PlatformObjectLinkRecord[];
  snapshot: PlatformObjectIndexSnapshot;
}

export interface PlatformObjectIndexPersistence {
  readonly supportsObjectSecurityPushdown?: true;
  /** Read the published ontology, latest index, scoped counts, and rebuild state from one database view. */
  readActiveOntologyCounts(namespace: string, options: PlatformObjectIndexOntologyCountOptions): Promise<PlatformObjectIndexOntologyCountFrame>;
  withLinkTraversalSnapshot?<T>(
    tenant: PlatformTenantScope,
    read: (reader: PlatformObjectIndexLinkTraversalReader) => Promise<T>
  ): Promise<T>;
  getObject(namespace: string, objectTypeId: string, objectId: string, options: PlatformTenantScope & { security: PlatformObjectIndexSecurityPlan }): Promise<PlatformObjectRecord | null>;
  getObjects(namespace: string, refs: PlatformObjectIndexObjectRef[], options: PlatformObjectIndexRecordLookupOptions): Promise<PlatformObjectRecord[]>;
  queryObjects(namespace: string, options: PlatformObjectIndexObjectListOptions): Promise<PlatformObjectIndexObjectQueryResult>;
  queryObjectSql?(namespace: string, options: PlatformObjectIndexSqlQueryOptions): Promise<PlatformObjectIndexSqlQueryResult | null>;
  countObjectsByType(namespace: string, options: PlatformObjectIndexObjectListOptions): Promise<PlatformObjectIndexObjectTypeCounts>;
  aggregateObjects(namespace: string, options: PlatformObjectIndexAggregationOptions): Promise<PlatformObjectIndexAggregationResult>;
  aggregateLinks?(
    namespace: string,
    options: PlatformObjectIndexLinkAggregationOptions
  ): Promise<PlatformObjectIndexLinkAggregationResult>;
  queryObjectIds(namespace: string, options: PlatformObjectIndexObjectListOptions): Promise<PlatformObjectIndexObjectIdQueryResult>;
  listObjects(namespace: string, options: PlatformObjectIndexObjectListOptions): Promise<PlatformObjectRecord[]>;
  listLinks(namespace: string, options?: PlatformObjectIndexLinkListOptions): Promise<PlatformObjectLinkRecord[]>;
  listObjectSetMembers(namespace: string, collectionKind: PlatformObjectSetMemberCollectionKind, objectSetId: string, limit?: number, tenant?: PlatformTenantScope): Promise<PlatformObjectSetMemberRecord[]>;
  hasObjectSetMember(namespace: string, collectionKind: PlatformObjectSetMemberCollectionKind, objectSetId: string, objectTypeId: string, objectId: string, tenant?: PlatformTenantScope): Promise<boolean>;
  queryObjectSetMembers(namespace: string, collectionKind: PlatformObjectSetMemberCollectionKind, objectSetId: string, options?: PlatformObjectSetMemberListOptions): Promise<PlatformObjectSetMemberQueryResult>;
  queryObjectSetHistoryWindow?(
    namespace: string,
    collectionKind: PlatformObjectSetMemberCollectionKind,
    objectSetId: string,
    options: PlatformObjectSetHistoryWindowOptions
  ): Promise<PlatformObjectSetHistoryWindowResult>;
  getObjectSet(namespace: string, objectSetId: string, tenant?: PlatformTenantScope): Promise<PlatformObjectSetIndexRecord | null>;
  getSavedObjectSet(namespace: string, objectSetId: string, tenant?: PlatformTenantScope): Promise<PlatformSavedObjectSetRecord | null>;
  getSavedObjectSetSourceChain(namespace: string, sourceObjectSetId: string, tenant: PlatformTenantScope): Promise<PlatformSavedObjectSetRecord[]>;
  listSavedObjectSets(namespace: string, limit?: number, tenant?: PlatformTenantScope): Promise<PlatformSavedObjectSetRecord[]>;
  listSavedObjectSetsPage(namespace: string, options?: PlatformSavedObjectSetPageOptions): Promise<PlatformSavedObjectSetPage>;
  getObjectSetPolicy(namespace: string, policyId: string, tenant?: PlatformTenantScope): Promise<PlatformObjectSetPolicyDescriptor | null>;
  listObjectSetPolicies(namespace: string, limit?: number, tenant?: PlatformTenantScope): Promise<PlatformObjectSetPolicyDescriptor[]>;
  listObjectSetPoliciesPage(namespace: string, options?: PlatformObjectSetPolicyPageOptions): Promise<PlatformObjectSetPolicyPage>;
  getLatestSnapshot(namespace: string, tenant?: PlatformTenantScope): Promise<PlatformObjectIndexSnapshot | null>;
  getSnapshot(namespace: string, snapshotId: string, tenant?: PlatformTenantScope): Promise<PlatformObjectIndexSnapshot | null>;
  listObjectHistory(
    namespace: string,
    objectTypeId: string,
    objectId: string,
    options: PlatformObjectIndexHistoryOptions
  ): Promise<PlatformObjectIndexHistoryPage>;
  readObjectFrame(
    namespace: string,
    refs: PlatformObjectIndexObjectRef[],
    at: string,
    options: PlatformTenantScope & { security: PlatformObjectIndexSecurityPlan }
  ): Promise<PlatformObjectIndexFrame>;
  compactSnapshots?(namespace: string, options?: PlatformObjectIndexSnapshotCompactionOptions): Promise<PlatformObjectIndexSnapshotCompactionResult>;
  listProviders(namespace: string, tenant?: PlatformTenantScope): Promise<PlatformObjectProviderRegistryResponse["providers"]>;
  getObjectSetTileCoverage?(
    namespace: string,
    objectSetId: string,
    bindingIds: string[],
    tenant: PlatformTenantScope,
    security: PlatformObjectIndexSecurityPlan
  ): Promise<PlatformMapObjectTileCoverage | null>;
}

export interface PlatformObjectIndexLinkTraversalReader extends Pick<PlatformObjectIndexPersistence, "getObject" | "getObjects"> {
  listLinks(namespace: string, options: PlatformObjectIndexLinkListOptions): Promise<PlatformObjectLinkRecord[]>;
}

export interface PlatformObjectIndexCursor {
  updatedAt: string;
  objectId: string;
  objectTypeId?: string;
  snapshotId?: string;
}

export interface PlatformObjectSetMemberCursor {
  ordinal: number;
  scopeKey?: string;
  membershipVersion?: string;
  snapshotId?: string;
}

export function encodePlatformObjectIndexCursor(cursor: PlatformObjectIndexCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodePlatformObjectIndexCursor(value: string | undefined): PlatformObjectIndexCursor | null {
  if (!value) return null;
  try {
    const decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<PlatformObjectIndexCursor>;
    if (typeof decoded.updatedAt !== "string" || typeof decoded.objectId !== "string") return null;
    if (!decoded.updatedAt || !decoded.objectId) return null;
    return {
      updatedAt: decoded.updatedAt,
      objectId: decoded.objectId,
      ...(typeof decoded.objectTypeId === "string" && decoded.objectTypeId ? { objectTypeId: decoded.objectTypeId } : {}),
      ...(typeof decoded.snapshotId === "string" && decoded.snapshotId ? { snapshotId: decoded.snapshotId } : {})
    };
  } catch {
    return null;
  }
}

export function encodePlatformObjectIndexHistoryCursor(cursor: PlatformObjectIndexHistoryCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodePlatformObjectIndexHistoryCursor(value: string | undefined): PlatformObjectIndexHistoryCursor | null {
  if (!value || value.length > 2048) return null;
  try {
    const decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<PlatformObjectIndexHistoryCursor>;
    if (typeof decoded.indexedAt !== "string" || Number.isNaN(new Date(decoded.indexedAt).getTime())) return null;
    if (typeof decoded.snapshotId !== "string" || !decoded.snapshotId) return null;
    return { indexedAt: new Date(decoded.indexedAt).toISOString(), snapshotId: decoded.snapshotId };
  } catch {
    return null;
  }
}

export function encodePlatformObjectSetMemberCursor(cursor: PlatformObjectSetMemberCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodePlatformObjectSetMemberCursor(value: string | undefined): PlatformObjectSetMemberCursor | null {
  if (!value || value.length > 2048) return null;
  try {
    const decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<PlatformObjectSetMemberCursor>;
    const ordinal = decoded.ordinal;
    if (!Number.isInteger(ordinal) || ordinal === undefined || ordinal < 0) return null;
    return {
      ordinal,
      ...(typeof decoded.scopeKey === "string" && decoded.scopeKey ? { scopeKey: decoded.scopeKey } : {}),
      ...(typeof decoded.membershipVersion === "string" && decoded.membershipVersion ? { membershipVersion: decoded.membershipVersion } : {}),
      ...(typeof decoded.snapshotId === "string" && decoded.snapshotId ? { snapshotId: decoded.snapshotId } : {})
    };
  } catch {
    return null;
  }
}
