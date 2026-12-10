import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectProviderRegistryScope,
  PlatformObjectLinkTraversalRequest,
  PlatformObjectLinkTraversalResponse,
  PlatformObjectIndexCompactionOptions,
  PlatformObjectIndexCompactionResult,
  PlatformObjectIndexProjectRebuildOptions,
  PlatformObjectIndexRebuildOptions,
  PlatformObjectIndexRebuildResult,
  PlatformObjectQueryRequest,
  PlatformObjectQueryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessDecision,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetLineage,
  PlatformObjectSetPolicyDescriptor,
  PlatformObjectSetPolicyResponse,
  PlatformObjectSetPolicySaveRequest,
  PlatformObjectSetQueryResponse,
  PlatformSavedObjectSetDeleteRequest,
  PlatformSavedObjectSetDeleteResponse,
  PlatformSavedObjectSetListResponse,
  PlatformSavedObjectSetRecord
} from "../../core/runtime/platform_runtime_services.js";
import {createHash} from "node:crypto";
import {projectNativeObjectTileFields} from "./spatial/platform_object_tile_projection.js";
import type {
  PlatformObjectSavedSetMembershipAggregationRequest,
  PlatformObjectSavedSetMembershipQueryRequest
} from "../../core/runtime/services/platform_runtime_object_services.js";
import type {
  PlatformObjectAggregationRequest,
  PlatformObjectAggregationResponse,
  PlatformObjectHistoryReadOptions,
  PlatformObjectHistoryResponse,
  PlatformObjectLinkAggregationRequest,
  PlatformObjectLinkAggregationResponse,
  PlatformObjectSetHistoryFrameReadOptions,
  PlatformObjectSetHistoryFrameResponse,
  PlatformObjectSetIndexRebuildPreflightReadOptions,
  PlatformObjectSetIndexRebuildPreflightResponse,
  PlatformObjectStorageKernelMetadata
} from "#shared/objects";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import {
  platformDatasetKernelObjectQueryStorageMetadata as platformObjectQueryStorageMetadata,
  platformDatasetKernelObjectQueryWithActiveView,
  platformDatasetKernelObjectQueryWithKernelRead
} from "#shared/platform-dataset-kernel";
import {
  persistenceNamespace,
  PlatformPersistenceConflictError,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformCacheService } from "../../core/cache/platform_cache.js";
