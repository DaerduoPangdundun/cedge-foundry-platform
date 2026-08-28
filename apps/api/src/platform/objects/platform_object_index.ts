import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectLinkTraversalRequest,
  PlatformObjectLinkTraversalResponse,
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
import type {
  PlatformObjectSavedSetMembershipAggregationRequest,
  PlatformObjectSavedSetMembershipQueryRequest
} from "../../core/runtime/platform_runtime_object_services.js";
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
  commitPlatformDatasetKernelProjectionWriteBatch,
  type PlatformDatasetKernelProjectionCommitResult
} from "../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import {
  platformDatasetKernelProjectionResultWithActiveView
} from "../../core/persistence/platform_dataset_kernel_projection_writer.js";
import {
  type PlatformDatasetKernelProjectionPublishReceipt,
  type PlatformDatasetKernelTransactionProjectionReadModel,
  platformDatasetKernelObjectQueryStorageMetadata as platformObjectQueryStorageMetadata,
  platformDatasetKernelObjectQueryWithActiveView,
  platformDatasetKernelObjectQueryWithKernelRead,
  platformDatasetKernelWriteProjectionFromObjectIndexRebuild
} from "#shared/platform-dataset-kernel";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformCacheService } from "../../core/cache/platform_cache.js";
import { requireObjectIndexSecurityPlan } from "./platform_object_index_security_plan.js";
import { envValue } from "../../core/runtime/runtime_env.js";
import { parseOntologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";
import {
  objectSetAccessDecision,
  objectSetListAccessDecision,
  PlatformObjectSetAccessDeniedError
} from "./platform_object_set_access.js";
import {
  objectSetPolicyKey,
  objectSetPolicyRegistryResponse,
  objectSetPolicyResponse,
  normalizeObjectSetPolicySaveRequest
} from "./platform_object_set_policies.js";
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
} from "./platform_object_saved_sets.js";
import type { PlatformSavedObjectSetPage } from "./platform_object_saved_sets.js";
import {
  objectRecordVisibleForRequest,
  platformObjectQueryKernelReadModel
} from "./platform_object_query.js";
import type {
  PlatformObjectIndexObjectListOptions,
  PlatformObjectIndexPersistence,
  PlatformObjectIndexSnapshot,
  PlatformObjectLinkRecord,
  PlatformObjectSetIndexRecord,
  PlatformObjectSetPolicyCursor,
  PlatformSavedObjectSetCursor
} from "./platform_object_index_persistence.js";

import {
  platformObjectSetQueryMembershipVersion
} from "./platform_object_set_membership_version.js";
import {
  canonicalObjectIndexRecordPages,
  canonicalObjectIndexRecords,
  confirmedObjectIndexProjectionPublish,
  indexedObjectQueryOptions,
  isObjectSqlQuery,
  objectIdsPageLimit,
  objectIndexContentSignature,
  objectIndexProjectSnapshotId,
  objectIndexSignature,
  objectIndexSnapshotId,
  objectIndexSpatialCacheTtlSeconds,
  objectIndexTenantScope,
  objectLinkRecords,
  objectPersistenceNamespace,
  objectRecordKey,
  objectTypeCounts,
  projectBinding,
  queryResponseLimit,
  savedObjectSetRecordPreviewLimit
} from "./platform_object_index_helpers.js";
import {
  aggregateIndexedObjectLinks,
  traverseIndexedObjectLinks
} from "./platform_object_link_index.js";
import { readDerivedSavedObjectSetPage } from "./platform_object_index_derived_saved_set.js";
import { readObjectIndexRebuildPreflight } from "./platform_object_index_rebuild_preflight_reader.js";
import type { PlatformObjectIndexWriteResult } from "./platform_object_index_model.js";
import { readObjectIndexDatasetKernelSnapshot } from "./platform_object_index_dataset_kernel_read.js";
import { PlatformObjectIndexHistoryReader } from "./platform_object_index_history.js";
import {
  assertPlatformObjectTileBindingsSearchable,
  assertPlatformObjectSetTileScope,
  platformMapObjectTileProviderResponse,
  readPlatformObjectSetTileFromMartin,
  validatePlatformObjectTileCoordinate
} from "./platform_object_tiles.js";
import type {
  PlatformMapObjectTileProviderResponse,
  PlatformMapObjectTileReadRequest,
  PlatformMapObjectTileReadResult
} from "#shared/map-object-tiles";