import { requireObjectIndexSecurityPlan } from "./index/platform_object_index_security_plan.js";
import { envValue } from "../../core/runtime/runtime_env.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import { assertSavedObjectSetDerivationChain } from "./sets/platform_object_set_derivation_chain.js";
import { parseOntologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";
import {
  objectSetAccessDecision,
  objectSetListAccessDecision,
  PlatformObjectSetAccessDeniedError
} from "./access/platform_object_set_access.js";
import {
  objectSetPolicyKey,
  objectSetPolicyRegistryResponse,
  objectSetPolicyResponse,
  normalizeObjectSetPolicySaveRequest
} from "./sets/platform_object_set_policies.js";
import {
  boundedSavedObjectSetLimit,
  assertSavedObjectSetDeletionAllowed,
  PlatformSavedObjectSetDeleteError,
  normalizedObjectQueryRequest,
  objectQueryRequestWithAccessScope,
  objectSetQueryFromObjectQueryResponse,
  objectSetLineageVersion,
  savedObjectSetListResponse,
  savedObjectSetPolicyIds,
  savedObjectSetRecordForPage,
  savedObjectSetDeleteResponse,
  savedObjectSetDataScope
} from "./sets/platform_object_saved_sets.js";
import type { PlatformSavedObjectSetPage } from "./sets/platform_object_saved_sets.js";
import {
  objectRecordVisibleForRequest,
  parseObjectSqlQuery,
  platformObjectQueryKernelReadModel
} from "./query/platform_object_query.js";
import type {
  PlatformObjectIndexObjectListOptions,
  PlatformObjectIndexSavedSetMembershipExpression,
  PlatformObjectIndexPersistence,
  PlatformObjectIndexSecurityPlan,
  PlatformObjectIndexSnapshot,
  PlatformObjectLinkRecord,
  PlatformObjectSetIndexRecord,
  PlatformObjectSetPolicyCursor,
  PlatformSavedObjectSetCursor
} from "./index/platform_object_index_persistence.js";

import {
  platformObjectSetQueryMembershipVersion
} from "./sets/platform_object_set_membership_version.js";
import {
  canonicalObjectIndexRecordPages,
  canonicalObjectIndexRecords,
  indexedObjectQueryOptions,
  isObjectSqlQuery,
  objectIdsPageLimit,
  objectIndexSpatialCacheTtlSeconds,
  objectIndexTenantScope,
  objectPersistenceNamespace,
  objectRecordKey,
  queryResponseLimit,
  savedObjectSetRecordPreviewLimit
} from "./index/platform_object_index_helpers.js";
import {
  aggregateIndexedObjectLinks,
  traverseIndexedObjectLinks
} from "./index/platform_object_link_index.js";
import { readDerivedSavedObjectSetPage } from "./index/platform_object_index_derived_saved_set.js";
import { readObjectIndexRebuildPreflight } from "./index/platform_object_index_rebuild_preflight_reader.js";
import { PlatformObjectIndexRebuilder } from "./index/platform_object_index_rebuild.js";
import { readObjectIndexDatasetKernelSnapshot } from "./index/platform_object_index_dataset_kernel_read.js";
import { PlatformObjectIndexHistoryReader } from "./index/platform_object_index_history.js";
import {
  PlatformObjectTileError
} from "./spatial/platform_object_tiles.js";
import {readNativeObjectTileProvider,readNativeObjectTile,readNativeObjectTileSnapshotWitness} from "./spatial/platform_object_tile_read.js";
import type {
  PlatformObjectReadExecutionOptions,
  PlatformObjectSourceReadMode
} from "../../core/runtime/services/platform_runtime_object_services.js";
import type {
  PlatformMapObjectTileProviderResponse,
  PlatformMapObjectTileReadRequest,
  PlatformMapObjectTileReadResult,
  PlatformMapExistingObjectTileProviderRequest
} from "#shared/map-object-tiles";


const OBJECTS_AREA = "objects";
const SAVED_OBJECT_SET_RECORD_PREVIEW_LIMIT = 100;

export type PlatformObjectProviderRegistrySnapshot = (scope?: PlatformObjectProviderRegistryScope) => PlatformObjectProviderRegistryResponse | undefined;

export class PlatformObjectIndex {
  constructor(
    private readonly getSourceRecords: (
      access?: PlatformObjectSetAccessRequest,
      mode?: PlatformObjectSourceReadMode
    ) => PlatformObjectRecord[] | Promise<PlatformObjectRecord[]>,
    private readonly storage: PlatformStorageOptions,
    private readonly persistence: PlatformPersistenceService,
    private readonly getProviderRegistry: PlatformObjectProviderRegistrySnapshot = () => undefined,
    private readonly defaultTenantScope: PlatformTenantScope = {},
    private readonly cache?: PlatformCacheService,
    private readonly getSourceRecordPages?: (
      access?: PlatformObjectSetAccessRequest,
      mode?: PlatformObjectSourceReadMode
    ) => AsyncIterable<readonly PlatformObjectRecord[]>
  ) {}

  private async canonicalSourceRecords(
    access?: PlatformObjectSetAccessRequest,
    mode?: PlatformObjectSourceReadMode
  ): Promise<PlatformObjectRecord[]> {
    return this.getSourceRecordPages
      ? canonicalObjectIndexRecordPages(this.getSourceRecordPages(access, mode))
      : canonicalObjectIndexRecords(await this.getSourceRecords(access, mode));
  }

  private persistenceStore(): PlatformObjectIndexPersistence {
    if (!this.persistence.objectIndex) {
      throw new Error("PostgreSQL dedicated object index persistence is required");
    }
    return this.persistence.objectIndex;
  }

  supportsObjectSecurityPushdown(): boolean {
    return this.persistenceStore().supportsObjectSecurityPushdown === true;
  }

  async records(access?: PlatformObjectSetAccessRequest): Promise<PlatformObjectRecord[]> {
    // Source reads must remain side-effect free. Object Index publication is a
    // durable materialization job bound to an ontology version; rebuilding here
    // creates a thundering herd and lets request traffic compete with the worker.
    return this.canonicalSourceRecords(access);
  }

  async rebuild(
    access?: PlatformObjectSetAccessRequest,
    options: PlatformObjectIndexRebuildOptions = {}
  ): Promise<PlatformObjectIndexRebuildResult> {
    return this.objectIndexRebuilder().rebuild(access, options);
  }

  async rebuildProject(
    options: PlatformObjectIndexProjectRebuildOptions,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectIndexRebuildResult> {
    return this.objectIndexRebuilder().rebuildProject(options, access);
  }

  private objectIndexRebuilder(): PlatformObjectIndexRebuilder {
    return new PlatformObjectIndexRebuilder(
      this.storage,
      this.persistence,
      () => this.persistenceStore(),
      (access) => this.canonicalSourceRecords(access, "complete"),
      (access) => this.getProviderRegistry(access),
      (access) => this.tenantScope(access)
    );
  }

  async compact(options: PlatformObjectIndexCompactionOptions = {}): Promise<PlatformObjectIndexCompactionResult> {
    const generatedAt = new Date().toISOString();
    const { namespace = objectPersistenceNamespace(this.storage), ...compactionOptions } = options;
    const tenant = this.tenantScope(compactionOptions);
    const compaction = await this.persistenceStore().compactSnapshots?.(namespace, {
      ...compactionOptions,
      ...tenant
    });
    if (!compaction) {
      throw new Error("object index persistence does not expose snapshot compaction");
    }
    return {
      ok: true,
      kind: "platform_object_index_compaction",
      generatedAt,
      ...(compaction.latestSnapshotId ? { latestSnapshotId: compaction.latestSnapshotId } : {}),
      retainedSnapshots: compaction.retainedSnapshots,
      staleSnapshotIds: compaction.staleSnapshotIds,
      deferredSnapshotIds: compaction.deferredSnapshotIds ?? [],
      stalePrimitiveTransactionIds: compaction.stalePrimitiveTransactionIds,
      deferredPrimitiveTransactionIds: compaction.deferredPrimitiveTransactionIds ?? [],
      snapshotRowsDeleted: compaction.snapshotRowsDeleted,
      objectRowsDeleted: compaction.objectRowsDeleted,
      linkRowsDeleted: compaction.linkRowsDeleted,
      providerRowsDeleted: compaction.providerRowsDeleted,
      primitiveRowsDeleted: compaction.primitiveRowsDeleted,
      referenceRowsWritten: compaction.referenceRowsWritten ?? 0,
      providerReferenceRowsWritten: compaction.providerReferenceRowsWritten ?? 0,
      linkReferenceRowsWritten: compaction.linkReferenceRowsWritten ?? 0,
      linkEndpointReferenceRowsWritten: compaction.linkEndpointReferenceRowsWritten ?? 0,
      storageSegmentsRetained: compaction.storageSegmentsRetained ?? 0,
      storageSegmentGcPending: compaction.storageSegmentGcPending === true,
      deltaSquashDeferred: compaction.deltaSquashDeferred === true,
      checkpointPending: compaction.checkpointPending === true,
      mutationRowLimit: compaction.mutationRowLimit ?? 0,
      committedTransactions: compaction.committedTransactions ?? 0,
      transactionStatementTimeoutMs: compaction.transactionStatementTimeoutMs ?? 0
    };
  }

  async queryIndexedObjects(
    request: PlatformObjectQueryRequest,
    access?: PlatformObjectSetAccessRequest,
    maximumResponseRecords?: number,
    security?: PlatformObjectIndexObjectListOptions["security"]
  ): Promise<PlatformObjectQueryResponse | null> {
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const snapshot = await this.latestUsableSnapshot(namespace, tenant);
      if (!snapshot) return null;
      const scopedRequest = objectQueryRequestWithAccessScope(request, access);
      if (isObjectSqlQuery(request.query)) {
        return await this.queryIndexedObjectSql(namespace, tenant, snapshot, scopedRequest, maximumResponseRecords, security);
      }
      const result = await this.persistenceStore().queryObjects(
        namespace,
        indexedObjectQueryOptions(
          scopedRequest,
          queryResponseLimit(scopedRequest, maximumResponseRecords),
          scopedRequest.cursor,
          tenant,
          security,
          snapshot.snapshotId
        )
      );
      const generatedAt = new Date().toISOString();
      const kernel = platformObjectQueryKernelReadModel(result.records, generatedAt);
      const datasetKernelRead = await readObjectIndexDatasetKernelSnapshot(this.persistence, namespace, snapshot.snapshotId, tenant);
      const response: PlatformObjectQueryResponse = {
        ok: true,
        kind: "object_query",
        generatedAt,
        objectTypeId: scopedRequest.objectTypeId,
        query: scopedRequest.query,
        queryMode: "search",
        total: result.total,
        ...(result.totalMode ? { totalMode: result.hasMore === false ? "exact" : result.totalMode } : {}),
        ...(scopedRequest.cursor ? { cursor: scopedRequest.cursor } : {}),
        items: result.records,
        page: { limit: queryResponseLimit(scopedRequest, maximumResponseRecords), nextCursor: result.nextCursor ?? null },
        ...(kernel ? { kernel } : {}),
        storage: platformObjectQueryStorageMetadata({
          source: "object_index_projection",
          generatedAt,
          snapshotId: snapshot.snapshotId
        })
      };
      return platformDatasetKernelObjectQueryWithKernelRead(
        platformDatasetKernelObjectQueryWithActiveView(response, datasetKernelRead.activeView),
        datasetKernelRead.kernelRead
      );
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Query indexed objects");
      return null;
    }
  }

  private async queryIndexedObjectSql(
    namespace: string,
    tenant: PlatformTenantScope,
    snapshot: PlatformObjectIndexSnapshot,
    request: PlatformObjectQueryRequest,
    maximumResponseRecords?: number,
    security?: PlatformObjectIndexObjectListOptions["security"]
  ): Promise<PlatformObjectQueryResponse | null> {
    const store = this.persistenceStore();
    if (!store.queryObjectSql || !request.objectTypeId || !request.projectId || request.cursor) return null;
    const plan = parseObjectSqlQuery(request.query, true);
    if (!plan) return null;
    const limit = queryResponseLimit({
      ...request, limit: plan.limit ?? request.limit
    }, Math.min(maximumResponseRecords ?? 100, 100));
    const result = await store.queryObjectSql(namespace, {
      ...indexedObjectQueryOptions(request, limit, undefined, tenant, security),
      objectTypeId: request.objectTypeId, plan, limit
    });
    if (!result || result.snapshotId !== snapshot.snapshotId) return null;
    const generatedAt = new Date().toISOString();
    return {
      ok: true,
      kind: "object_query",
      generatedAt,
      query: request.query,
      queryMode: "sql",
      objectTypeId: request.objectTypeId,
      items: [],
      columns: result.columns,
      rows: result.rows,
      total: result.total,
      page: { limit, nextCursor: null },
      storage: platformObjectQueryStorageMetadata({
        source: "object_index_projection", generatedAt, snapshotId: snapshot.snapshotId
      })
    };
  }

  async queryIndexedObjectsBySavedSetMembership(
    request: PlatformObjectSavedSetMembershipQueryRequest,
    access?: PlatformObjectSetAccessRequest,
    maximumResponseRecords?: number,
    security?: PlatformObjectIndexObjectListOptions["security"]
  ): Promise<PlatformObjectQueryResponse | null> {
    if (isObjectSqlQuery(request.query.query)) return null;
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const snapshot = await this.latestUsableSnapshot(namespace, tenant);
      if (!snapshot) return null;
      const scopedRequest = objectQueryRequestWithAccessScope(request.query, access);
      const result = await this.persistenceStore().queryObjects(namespace, {
        ...indexedObjectQueryOptions(
          scopedRequest,
          queryResponseLimit(scopedRequest, maximumResponseRecords),
          scopedRequest.cursor,
          tenant,
          security,
          snapshot.snapshotId
        ),
        savedSetMembershipExpression: {
          expression: await this.currentMembershipExpression(request.membership, security, access),
          targetIdentity: request.targetIdentity
        }
      });
      const generatedAt = new Date().toISOString();
      const kernel = platformObjectQueryKernelReadModel(result.records, generatedAt);
      const datasetKernelRead = await readObjectIndexDatasetKernelSnapshot(this.persistence, namespace, snapshot.snapshotId, tenant);
      const response: PlatformObjectQueryResponse = {
        ok: true,
        kind: "object_query",
        generatedAt,
        objectTypeId: scopedRequest.objectTypeId,
        query: scopedRequest.query,
        queryMode: "search",
        total: result.total,
        totalMode: "exact",
        ...(scopedRequest.cursor ? { cursor: scopedRequest.cursor } : {}),
        items: result.records,
        page: { limit: queryResponseLimit(scopedRequest, maximumResponseRecords), nextCursor: result.nextCursor ?? null },
        ...(kernel ? { kernel } : {}),
        storage: platformObjectQueryStorageMetadata({
          source: "object_index_projection",
          generatedAt,
          snapshotId: snapshot.snapshotId
        })
      };
      return platformDatasetKernelObjectQueryWithKernelRead(
        platformDatasetKernelObjectQueryWithActiveView(response, datasetKernelRead.activeView),
        datasetKernelRead.kernelRead
      );
    } catch (error) {
      rethrowConfiguredPersistenceError(
        this.persistence,
        error,
        "Query indexed objects by Saved ObjectSet membership"
      );
      return null;
    }
  }

  async aggregateIndexedObjects(
    request: PlatformObjectAggregationRequest,
    security: PlatformObjectIndexObjectListOptions["security"],
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectAggregationResponse | null> {
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const snapshot = await this.latestUsableSnapshot(namespace, tenant);
      if (!snapshot) return null;
      const scoped = objectQueryRequestWithAccessScope({
        objectTypeId: request.objectTypeId,
        projectId: request.projectId,
        resourceId: request.resourceId,
        resourceType: request.resourceType,
        scope: request.scope
      }, access);
      const result = await this.persistenceStore().aggregateObjects(namespace, {
        ...tenant,
        security,
        objectTypeId: request.objectTypeId,
        ...(request.groupBy ? { groupBy: request.groupBy } : {}),
        ...(request.segmentBy ? { segmentBy: request.segmentBy } : {}),
        metric: request.metric,
        ...(request.query ? { query: request.query } : {}),
        ...(request.filterExpression ? { filterExpression: request.filterExpression } : {}),
        ...(scoped.projectId ? { projectId: scoped.projectId } : {}),
        ...(scoped.resourceId ? { resourceId: scoped.resourceId } : {}),
        ...(scoped.scope ? { scope: scoped.scope } : {}),
        limit: Math.max(0, Math.min(request.limit ?? 20, 10_000))
      });
      const generatedAt = new Date().toISOString();
      return {
        ok: true,
        kind: "object_aggregation",
        generatedAt,
        objectTypeId: request.objectTypeId,
        ...(request.groupBy ? { groupBy: request.groupBy } : {}),
        ...(request.segmentBy ? { segmentBy: request.segmentBy } : {}),
        metric: request.metric,
        totalObjects: result.totalObjects,
        ...("value" in result ? { value: result.value } : {}),
        buckets: result.buckets,
        storage: platformObjectQueryStorageMetadata({
          source: "object_index_projection",
          generatedAt,
          snapshotId: snapshot.snapshotId
        })
      };
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Aggregate indexed objects");
      return null;
    }
  }

  async aggregateIndexedObjectsBySavedSetMembership(
    request: PlatformObjectSavedSetMembershipAggregationRequest,
    security: PlatformObjectIndexObjectListOptions["security"],
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectAggregationResponse | null> {
    const aggregation = request.aggregation;
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const snapshot = await this.latestUsableSnapshot(namespace, tenant);
      if (!snapshot) return null;
      const scoped = objectQueryRequestWithAccessScope({
        objectTypeId: aggregation.objectTypeId,
        projectId: aggregation.projectId,
        resourceId: aggregation.resourceId,
        resourceType: aggregation.resourceType,
        scope: aggregation.scope
      }, access);
      const result = await this.persistenceStore().aggregateObjects(namespace, {
        ...tenant,
        security,
        objectTypeId: aggregation.objectTypeId,
        ...(aggregation.groupBy ? { groupBy: aggregation.groupBy } : {}),
        ...(aggregation.segmentBy ? { segmentBy: aggregation.segmentBy } : {}),
        metric: aggregation.metric,
        ...(aggregation.query ? { query: aggregation.query } : {}),
        ...(aggregation.filterExpression ? { filterExpression: aggregation.filterExpression } : {}),
        ...(scoped.projectId ? { projectId: scoped.projectId } : {}),
        ...(scoped.resourceId ? { resourceId: scoped.resourceId } : {}),
        ...(scoped.scope ? { scope: scoped.scope } : {}),
        limit: Math.max(0, Math.min(aggregation.limit ?? 20, 10_000)),
        savedSetMembershipExpression: {
          expression: await this.currentMembershipExpression(request.membership, security, access),
          targetIdentity: request.targetIdentity,
        }
      });
      const generatedAt = new Date().toISOString();
      return {
        ok: true,
        kind: "object_aggregation",
        generatedAt,
        objectTypeId: aggregation.objectTypeId,
        ...(aggregation.groupBy ? { groupBy: aggregation.groupBy } : {}),
        ...(aggregation.segmentBy ? { segmentBy: aggregation.segmentBy } : {}),
        metric: aggregation.metric,
        totalObjects: result.totalObjects,
        ...("value" in result ? { value: result.value } : {}),
        buckets: result.buckets,
        storage: platformObjectQueryStorageMetadata({
          source: "object_index_projection",
          generatedAt,
          snapshotId: snapshot.snapshotId
        })
      };
    } catch (error) {
      rethrowConfiguredPersistenceError(
        this.persistence,
        error,
        "Aggregate indexed objects by Saved ObjectSet membership"
      );
      return null;
    }
  }

  async queryIndexedObjectSet(
    request: PlatformObjectQueryRequest,
    access?: PlatformObjectSetAccessRequest,
    security?: PlatformObjectIndexObjectListOptions["security"]
  ): Promise<PlatformObjectSetQueryResponse | null> {
    if (isObjectSqlQuery(request.query)) return null;
    const query = await this.queryIndexedObjects(request, access, undefined, security);
    if (!query) return null;
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const scopedRequest = objectQueryRequestWithAccessScope(request, access);
      const expectedSnapshotId = query.storage?.readSurface.snapshotId;
      const members = await this.persistenceStore().queryObjectIds(
        namespace,
        indexedObjectQueryOptions(
          scopedRequest,
          objectIdsPageLimit(scopedRequest),
          scopedRequest.objectIdsCursor,
          tenant,
          security,
          expectedSnapshotId
        )
      );
      const records = scopedRequest.objectTypeId
        && (
          scopedRequest.objectIdsLimit !== undefined
          || scopedRequest.objectIdsCursor !== undefined
        )
        ? await this.persistenceStore().getObjects(
            namespace,
            members.objectIds.map((objectId) => ({
              objectTypeId: scopedRequest.objectTypeId!,
              objectId
            })),
            {
              ...tenant,
              security: requireObjectIndexSecurityPlan(security),
              expectedSnapshotId: members.snapshotId ?? expectedSnapshotId,
            }
          )
        : query.items;
      return {
        ...objectSetQueryFromObjectQueryResponse(query, scopedRequest),
        total: members.total,
        objectIds: members.objectIds,
        objectIdsTotal: members.total,
        ...(members.totalMode ? {
          objectIdsTotalMode: members.hasMore === false && !scopedRequest.objectIdsCursor
            ? "exact"
            : members.totalMode
        } : {}),
        ...(members.hasMore !== undefined ? { objectIdsHasMore: members.hasMore } : {}),
        objectIdsLimit: objectIdsPageLimit(scopedRequest),
        ...(scopedRequest.objectIdsCursor ? { objectIdsCursor: scopedRequest.objectIdsCursor } : {}),
        ...(members.nextCursor ? { nextObjectIdsCursor: members.nextCursor } : {}),
        records
      };
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Query indexed ObjectSet membership");
      return null;
    }
  }

  async getIndexedObject(
    objectTypeId: string,
    objectId: string,
    security: PlatformObjectIndexObjectListOptions["security"],
    access?: PlatformObjectSetAccessRequest,
    scope?: Pick<PlatformObjectQueryRequest, "projectId" | "resourceId" | "resourceType" | "scope">
  ): Promise<PlatformObjectRecord | null | undefined> {
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const snapshot = await this.latestUsableSnapshot(namespace, tenant);
      if (!snapshot) return undefined;
      const record = await this.persistenceStore().getObject(namespace, objectTypeId, objectId, {
        ...tenant,
        security
      });
      return record && objectRecordVisibleForRequest(record, objectQueryRequestWithAccessScope({ objectTypeId, ...scope }, access))
        ? record
        : null;
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Read indexed object");
      return undefined;
    }
  }

  private async recordsForDerivedSavedObjectSet(
    saved: PlatformSavedObjectSetRecord,
    access: PlatformObjectSetAccessRequest | undefined,
    options: Pick<PlatformObjectQueryRequest, "objectIdsLimit" | "objectIdsCursor"> & { expectedSnapshotId?: string },
    snapshotId: string,
    security: PlatformObjectIndexObjectListOptions["security"],
    securityForSourceType?: (objectTypeId: string) => PlatformObjectIndexSecurityPlan
  ): Promise<PlatformSavedObjectSetPage | undefined> {
    const namespace = objectPersistenceNamespace(this.storage);
    const tenant = this.tenantScope(access);
    const read = (expectedSnapshotId: string) => readDerivedSavedObjectSetPage({
      saved,
      access,
      options,
      snapshotId: expectedSnapshotId,
      namespace,
      tenant,
      security,
      securityForSourceType,
      store: this.persistenceStore(),
      listPolicyRecords: () => this.listObjectSetPolicyRecords(access),
      readSavedObjectSet: (source, sourceSecurity) => this.recordsForSavedObjectSet(source, access, {
        objectIdsLimit: 1000,
        expectedSnapshotId,
        security: sourceSecurity
      })
    });
    try {
      return await read(snapshotId);
    } catch (error) {
      if (options.objectIdsCursor || options.expectedSnapshotId || !(error instanceof PlatformPersistenceConflictError)) throw error;
      const latest = await this.latestUsableSnapshot(namespace, tenant);
      if (!latest || latest.snapshotId === snapshotId) throw error;
      return read(latest.snapshotId);
    }
  }

  async objectHistory(
    objectTypeId: string,
    objectId: string,
    options: PlatformObjectHistoryReadOptions,
    security: PlatformObjectIndexObjectListOptions["security"],
    access?: PlatformObjectSetAccessRequest,
    scope?: Pick<PlatformObjectQueryRequest, "projectId" | "resourceId" | "resourceType" | "scope">
  ): Promise<PlatformObjectHistoryResponse | null> {
    return this.objectIndexHistoryReader().objectHistory(objectTypeId, objectId, options, security, access, scope);
  }

  async objectSetHistoryFrame(
    objectSetId: string,
    options: PlatformObjectSetHistoryFrameReadOptions,
    security: PlatformObjectIndexObjectListOptions["security"],
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectSetHistoryFrameResponse | null> {
    return this.objectIndexHistoryReader().objectSetHistoryFrame(objectSetId, options, security, access);
  }

  private objectIndexHistoryReader(): PlatformObjectIndexHistoryReader {
    return new PlatformObjectIndexHistoryReader(
      this.storage,
      this.persistence,
      () => this.persistenceStore(),
      (namespace, tenant) => this.latestUsableSnapshot(namespace, tenant),
      (access) => this.listObjectSetPolicyRecords(access),
      (scope) => this.tenantScope(scope),
      this.cache
    );
  }

  async objectSetIndexRebuildPreflight(
    objectSetId: string,
    options: PlatformObjectSetIndexRebuildPreflightReadOptions,
    security: PlatformObjectIndexObjectListOptions["security"],
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectSetIndexRebuildPreflightResponse | null> {
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      return readObjectIndexRebuildPreflight({
        objectSetId,
        options,
        access,
        namespace,
        tenant,
        security,
        store: this.persistenceStore(),
        listPolicyRecords: () => this.listObjectSetPolicyRecords(access),
        getSourceRecords: (sourceAccess) => Promise.resolve(this.getSourceRecords(sourceAccess, "complete"))
      });
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Preview Object Index rebuild");
      return null;
    }
  }

  async traverseIndexedLinks(
    request: PlatformObjectLinkTraversalRequest,
    security: Pick<
      import("./index/platform_object_index_persistence.js").PlatformObjectIndexLinkAggregationOptions,
      "sourceSecurity" | "linkedSecurity"
    >,
    access?: PlatformObjectSetAccessRequest,
    authorizeRecord?: (record: PlatformObjectRecord) => PlatformObjectRecord | null
  ): Promise<PlatformObjectLinkTraversalResponse | null> {
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const snapshot = await this.latestUsableSnapshot(namespace, tenant);
      if (!snapshot) return null;
      const visibility = objectQueryRequestWithAccessScope({
        objectTypeId: request.objectTypeId,
        projectId: request.projectId,
        resourceId: request.resourceId,
        resourceType: request.resourceType
      }, access);
      return traverseIndexedObjectLinks({
        store: this.persistenceStore(),
        namespace,
        tenant,
        request,
        visibility,
        sourceSecurity: security.sourceSecurity,
        linkedSecurity: security.linkedSecurity,
        authorizeRecord
      });
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Traverse indexed object links");
      return null;
    }
  }

  async aggregateIndexedLinks(
    request: PlatformObjectLinkAggregationRequest,
    security: Pick<
      import("./index/platform_object_index_persistence.js").PlatformObjectIndexLinkAggregationOptions,
      "sourceSecurity" | "linkedSecurity"
    >,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectLinkAggregationResponse | null> {
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      if (!await this.latestUsableSnapshot(namespace, tenant)) return null;
      return aggregateIndexedObjectLinks({
        store: this.persistenceStore(),
        namespace,
        tenant,
        request,
        security
      });
    } catch (error) {
      rethrowConfiguredPersistenceError(
        this.persistence,
        error,
        "Aggregate indexed object links"
      );
      return null;
    }
  }

  async upsertObjectSet(
    request: PlatformObjectQueryRequest,
    response: PlatformObjectSetQueryResponse,
    options: {
      indexedMembership?: boolean;
      security?: PlatformObjectIndexObjectListOptions["security"];
    } = {},
    access?: PlatformObjectSetAccessRequest
  ): Promise<void> {
    try {
      const payload: PlatformObjectSetIndexRecord = {
        objectSetId: response.objectSetId,
        request: normalizedObjectQueryRequest(request),
        generatedAt: response.generatedAt,
        objectTypeId: response.objectTypeId,
        query: response.query,
        total: response.total,
        objectIds: response.objectIds,
        ...(response.objectIdsTotal !== undefined ? { objectIdsTotal: response.objectIdsTotal } : {}),
        ...(response.objectIdsTotalMode ? { objectIdsTotalMode: response.objectIdsTotalMode } : {}),
        ...(response.objectIdsHasMore !== undefined ? { objectIdsHasMore: response.objectIdsHasMore } : {}),
        ...(response.objectIdsLimit !== undefined ? { objectIdsLimit: response.objectIdsLimit } : {}),
        ...(response.objectIdsCursor ? { objectIdsCursor: response.objectIdsCursor } : {}),
        ...(response.nextObjectIdsCursor ? { nextObjectIdsCursor: response.nextObjectIdsCursor } : {}),
        ...(response.lineage ? { lineage: response.lineage, lineageVersion: objectSetLineageVersion(response.lineage) } : {})
      };
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const operations: PlatformPersistenceWriteOperation[] = [{
        kind: "object-set.upsert",
        namespace,
        ...tenant,
        objectSet: payload
      }];
      if (options.indexedMembership && !isObjectSqlQuery(request.query)) {
        operations.push({
          kind: "object-set-members.replace-from-query",
          namespace,
          ...tenant,
          collectionKind: "object_set",
          objectSetId: response.objectSetId,
          query: indexedObjectQueryOptions(request, undefined, undefined, tenant, options.security)
        });
      }
      operations.push({
        kind: "event.append",
        event: {
          namespace,
          ...tenant,
          area: OBJECTS_AREA,
          eventType: "objects.object_set.materialized",
          recordId: response.objectSetId,
          payload: {
            at: new Date().toISOString(),
            objectSetId: response.objectSetId,
            total: response.total,
            objectTypeId: response.objectTypeId,
            query: response.query,
            lineageVersion: response.lineage ? objectSetLineageVersion(response.lineage) : undefined
          }
        }
      });
      await this.persistence.writeBatch(operations);
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Persist ObjectSet metadata");
      // ObjectSet metadata is an index over source-materialized records; source records remain authoritative.
    }
  }

  async objectTileProvider(
    objectSetId: string,
    bindingIds: string[],
    access?: PlatformObjectSetAccessRequest,
    expectedSecurityContextDigest?: string,
    security?: PlatformObjectIndexObjectListOptions["security"]
  ): Promise<PlatformMapObjectTileProviderResponse> {
    const result=await readNativeObjectTileProvider({store:this.persistenceStore(),namespace:objectPersistenceNamespace(this.storage),tenant:this.tenantScope(access),
      registry:()=>this.getProviderRegistry(access),securityDigest:()=>expectedSecurityContextDigest,security:()=>security},{objectSetId,bindingIds},access);
    if(!result)throw new PlatformObjectTileError("Materialized ObjectSet or its current authorization is unavailable",404);
    return result;
  }

  async readExistingObjectTileProvider(request:PlatformMapExistingObjectTileProviderRequest,access:PlatformObjectSetAccessRequest|undefined,
    securityDigest:(objectTypeId:string)=>string|undefined,security:(objectTypeId:string)=>PlatformObjectIndexObjectListOptions["security"],options?:PlatformObjectReadExecutionOptions) {
    if(typeof request.objectSetGeneratedAt!=="string"||!request.objectSetGeneratedAt.trim())throw new PlatformObjectTileError("An exact existing ObjectSet snapshot version is required",400);
    return readNativeObjectTileProvider({store:this.persistenceStore(),namespace:objectPersistenceNamespace(this.storage),tenant:this.tenantScope(access),
      registry:()=>this.getProviderRegistry(access),securityDigest,security},request,access,options);
  }

  async readExistingObjectTileSnapshotWitness(request:PlatformMapExistingObjectTileProviderRequest,access:PlatformObjectSetAccessRequest|undefined,
    securityDigest:(objectTypeId:string)=>string|undefined,security:(objectTypeId:string)=>PlatformObjectIndexObjectListOptions["security"],options:PlatformObjectReadExecutionOptions={}) {
    const store=this.persistenceStore(),namespace=objectPersistenceNamespace(this.storage),tenant=this.tenantScope(access);
    const selected=await readNativeObjectTileSnapshotWitness({store,namespace,tenant,
      registry:()=>this.getProviderRegistry(access),securityDigest},request,access,options);
    if(!selected)return null;
    const prove=async()=>{
      await selected.revalidate();
      // Re-run the original native read selection, never the materialization/write path.
      const current=await this.queryIndexedObjectSet({...selected.query},access,security(selected.objectTypeId));
      if(!current||JSON.stringify(current.lineage)!==JSON.stringify(selected.lineage))
        throw new PlatformObjectTileError("Native tile source lineage changed",409);
      const persisted:string[]=[],live:string[]=[];
      let cursor:string|undefined;const seen=new Set<string>();
      do {
        options.signal?.throwIfAborted();await options.authorize?.();
        const page=await store.queryObjectSetMembers(namespace,"object_set",selected.objectSetId,{...tenant,limit:1000,...(cursor?{cursor}:{})});
        if(page.members.some(member=>member.objectTypeId!==selected.objectTypeId))throw new PlatformObjectTileError("Native tile membership is incomplete",409);
        persisted.push(...page.members.map(member=>member.objectId));
        const next=page.nextCursor;if(page.hasMore&&!next||next&&seen.has(next))throw new PlatformObjectTileError("Native tile membership cursor is incomplete",409);
        if(next)seen.add(next);cursor=next;
      }while(cursor);
      cursor=undefined;seen.clear();
      do {
        options.signal?.throwIfAborted();await options.authorize?.();
        const page=await store.queryObjectIds(namespace,indexedObjectQueryOptions({...selected.query},1000,cursor,tenant,security(selected.objectTypeId)));
        live.push(...page.objectIds);
        const next=page.nextCursor;if(page.hasMore&&!next||next&&seen.has(next))throw new PlatformObjectTileError("Current native tile selection cursor is incomplete",409);
        if(next)seen.add(next);cursor=next;
      }while(cursor);
      persisted.sort();live.sort();
      if((selected.totalMode==="exact"?persisted.length!==selected.total:persisted.length<selected.total)||live.length!==persisted.length||new Set(persisted).size!==persisted.length||new Set(live).size!==live.length||persisted.some((id,index)=>id!==live[index]))
        throw new PlatformObjectTileError("Native tile membership differs from its current source query",409);
      // Martin selects the historical index frame at generatedAt, not the latest
      // frame. Prove the actual historical payload is the current native view.
      const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==="object"
        ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>[key,canonical(item)])):value;
      const payload=(record:PlatformObjectRecord)=>JSON.stringify(canonical({objectTypeId:record.objectTypeId,objectId:record.objectId,
        properties:record.properties,displayName:record.displayName,spatial:record.spatial}));
      const bindingContract=(spatial:PlatformObjectRecord["spatial"])=>JSON.stringify(canonical(request.bindingIds.map(id=>{
        const point=spatial?.pointBindings?.find(binding=>binding.bindingId===id.trim()),shape=spatial?.shapeBindings?.find(binding=>binding.bindingId===id.trim());
        if(Boolean(point)===Boolean(shape))throw new PlatformObjectTileError("Native tile geometry binding is missing or ambiguous",409);
        const reference=(point??shape)!.spatialReference;
        return point?{kind:"point",id:id.trim(),longitude:point.longitudePropertyId,latitude:point.latitudePropertyId,srid:reference?.srid??4326,axisOrder:reference?.axisOrder??"longitude_latitude"}
          :{kind:"shape",id:id.trim(),property:shape!.propertyId,srid:reference?.srid??4326,axisOrder:reference?.axisOrder??"longitude_latitude"};
      })));
      let frameId:string|undefined;
      for(let offset=0;offset<persisted.length;offset+=1000){
        options.signal?.throwIfAborted();await options.authorize?.();
        const refs=persisted.slice(offset,offset+1000).map(objectId=>({objectTypeId:selected.objectTypeId,objectId}));
        const plan=requireObjectIndexSecurityPlan(security(selected.objectTypeId));
        const type=plan.kind==="object_security"?plan.objectTypes.find(type=>type.id===selected.objectTypeId):undefined;
        if(!type)throw new PlatformObjectTileError("Native tile published geometry authority is unavailable",403);
        const expectedBinding=bindingContract(type.spatial);
        const historical=await store.readObjectFrame(namespace,refs,selected.generatedAt,{...tenant,security:plan});
        if(!historical.snapshot||frameId&&historical.snapshot.snapshotId!==frameId||historical.records.length!==refs.length||new Set(historical.records.map(record=>record.objectId)).size!==refs.length)
          throw new PlatformObjectTileError("Native historical tile frame is incomplete or changed",409);
        frameId=historical.snapshot.snapshotId;
        if(historical.records.some(record=>bindingContract(record.spatial)!==expectedBinding))
          throw new PlatformObjectTileError("Historical tile geometry differs from its current published binding",409);
        if(historical.records.some(record=>record.displayName!==undefined&&record.displayName!==record.objectId
          &&record.displayName!==String(record.properties[type.displayField]??record.objectId)))
          throw new PlatformObjectTileError("Historical tile display label differs from its current published field",409);
        const latest=await store.getObjects(namespace,refs,{...tenant,security:plan});
        const currentById=new Map(latest.map(record=>[record.objectId,payload(record)]));
        if(latest.length!==refs.length||currentById.size!==refs.length||historical.records.some(record=>currentById.get(record.objectId)!==payload(record)))
          throw new PlatformObjectTileError("Historical tile payload differs from the current native source view",409);
      }
      await selected.revalidate();
      return {sha256:createHash("sha256").update(JSON.stringify(persisted)).digest("hex"),total:persisted.length};
    };
    const membership=await prove();
    return Object.freeze({...selected,membershipSha256:membership.sha256,membershipTotal:membership.total,revalidate:async()=>{
      const current=await prove();if(current.sha256!==membership.sha256||current.total!==membership.total)throw new PlatformObjectTileError("Native tile membership changed during delivery",409);
    }});
  }

  async objectTile(
    request: PlatformMapObjectTileReadRequest,
    access?: PlatformObjectSetAccessRequest,
    expectedSecurityContextDigest?: (objectTypeId: string) => string | undefined,
    options?:PlatformObjectReadExecutionOptions,
    security?:(objectTypeId:string)=>PlatformObjectIndexObjectListOptions["security"],
    binaryHiddenFields?:(objectTypeId:string)=>ReadonlySet<string>
  ): Promise<PlatformMapObjectTileReadResult | null> {
    let witness:Awaited<ReturnType<PlatformObjectIndex["readExistingObjectTileSnapshotWitness"]>>|undefined;
    return readNativeObjectTile({store:this.persistenceStore(),namespace:objectPersistenceNamespace(this.storage),tenant:this.tenantScope(access),
      registry:()=>this.getProviderRegistry(access),securityDigest:id=>expectedSecurityContextDigest?.(id),authorizeBinarySnapshot:async record=>{
        if(!security||!binaryHiddenFields)throw new PlatformObjectTileError("Native binary tiles require current field and row authorization",503);
        binaryHiddenFields(record.objectTypeId!);
        if(witness===undefined)witness=await this.readExistingObjectTileSnapshotWitness({...request,objectSetGeneratedAt:record.generatedAt},access,id=>expectedSecurityContextDigest?.(id),security,options);
        else if(witness)await witness.revalidate();
        if(!witness)throw new PlatformObjectTileError("Native tile original snapshot authority changed",409);
        binaryHiddenFields(record.objectTypeId!);
      },projectBinarySnapshot:async(content,record)=>{
        if(!binaryHiddenFields)throw new PlatformObjectTileError("Native tile field authorization is unavailable",503);
        return projectNativeObjectTileFields(content,binaryHiddenFields(record.objectTypeId!));
      }},request,access,options);
  }

  async upsertSavedObjectSet(
    record: PlatformSavedObjectSetRecord,
    decision?: PlatformObjectSetAccessDecision,
    options: {
      indexedMembershipQuery?: PlatformObjectQueryRequest;
      security?: PlatformObjectIndexObjectListOptions["security"];
    } = {},
    access?: PlatformObjectSetAccessRequest
  ): Promise<void> {
    try {
      const operations = this.savedObjectSetUpsertOperations(record, decision, options, access);
      await this.persistence.writeBatch(operations);
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Persist saved ObjectSet");
      // Saved ObjectSets are control-plane metadata; query behavior remains available without persistence.
    }
  }

  savedObjectSetUpsertOperations(
    record: PlatformSavedObjectSetRecord,
    decision?: PlatformObjectSetAccessDecision,
    options: { indexedMembershipQuery?: PlatformObjectQueryRequest; security?: PlatformObjectIndexObjectListOptions["security"] } = {},
    access?: PlatformObjectSetAccessRequest
  ): PlatformPersistenceWriteOperation[] {
    const namespace = objectPersistenceNamespace(this.storage);
    const tenant = this.tenantScope(access);
    const operations: PlatformPersistenceWriteOperation[] = [{
      kind: "saved-object-set.upsert",
      namespace,
      ...tenant,
      objectSet: record
    }];
    if (options.indexedMembershipQuery) {
      if (isObjectSqlQuery(options.indexedMembershipQuery.query)) {
        throw new Error("Atomic Saved ObjectSet materialization does not support SQL queries.");
      }
      operations.push({
        kind: "object-set-members.replace-from-query",
        namespace,
        ...tenant,
        collectionKind: "saved_object_set",
        objectSetId: record.objectSetId,
        query: indexedObjectQueryOptions(
          options.indexedMembershipQuery,
          undefined,
          undefined,
          tenant,
          options.security
        )
      });
    }
    operations.push({
      kind: "event.append",
      event: {
        namespace,
        ...tenant,
        area: OBJECTS_AREA,
        eventType: "objects.object_set.saved",
        recordId: record.objectSetId,
        payload: {
          at: record.updatedAt,
          objectSetId: record.objectSetId,
          sourceObjectSetId: record.sourceObjectSetId,
          total: record.total,
          objectTypeId: record.objectTypeId,
          owner: record.owner,
          securityPolicyId: record.securityPolicyId,
          lineageVersion: record.lineageVersion,
          sourceInstanceIds: record.lineage?.sourceInstanceIds ?? [],
          syncSnapshotIds: record.lineage?.syncSnapshotIds ?? [],
          accessMode: decision?.mode,
          principal: decision?.principal
        }
      }
    });
    return operations;
  }

  async upsertObjectSetPolicy(
    request: PlatformObjectSetPolicySaveRequest,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectSetPolicyResponse> {
    const existing = await this.getObjectSetPolicyRecord(request.policyId, access);
    const policy = normalizeObjectSetPolicySaveRequest(request, existing ?? undefined);
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      await this.persistence.writeBatch([
        {
          kind: "object-set-policy.upsert",
          namespace,
          ...tenant,
          expectedUpdatedAt: request.expectedUpdatedAt,
          policy
        },
        {
          kind: "event.append",
          event: {
            namespace,
            ...tenant,
            area: OBJECTS_AREA,
            eventType: "objects.object_set.policy.saved",
            recordId: objectSetPolicyKey(policy.policyId),
            payload: {
              at: policy.updatedAt ?? new Date().toISOString(),
              policyId: policy.policyId,
              change: existing ? "updated" : "created",
              status: policy.status,
              modes: policy.modes,
              public: policy.public,
              groupIds: policy.groupIds ?? [],
              permissions: policy.permissions ?? [],
              ...(existing ? {
                previous: {
                  status: existing.status,
                  modes: existing.modes,
                  public: existing.public,
                  groupIds: existing.groupIds ?? [],
                  permissions: existing.permissions ?? [],
                  updatedBy: existing.updatedBy
                }
              } : {}),
              updatedBy: policy.updatedBy
            }
          }
        }
      ]);
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Persist saved ObjectSet policy");
    }
    return objectSetPolicyResponse(policy);
  }

  async listSavedObjectSets(
    limit: number,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformSavedObjectSetListResponse> {
    try {
      const policies = await this.listObjectSetPolicyRecords(access);
      const tenant = this.tenantScope(access);
      const store = this.persistenceStore();
      const namespace = objectPersistenceNamespace(this.storage);
      const candidates = (await store.listSavedObjectSets(
        namespace,
        boundedSavedObjectSetLimit(limit),
        tenant
      ))
        .filter((record) => objectSetAccessDecision(record, access, "read", policies).ok);
      const sourceChains = new Map<string, Promise<PlatformSavedObjectSetRecord[]>>();
      const checked = await mapWithConcurrency(candidates, 4, async (record) => {
        if (!record.derivation) return record;
        const sourceId = record.derivation.sourceObjectSetId;
        let chain = sourceChains.get(sourceId);
        if (!chain) {
          chain = store.getSavedObjectSetSourceChain(namespace, sourceId, tenant);
          sourceChains.set(sourceId, chain);
        }
        const sources = await chain;
        try {
          assertSavedObjectSetDerivationChain(record, sources);
        } catch (error) {
          if (error instanceof PlatformPersistenceConflictError) return null;
          throw error;
        }
        return sources.every(source => objectSetAccessDecision(source, access, "read", policies).ok) ? record : null;
      });
      return savedObjectSetListResponse(checked.filter((record): record is PlatformSavedObjectSetRecord => record !== null), objectSetListAccessDecision(access));
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "List saved ObjectSets");
      return savedObjectSetListResponse([], objectSetListAccessDecision(access));
    }
  }

  async getSavedObjectSet(
    objectSetId: string,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformSavedObjectSetRecord | null> {
    try {
      return await this.persistenceStore().getSavedObjectSet(objectPersistenceNamespace(this.storage), objectSetId, this.tenantScope(access));
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Read saved ObjectSet");
      return null;
    }
  }

  async deleteSavedObjectSet(
    objectSetId: string,
    request: PlatformSavedObjectSetDeleteRequest,
    access: PlatformObjectSetAccessRequest | undefined,
    readSecurity: (saved: PlatformSavedObjectSetRecord) => {
      security: PlatformObjectIndexSecurityPlan;
      securityForSourceType?: (objectTypeId: string) => PlatformObjectIndexSecurityPlan;
    }
  ): Promise<PlatformSavedObjectSetDeleteResponse | null> {
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const store = this.persistenceStore();
      const saved = await store.getSavedObjectSet(namespace, objectSetId, tenant);
      if (!saved) return null;
      const decision = objectSetAccessDecision(saved, access, "write", await this.listObjectSetPolicyRecords(access));
      if (!decision.ok) throw new PlatformObjectSetAccessDeniedError(decision);
      const snapshot = await store.getLatestSnapshot(namespace, tenant);
      const usableSnapshot = await this.latestUsableSnapshot(namespace, tenant, snapshot);
      const currentPage = usableSnapshot
        ? await this.recordsForSavedObjectSet(saved, access, {
            ...readSecurity(saved),
            objectIdsLimit: 1,
            expectedSnapshotId: usableSnapshot.snapshotId
          })
        : undefined;
      const effectiveSaved = currentPage ? savedObjectSetRecordForPage(saved, currentPage) : saved;
      assertSavedObjectSetDeletionAllowed(effectiveSaved, request);
      const deletedAt = new Date().toISOString();
      await this.persistence.writeBatch([
        {
          kind: "saved-object-set.delete",
          namespace,
          ...tenant,
          objectSetId,
          expectedMembershipVersion: saved.membershipVersion,
          expectedRecord: saved,
          expectedSourceRecords: currentPage?.sourceObjectSets,
          expectedIndexSnapshotId: snapshot?.snapshotId ?? null
        },
        {
          kind: "event.append",
          event: {
            namespace,
            ...tenant,
            area: OBJECTS_AREA,
            eventType: "objects.object_set.deleted",
            recordId: objectSetId,
            payload: {
              at: deletedAt,
              objectSetId,
              membershipVersion: effectiveSaved.membershipVersion,
              total: effectiveSaved.total,
              principal: decision.principal
            }
          }
        }
      ]);
      return savedObjectSetDeleteResponse(effectiveSaved, deletedAt);
    } catch (error) {
      if (error instanceof PlatformSavedObjectSetDeleteError || error instanceof PlatformObjectSetAccessDeniedError) {
        throw error;
      }
      rethrowConfiguredPersistenceError(this.persistence, error, "Delete saved ObjectSet");
      throw error;
    }
  }

  private async currentMembershipExpression(
    expression: PlatformObjectIndexSavedSetMembershipExpression,
    security: PlatformObjectIndexObjectListOptions["security"] | undefined,
    access?: PlatformObjectSetAccessRequest,
  ): Promise<PlatformObjectIndexSavedSetMembershipExpression> {
    if (expression.kind === "empty") return expression;
    if (expression.kind === "scope") {
      const saved = await this.getSavedObjectSet(expression.scope.sourceObjectSetId, access);
      if (!saved || saved.derivation) throw new Error("Current membership requires a saved query ObjectSet.");
      const query = indexedObjectQueryOptions(objectQueryRequestWithAccessScope(saved.query, access),
        1, undefined, this.tenantScope(access), security);
      return { kind: "scope", scope: { ...expression.scope, currentSourceQuery: query } };
    }
    if (expression.kind === "difference") return { kind: "difference",
      base: await this.currentMembershipExpression(expression.base, security, access),
      subtract: await this.currentMembershipExpression(expression.subtract, security, access),
    };
    return { kind: expression.kind, operands: await Promise.all(expression.operands.map(
      operand => this.currentMembershipExpression(operand, security, access),
    )) };
  }

  async recordsForSavedObjectSet(
    saved: PlatformSavedObjectSetRecord,
    access?: PlatformObjectSetAccessRequest,
    options: Pick<PlatformObjectQueryRequest, "objectIdsLimit" | "objectIdsCursor"> & {
      expectedSnapshotId?: string;
      securityForSourceType?: (objectTypeId: string) => PlatformObjectIndexSecurityPlan;
      /** Server-owned row-security plan. Public Saved ObjectSet read options never populate this field. */
      security?: PlatformObjectIndexObjectListOptions["security"];
    } = {}
  ): Promise<PlatformSavedObjectSetPage | undefined> {
    const objectTypeId = saved.objectTypeId ?? saved.query.objectTypeId;
    if (!objectTypeId && saved.derivation) return undefined;
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const store = this.persistenceStore();
      const tenant = this.tenantScope(access);
      const snapshotId = options.expectedSnapshotId ?? (await this.latestUsableSnapshot(namespace, tenant))?.snapshotId;
      if (!snapshotId) return undefined;
      if (saved.derivation) {
        return await this.recordsForDerivedSavedObjectSet(
          saved,
          access,
          options,
          snapshotId,
          requireObjectIndexSecurityPlan(options.security),
          options.securityForSourceType
        );
      }
      // A Saved ObjectSet stores a governed query, not a permanently frozen UI
      // result page. Resolve its current membership against the immutable active
      // Object Index snapshot. Persisted member rows remain available to the
      // historical frame reader and are never rewritten by this current read.
      const currentQuery = indexedObjectQueryOptions(
        saved.query,
        savedObjectSetRecordPreviewLimit(options),
        options.objectIdsCursor,
        tenant,
        options.security
      );
      const pinnedQuery = { ...currentQuery, expectedSnapshotId: snapshotId };
      if (!objectTypeId) {
        const page = await store.queryObjects(namespace, pinnedQuery);
        return {
          objectIds: page.records.map(record => record.objectId),
          records: page.records,
          total: page.total,
          totalMode: page.hasMore === false && !options.objectIdsCursor ? "exact" : page.totalMode,
          membershipVersion: platformObjectSetQueryMembershipVersion({ snapshotId, query: currentQuery }),
          hasMore: page.hasMore,
          limit: savedObjectSetRecordPreviewLimit(options),
          ...(options.objectIdsCursor ? { cursor: options.objectIdsCursor } : {}),
          ...(page.nextCursor ? { nextCursor: page.nextCursor } : {})
        };
      }
      const memberPage = await store.queryObjectIds(namespace, pinnedQuery);
      const refs = memberPage.objectIds
        .map((objectId) => ({ objectTypeId, objectId }));
      const records = await store.getObjects(namespace, refs, {
        ...tenant,
        security: requireObjectIndexSecurityPlan(options.security),
        expectedSnapshotId: snapshotId,
      });
      // A saved ObjectSet is an authorized, project-scoped membership artifact and may
      // intentionally compose objects produced by another resource in the same project
      // (for example, a Workshop consuming objects indexed by a data pipeline). Requiring
      // the producer resource id to equal the ObjectSet resource id drops every legitimate
      // cross-resource member after the ObjectSet access decision has already succeeded.
      const savedScope = savedObjectSetDataScope(saved);
      const savedVisibility = {
        objectTypeId,
        ...(savedScope.projectId ? { projectId: savedScope.projectId } : {}),
        ...(saved.query.scope ? { scope: saved.query.scope } : {})
      };
      const visibility = savedVisibility.projectId
        ? savedVisibility
        : objectQueryRequestWithAccessScope(savedVisibility, access);
      const byKey = new Map(records
        .filter((record) => objectRecordVisibleForRequest(record, visibility))
        .map((record) => [objectRecordKey(record.objectTypeId, record.objectId), record]));
      const visibleRecords = refs
        .map((ref) => byKey.get(objectRecordKey(ref.objectTypeId, ref.objectId)))
        .filter((record): record is PlatformObjectRecord => Boolean(record));
      return {
        objectIds: refs.map((ref) => ref.objectId),
        total: memberPage.total,
        membershipVersion: platformObjectSetQueryMembershipVersion({
          snapshotId,
          query: currentQuery
        }),
        totalMode: memberPage.hasMore === false && !options.objectIdsCursor
          ? "exact"
          : memberPage.totalMode,
        hasMore: memberPage.hasMore,
        limit: savedObjectSetRecordPreviewLimit(options),
        ...(options.objectIdsCursor ? { cursor: options.objectIdsCursor } : {}),
        ...(memberPage.nextCursor ? { nextCursor: memberPage.nextCursor } : {}),
        records: visibleRecords
      };
    } catch (error) {
      if (error instanceof PlatformObjectSetAccessDeniedError) throw error;
      rethrowConfiguredPersistenceError(this.persistence, error, "Read indexed saved ObjectSet records");
      return undefined;
    }
  }

  async listObjectSetPolicies(access?: PlatformObjectSetAccessRequest) {
    try {
      const [savedObjectSets, policies] = await Promise.all([
        this.listAllSavedObjectSetRecords(access),
        this.listObjectSetPolicyRecords(access)
      ]);
      return objectSetPolicyRegistryResponse(savedObjectSetPolicyIds(savedObjectSets), policies);
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "List saved ObjectSet policies");
      return objectSetPolicyRegistryResponse();
    }
  }

  async listObjectSetPolicyRecords(
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectSetPolicyDescriptor[]> {
    try {
      return await this.listAllObjectSetPolicyRecords(access);
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "List saved ObjectSet policies");
      return [];
    }
  }

  private async listAllSavedObjectSetRecords(
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformSavedObjectSetRecord[]> {
    const records: PlatformSavedObjectSetRecord[] = [];
    const seenRecords = new Set<string>();
    const seenCursors = new Set<string>();
    let cursor: PlatformSavedObjectSetCursor | undefined;
    do {
      const page = await this.persistenceStore().listSavedObjectSetsPage(objectPersistenceNamespace(this.storage), {
        ...this.tenantScope(access),
        limit: 500,
        ...(cursor ? { cursor } : {})
      });
      for (const record of page.objectSets) {
        if (seenRecords.has(record.objectSetId)) continue;
        seenRecords.add(record.objectSetId);
        records.push(record);
      }
      const nextCursor = page.nextCursor;
      const cursorKey = nextCursor ? `${nextCursor.updatedAt}:${nextCursor.objectSetId}` : "";
      cursor = nextCursor && !seenCursors.has(cursorKey) ? nextCursor : undefined;
      if (nextCursor) seenCursors.add(cursorKey);
    } while (cursor);
    return records;
  }

  private async listAllObjectSetPolicyRecords(
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectSetPolicyDescriptor[]> {
    const records: PlatformObjectSetPolicyDescriptor[] = [];
    const seenRecords = new Set<string>();
    const seenCursors = new Set<string>();
    let cursor: PlatformObjectSetPolicyCursor | undefined;
    do {
      const page = await this.persistenceStore().listObjectSetPoliciesPage(objectPersistenceNamespace(this.storage), {
        ...this.tenantScope(access),
        limit: 500,
        ...(cursor ? { cursor } : {})
      });
      for (const record of page.policies) {
        if (seenRecords.has(record.policyId)) continue;
        seenRecords.add(record.policyId);
        records.push(record);
      }
      const nextCursor = page.nextCursor;
      const cursorKey = nextCursor ? `${nextCursor.updatedAt}:${nextCursor.policyId}` : "";
      cursor = nextCursor && !seenCursors.has(cursorKey) ? nextCursor : undefined;
      if (nextCursor) seenCursors.add(cursorKey);
    } while (cursor);
    return records;
  }

  private async getObjectSetPolicyRecord(
    policyId: string,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectSetPolicyDescriptor | null> {
    if (!policyId.trim()) return null;
    try {
      return await this.persistenceStore().getObjectSetPolicy(
        objectPersistenceNamespace(this.storage),
        objectSetPolicyKey(policyId),
        this.tenantScope(access)
      );
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Read saved ObjectSet policy");
      return null;
    }
  }

  private async latestUsableSnapshot(
    namespace: string,
    tenant: PlatformTenantScope,
    capturedSnapshot?: PlatformObjectIndexSnapshot | null
  ): Promise<PlatformObjectIndexSnapshot | null> {
    const snapshot = capturedSnapshot === undefined
      ? await this.persistenceStore().getLatestSnapshot(namespace, tenant)
      : capturedSnapshot;
    if (!snapshot) return null;
    const activeVersion = await this.persistence.ontologyDefinitions?.getActiveVersion?.(namespace, tenant);
    if (!activeVersion) return snapshot;
    return snapshot.ontologyVersionId === activeVersion.versionId ? snapshot : null;
  }

  private tenantScope(scope?: unknown): PlatformTenantScope {
    return objectIndexTenantScope(this.defaultTenantScope, scope);
  }
}