const OBJECTS_AREA = "objects";
const SAVED_OBJECT_SET_RECORD_PREVIEW_LIMIT = 100;

export type PlatformObjectProviderRegistrySnapshot = () => PlatformObjectProviderRegistryResponse | undefined;

export class PlatformObjectIndex {
  constructor(
    private readonly getSourceRecords: (access?: PlatformObjectSetAccessRequest) => PlatformObjectRecord[] | Promise<PlatformObjectRecord[]>,
    private readonly storage: PlatformStorageOptions,
    private readonly persistence: PlatformPersistenceService,
    private readonly getProviderRegistry: PlatformObjectProviderRegistrySnapshot = () => undefined,
    private readonly defaultTenantScope: PlatformTenantScope = {},
    private readonly cache?: PlatformCacheService,
    private readonly getSourceRecordPages?: (
      access?: PlatformObjectSetAccessRequest
    ) => AsyncIterable<readonly PlatformObjectRecord[]>
  ) {}

  private async canonicalSourceRecords(access?: PlatformObjectSetAccessRequest): Promise<PlatformObjectRecord[]> {
    return this.getSourceRecordPages
      ? canonicalObjectIndexRecordPages(this.getSourceRecordPages(access))
      : canonicalObjectIndexRecords(await this.getSourceRecords(access));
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
    const records = await this.canonicalSourceRecords(access);
    const providerRegistry = this.getProviderRegistry();
    const tenant = this.tenantScope(access);
    const ontologyVersionId = await this.ontologyVersionForWrite(tenant, options.ontologyVersionId);
    const contentSignature = objectIndexContentSignature(records, providerRegistry);
    const namespace = objectPersistenceNamespace(this.storage);
    const latestSnapshot = await this.persistenceStore().getLatestSnapshot(namespace, tenant);
    if (
      ontologyVersionId
      && latestSnapshot?.contentSignature === contentSignature
    ) {
      const rebound = await this.bindOntologyToLatestSnapshot(
        latestSnapshot,
        records,
        contentSignature,
        ontologyVersionId,
        providerRegistry,
        tenant
      );
      return {
        ok: true,
        kind: "platform_object_index_rebuild",
        generatedAt: rebound.snapshot.ontologyBoundAt ?? rebound.snapshot.indexedAt,
        snapshotId: rebound.snapshot.snapshotId,
        writeProjection: rebound.writeProjection,
        publishReceipt: rebound.publishReceipt,
        activeView: rebound.activeView,
        totalObjects: rebound.snapshot.totalObjects,
        totalLinks: rebound.snapshot.totalLinks,
        providers: providerRegistry?.providers.length ?? 0,
        objectTypes: rebound.snapshot.objectTypes,
        writeMode: "ontology_bind"
      };
    }
    const signature = objectIndexSignature(records, providerRegistry, ontologyVersionId);
    const written = await this.writeIndex(
      records,
      signature,
      contentSignature,
      providerRegistry,
      tenant,
      ontologyVersionId
    );
    if (!written) {
      throw new Error("Object Index rebuild must publish a DatasetKernel write projection");
    }
    return {
      ok: true,
      kind: "platform_object_index_rebuild",
      generatedAt: written.snapshot.indexedAt,
      snapshotId: written.snapshot.snapshotId,
      writeProjection: written.writeProjection,
      publishReceipt: written.publishReceipt,
      activeView: written.activeView,
      totalObjects: written.snapshot.totalObjects,
      totalLinks: written.snapshot.totalLinks,
      providers: providerRegistry?.providers.length ?? 0,
      objectTypes: written.snapshot.objectTypes,
      writeMode: "snapshot_replace"
    };
  }

  async rebuildProject(
    options: PlatformObjectIndexProjectRebuildOptions,
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformObjectIndexRebuildResult> {
    if (!options.projectId || access?.projectId !== options.projectId) {
      throw new Error("project Object Index rebuild requires an exact project access scope");
    }
    if (!options.idempotencyKey || !options.approvalId) {
      throw new Error("project Object Index rebuild requires an idempotency key and governance approval");
    }
    const records = (await this.canonicalSourceRecords(access))
      .filter((record) => projectBinding(record.source?.dataSourceId)?.projectId === options.projectId);
    const providerRegistry = this.getProviderRegistry();
    const providers = (providerRegistry?.providers ?? []).filter((provider) =>
      projectBinding(provider.dataSourceId)?.projectId === options.projectId
    );
    const indexedAt = new Date().toISOString();
    const ontologyVersionId = await this.ontologyVersionForWrite(this.tenantScope(access));
    const signature = objectIndexSignature(records, providerRegistry ? { ...providerRegistry, providers } : undefined, ontologyVersionId);
    const links = objectLinkRecords(records, indexedAt);
    const snapshot: PlatformObjectIndexSnapshot = {
      snapshotId: objectIndexProjectSnapshotId(options.projectId, options.idempotencyKey),
      indexedAt,
      ...(ontologyVersionId ? { ontologyVersionId } : {}),
      totalObjects: records.length,
      totalLinks: links.length,
      objectTypes: objectTypeCounts(records)
    };
    const namespace = objectPersistenceNamespace(this.storage);
    const tenant = this.tenantScope(access);
    const writeProjection = platformDatasetKernelWriteProjectionFromObjectIndexRebuild(snapshot, records, {
      generatedAt: indexedAt
    });
    const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(this.persistence, [
      {
        kind: "object-index.replace-project",
        namespace,
        ...tenant,
        projectId: options.projectId,
        expectedLatestSnapshotId: options.expectedLatestSnapshotId,
        indexedAt,
        providers,
        objects: records,
        links,
        snapshot
      },
      {
        kind: "event.append",
        event: {
          namespace,
          ...tenant,
          area: OBJECTS_AREA,
          eventType: "objects.project-indexed",
          recordId: snapshot.snapshotId,
          payload: {
            at: indexedAt,
            projectId: options.projectId,
            expectedLatestSnapshotId: options.expectedLatestSnapshotId,
            idempotencyKey: options.idempotencyKey,
            approvalId: options.approvalId,
            signature,
            scopedObjects: records.length,
            scopedLinks: links.length
          }
        }
      }
    ], writeProjection, { namespace, ...tenant });
    const publishedSnapshot = await this.persistenceStore().getLatestSnapshot(namespace, tenant);
    if (!publishedSnapshot || publishedSnapshot.snapshotId !== snapshot.snapshotId) {
      throw new Error("project Object Index rebuild did not publish the approved snapshot");
    }
    const confirmedProjectionPublish = confirmedObjectIndexProjectionPublish(projectionLedger);
    return {
      ok: true,
      kind: "platform_object_index_rebuild",
      generatedAt: publishedSnapshot.indexedAt,
      snapshotId: publishedSnapshot.snapshotId,
      writeProjection,
      publishReceipt: confirmedProjectionPublish.publishReceipt,
      activeView: confirmedProjectionPublish.activeView,
      totalObjects: publishedSnapshot.totalObjects,
      totalLinks: publishedSnapshot.totalLinks,
      providers: providers.length,
      objectTypes: publishedSnapshot.objectTypes,
      projectId: options.projectId,
      expectedLatestSnapshotId: options.expectedLatestSnapshotId,
      idempotencyKey: options.idempotencyKey,
      approvalId: options.approvalId,
      writeMode: "project_replace"
    };
  }

  async compact(options: { retainSnapshots?: number; limit?: number } = {}): Promise<PlatformObjectIndexCompactionResult> {
    const generatedAt = new Date().toISOString();
    const namespace = objectPersistenceNamespace(this.storage);
    const tenant = this.tenantScope(options);
    const compaction = await this.persistenceStore().compactSnapshots?.(namespace, {
      ...options,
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
      storageSegmentsRetained: compaction.storageSegmentsRetained ?? 0,
      deltaSquashDeferred: compaction.deltaSquashDeferred === true,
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
    if (isObjectSqlQuery(request.query)) return null;
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const snapshot = await this.latestUsableSnapshot(namespace, tenant);
      if (!snapshot) return null;
      const scopedRequest = objectQueryRequestWithAccessScope(request, access);
      const result = await this.persistenceStore().queryObjects(
        namespace,
        indexedObjectQueryOptions(
          scopedRequest,
          queryResponseLimit(scopedRequest, maximumResponseRecords),
          scopedRequest.cursor,
          tenant,
          security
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
          security
        ),
        savedSetMembershipExpression: {
          expression: request.membership,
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
        ...(aggregation.filterExpression ? { filterExpression: aggregation.filterExpression } : {}),
        ...(scoped.projectId ? { projectId: scoped.projectId } : {}),
        ...(scoped.resourceId ? { resourceId: scoped.resourceId } : {}),
        ...(scoped.scope ? { scope: scoped.scope } : {}),
        limit: Math.max(0, Math.min(aggregation.limit ?? 20, 10_000)),
        savedSetMembershipExpression: {
          expression: request.membership,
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
      const members = await this.persistenceStore().queryObjectIds(
        namespace,
        indexedObjectQueryOptions(
          scopedRequest,
          objectIdsPageLimit(scopedRequest),
          scopedRequest.objectIdsCursor,
          tenant,
          security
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
            { ...tenant, security: requireObjectIndexSecurityPlan(security) }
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
    options: Pick<PlatformObjectQueryRequest, "objectIdsLimit" | "objectIdsCursor">,
    snapshotId: string,
    security: PlatformObjectIndexObjectListOptions["security"]
  ): Promise<PlatformSavedObjectSetPage | undefined> {
    return readDerivedSavedObjectSetPage({
      saved,
      access,
      options,
      snapshotId,
      namespace: objectPersistenceNamespace(this.storage),
      tenant: this.tenantScope(access),
      security,
      store: this.persistenceStore(),
      listPolicyRecords: () => this.listObjectSetPolicyRecords(access),
      readSavedObjectSet: (source) => this.recordsForSavedObjectSet(source, access, {
        objectIdsLimit: 1000,
        security
      })
    });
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
        getSourceRecords: (sourceAccess) => Promise.resolve(this.getSourceRecords(sourceAccess))
      });
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Preview Object Index rebuild");
      return null;
    }
  }

  async traverseIndexedLinks(
    request: PlatformObjectLinkTraversalRequest,
    security: Pick<
      import("./platform_object_index_persistence.js").PlatformObjectIndexLinkAggregationOptions,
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
      import("./platform_object_index_persistence.js").PlatformObjectIndexLinkAggregationOptions,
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
    const store = this.persistenceStore();
    if (!store.getObjectSetTileCoverage) {
      throw new Error("PostgreSQL Object Tile persistence is required");
    }
    const namespace = objectPersistenceNamespace(this.storage);
    const tenant = this.tenantScope(access);
    const objectSet = await store.getObjectSet(namespace, objectSetId, tenant);
    if (!objectSet) throw new Error("Materialized ObjectSet was not found");
    if (objectSet.request.securityContextDigest !== expectedSecurityContextDigest) {
      throw new Error("Materialized ObjectSet authorization context is stale or does not match the current principal");
    }
    assertPlatformObjectSetTileScope(objectSet, access);
    const objectTypeId = objectSet.objectTypeId?.trim();
    if (!objectTypeId) throw new Error("Materialized ObjectSet has no object type");
    assertPlatformObjectTileBindingsSearchable(
      objectTypeId,
      bindingIds,
      this.getProviderRegistry()
    );
    const coverage = await store.getObjectSetTileCoverage(
      namespace,
      objectSetId,
      bindingIds,
      tenant,
      requireObjectIndexSecurityPlan(security)
    );
    if (!coverage) throw new Error("Materialized ObjectSet tile coverage was not found");
    return platformMapObjectTileProviderResponse(objectSet, bindingIds, coverage, access);
  }

  async objectTile(
    request: PlatformMapObjectTileReadRequest,
    access?: PlatformObjectSetAccessRequest,
    expectedSecurityContextDigest?: (objectTypeId: string) => string | undefined
  ): Promise<PlatformMapObjectTileReadResult | null> {
    validatePlatformObjectTileCoordinate(request.z, request.x, request.y);
    const store = this.persistenceStore();
    const namespace = objectPersistenceNamespace(this.storage);
    const tenant = this.tenantScope(access);
    const objectSet = await store.getObjectSet(namespace, request.objectSetId, tenant);
    if (!objectSet) return null;
    const objectTypeId = objectSet.objectTypeId?.trim();
    if (!objectTypeId) return null;
    if (objectSet.request.securityContextDigest !== expectedSecurityContextDigest?.(objectTypeId)) return null;
    if (
      request.objectSetGeneratedAt
      && request.objectSetGeneratedAt !== objectSet.generatedAt
    ) return null;
    assertPlatformObjectSetTileScope(objectSet, access);
    return readPlatformObjectSetTileFromMartin(request, namespace, tenant, objectSet);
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
      const objectSets = (await this.persistenceStore().listSavedObjectSets(
        objectPersistenceNamespace(this.storage),
        boundedSavedObjectSetLimit(limit),
        tenant
      ))
        .filter((record) => objectSetAccessDecision(record, access, "read", policies).ok);
      return savedObjectSetListResponse(objectSets, objectSetListAccessDecision(access));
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
    access?: PlatformObjectSetAccessRequest
  ): Promise<PlatformSavedObjectSetDeleteResponse | null> {
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const tenant = this.tenantScope(access);
      const store = this.persistenceStore();
      const saved = await store.getSavedObjectSet(namespace, objectSetId, tenant);
      if (!saved) return null;
      const decision = objectSetAccessDecision(saved, access, "write", await this.listObjectSetPolicyRecords(access));
      if (!decision.ok) throw new PlatformObjectSetAccessDeniedError(decision);
      const currentPage = await this.recordsForSavedObjectSet(saved, access, { objectIdsLimit: 1 });
      const effectiveSaved = currentPage ? savedObjectSetRecordForPage(saved, currentPage) : saved;
      const visibleObjectSets: PlatformSavedObjectSetRecord[] = [];
      let cursor: PlatformSavedObjectSetCursor | undefined;
      do {
        const page = await store.listSavedObjectSetsPage(namespace, { ...tenant, limit: 500, ...(cursor ? { cursor } : {}) });
        visibleObjectSets.push(...page.objectSets);
        cursor = page.nextCursor;
      } while (cursor);
      assertSavedObjectSetDeletionAllowed(effectiveSaved, request, visibleObjectSets);
      const deletedAt = new Date().toISOString();
      await this.persistence.writeBatch([
        {
          kind: "saved-object-set.delete",
          namespace,
          ...tenant,
          objectSetId,
          expectedMembershipVersion: saved.membershipVersion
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

  async recordsForSavedObjectSet(
    saved: PlatformSavedObjectSetRecord,
    access?: PlatformObjectSetAccessRequest,
    options: Pick<PlatformObjectQueryRequest, "objectIdsLimit" | "objectIdsCursor"> & {
      /** Server-owned row-security plan. Public Saved ObjectSet read options never populate this field. */
      security?: PlatformObjectIndexObjectListOptions["security"];
    } = {}
  ): Promise<PlatformSavedObjectSetPage | undefined> {
    if (!saved.objectTypeId) return undefined;
    try {
      const namespace = objectPersistenceNamespace(this.storage);
      const store = this.persistenceStore();
      const tenant = this.tenantScope(access);
      const snapshot = await this.latestUsableSnapshot(namespace, tenant);
      if (!snapshot) return undefined;
      if (saved.derivation) {
        return await this.recordsForDerivedSavedObjectSet(
          saved,
          access,
          options,
          snapshot.snapshotId,
          requireObjectIndexSecurityPlan(options.security)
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
      const memberPage = await store.queryObjectIds(namespace, currentQuery);
      const refs = memberPage.objectIds
        .map((objectId) => ({ objectTypeId: saved.objectTypeId as string, objectId }));
      const records = await store.getObjects(namespace, refs, {
        ...tenant,
        security: requireObjectIndexSecurityPlan(options.security)
      });
      // A saved ObjectSet is an authorized, project-scoped membership artifact and may
      // intentionally compose objects produced by another resource in the same project
      // (for example, a Workshop consuming objects indexed by a data pipeline). Requiring
      // the producer resource id to equal the ObjectSet resource id drops every legitimate
      // cross-resource member after the ObjectSet access decision has already succeeded.
      const savedScope = savedObjectSetDataScope(saved);
      const savedVisibility = {
        objectTypeId: saved.objectTypeId,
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
          snapshotId: snapshot.snapshotId,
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

  private async writeIndex(
    records: PlatformObjectRecord[],
    signature: string,
    contentSignature: string,
    providerRegistry: PlatformObjectProviderRegistryResponse | undefined,
    tenant: PlatformTenantScope,
    ontologyVersionId?: string
  ): Promise<PlatformObjectIndexWriteResult | null> {
    try {
      // rebuild() already canonicalizes once. Rebuilding the Map here doubled
      // peak heap for large tenant snapshots without adding correctness.
      const indexRecords = records;
      const indexedAt = new Date().toISOString();
      const links = objectLinkRecords(indexRecords, indexedAt);
      const namespace = objectPersistenceNamespace(this.storage);
      const snapshot: PlatformObjectIndexSnapshot = {
        snapshotId: objectIndexSnapshotId(indexedAt, signature),
        indexedAt,
        ...(ontologyVersionId ? { ontologyVersionId } : {}),
        contentSignature,
        totalObjects: indexRecords.length,
        totalLinks: links.length,
        objectTypes: objectTypeCounts(indexRecords)
      };
      const writeProjection = platformDatasetKernelWriteProjectionFromObjectIndexRebuild(snapshot, indexRecords, {
        generatedAt: indexedAt
      });
      const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
        this.persistence,
        [
          {
            kind: "object-index.replace",
            namespace,
            ...tenant,
            indexedAt,
            providers: providerRegistry?.providers ?? [],
            objects: indexRecords,
            links,
            snapshot
          },
          {
            kind: "event.append",
            event: {
              namespace,
              ...tenant,
              area: OBJECTS_AREA,
              eventType: "objects.indexed",
              recordId: snapshot.snapshotId,
              payload: { at: indexedAt, providers: providerRegistry?.providers.length ?? 0, ...snapshot }
            }
          }
        ],
        writeProjection,
        {
          namespace,
          ...tenant
        }
      );
      const confirmedProjectionPublish = confirmedObjectIndexProjectionPublish(projectionLedger);
      return {
        snapshot,
        writeProjection,
        publishReceipt: confirmedProjectionPublish.publishReceipt,
        activeView: confirmedProjectionPublish.activeView
      };
    } catch (error) {
      rethrowConfiguredPersistenceError(this.persistence, error, "Persist object index");
      // Query behavior still uses the source materializer when the object index is unavailable.
      return null;
    }
  }

  private async bindOntologyToLatestSnapshot(
    latestSnapshot: PlatformObjectIndexSnapshot,
    records: PlatformObjectRecord[],
    contentSignature: string,
    ontologyVersionId: string,
    providerRegistry: PlatformObjectProviderRegistryResponse | undefined,
    tenant: PlatformTenantScope
  ): Promise<PlatformObjectIndexWriteResult> {
    const boundAt = new Date().toISOString();
    const namespace = objectPersistenceNamespace(this.storage);
    const reboundSnapshot: PlatformObjectIndexSnapshot = {
      ...latestSnapshot,
      ontologyVersionId,
      contentSignature,
      ontologyBoundAt: boundAt
    };
    const writeProjection = platformDatasetKernelWriteProjectionFromObjectIndexRebuild(
      reboundSnapshot,
      records,
      // Reusing a snapshot must also reuse its immutable Dataset Kernel
      // transaction envelope; only the separate ontology binding is new.
      { generatedAt: latestSnapshot.indexedAt }
    );
    const projectionLedger = await commitPlatformDatasetKernelProjectionWriteBatch(
      this.persistence,
      [
        {
          kind: "object-index.bind-ontology",
          namespace,
          ...tenant,
          expectedLatestSnapshotId: latestSnapshot.snapshotId,
          ontologyVersionId,
          contentSignature,
          boundAt
        },
        {
          kind: "event.append",
          event: {
            namespace,
            ...tenant,
            area: OBJECTS_AREA,
            eventType: "objects.index-ontology-bound",
            recordId: latestSnapshot.snapshotId,
            payload: {
              at: boundAt,
              ontologyVersionId,
              contentSignature,
              providers: providerRegistry?.providers.length ?? 0,
              snapshotId: latestSnapshot.snapshotId
            }
          }
        }
      ],
      writeProjection,
      { namespace, ...tenant }
    );
    const publishedSnapshot = await this.persistenceStore().getLatestSnapshot(namespace, tenant);
    if (
      !publishedSnapshot
      || publishedSnapshot.snapshotId !== latestSnapshot.snapshotId
      || publishedSnapshot.ontologyVersionId !== ontologyVersionId
    ) {
      throw new Error("Object Index ontology binding was not published on the expected snapshot");
    }
    const confirmedProjectionPublish = confirmedObjectIndexProjectionPublish(projectionLedger);
    return {
      snapshot: publishedSnapshot,
      writeProjection,
      publishReceipt: confirmedProjectionPublish.publishReceipt,
      activeView: confirmedProjectionPublish.activeView
    };
  }

  private async ontologyVersionForWrite(
    tenant: PlatformTenantScope,
    expectedOntologyVersionId?: string
  ): Promise<string | undefined> {
    const namespace = objectPersistenceNamespace(this.storage);
    const activeVersion = await this.persistence.ontologyDefinitions?.getActiveVersion?.(namespace, tenant);
    if (expectedOntologyVersionId && activeVersion?.versionId !== expectedOntologyVersionId) {
      throw new Error(
        `Object Index rebuild expected ontology ${expectedOntologyVersionId}, ` +
        `but active ontology is ${activeVersion?.versionId ?? "unavailable"}`
      );
    }
    return expectedOntologyVersionId ?? activeVersion?.versionId;
  }

  private async latestUsableSnapshot(
    namespace: string,
    tenant: PlatformTenantScope
  ): Promise<PlatformObjectIndexSnapshot | null> {
    const snapshot = await this.persistenceStore().getLatestSnapshot(namespace, tenant);
    if (!snapshot) return null;
    const activeVersion = await this.persistence.ontologyDefinitions?.getActiveVersion?.(namespace, tenant);
    if (!activeVersion) return snapshot;
    return snapshot.ontologyVersionId === activeVersion.versionId ? snapshot : null;
  }

  private tenantScope(scope?: unknown): PlatformTenantScope {
    return objectIndexTenantScope(this.defaultTenantScope, scope);
  }
}
