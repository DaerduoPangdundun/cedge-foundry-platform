import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import { platformDatasetKernelWriteProjectionFromObjectIndexRebuild } from "#shared/platform-dataset-kernel";
import { commitPlatformDatasetKernelProjectionWriteBatch } from "../../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import { PlatformMaterializationJobLeaseLostError } from "../../../core/persistence/platform_materialization_persistence.js";
import { rethrowConfiguredPersistenceError } from "../../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type {
  PlatformObjectIndexProjectRebuildOptions,
  PlatformObjectIndexRebuildPublication,
  PlatformObjectIndexRebuildOptions,
  PlatformObjectIndexRebuildResult
} from "../../../core/runtime/services/platform_runtime_object_services.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import {
  confirmedObjectIndexProjectionPublish,
  objectIndexContentSignature,
  objectIndexProjectSnapshotId,
  objectIndexSignature,
  objectIndexSnapshotId,
  objectLinkRecords,
  objectPersistenceNamespace,
  objectTypeCounts,
  projectBinding
} from "./platform_object_index_helpers.js";
import type { PlatformObjectIndexWriteResult } from "./platform_object_index_model.js";
import type { PlatformObjectIndexPersistence, PlatformObjectIndexSnapshot } from "./platform_object_index_persistence.js";

const OBJECTS_AREA = "objects";

export class PlatformObjectIndexRebuilder {
  constructor(
    private readonly storage: PlatformStorageOptions,
    private readonly persistence: PlatformPersistenceService,
    private readonly persistenceStore: () => PlatformObjectIndexPersistence,
    private readonly canonicalSourceRecords: (access?: PlatformObjectSetAccessRequest) => Promise<PlatformObjectRecord[]>,
    private readonly getProviderRegistry: (access?: PlatformObjectSetAccessRequest) => PlatformObjectProviderRegistryResponse | undefined,
    private readonly tenantScope: (access?: PlatformObjectSetAccessRequest) => PlatformTenantScope
  ) {}

  async rebuild(
    access?: PlatformObjectSetAccessRequest,
    options: PlatformObjectIndexRebuildOptions = {}
  ): Promise<PlatformObjectIndexRebuildResult> {
    const records = await this.canonicalSourceRecords(access);
    const providerRegistry = this.getProviderRegistry(access);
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
        tenant,
        options.prepareCommit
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
    const written = await this.writeIndex(
      records,
      contentSignature,
      providerRegistry,
      tenant,
      ontologyVersionId,
      options.prepareCommit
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
    const namespace = objectPersistenceNamespace(this.storage);
    const tenant = this.tenantScope(access);
    // An approved project-only rebuild carries the version coverage of its base snapshot.
    const ontologyVersionId = options.ontologyVersionId
      ? await this.ontologyVersionForWrite(tenant, options.ontologyVersionId)
      : (await this.persistenceStore().getLatestSnapshot(namespace, tenant))?.ontologyVersionId;
    const records = (await this.canonicalSourceRecords(access))
      .filter((record) => projectBinding(record.source?.dataSourceId)?.projectId === options.projectId);
    const providerRegistry = this.getProviderRegistry(access);
    const providers = (providerRegistry?.providers ?? []).filter((provider) =>
      projectBinding(provider.dataSourceId)?.projectId === options.projectId
    );
    const indexedAt = new Date().toISOString();
    const signature = objectIndexSignature(records, providerRegistry ? { ...providerRegistry, providers } : undefined, ontologyVersionId);
    const links = objectLinkRecords(records, indexedAt, providerRegistry);
    const snapshot: PlatformObjectIndexSnapshot = {
      snapshotId: objectIndexProjectSnapshotId(options.projectId, options.idempotencyKey),
      indexedAt,
      ...(ontologyVersionId ? { ontologyVersionId } : {}),
      totalObjects: records.length,
      totalLinks: links.length,
      objectTypes: objectTypeCounts(records)
    };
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
        ...(options.ontologyVersionId ? { expectedActiveOntologyVersionId: options.ontologyVersionId } : {}),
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
      },
      ...objectIndexCommitOperations(options.prepareCommit, snapshot, "project_replace", providers.length)
    ], writeProjection, { namespace, ...tenant, allowSupersededActiveView: true });
    const publishedSnapshot = await this.persistenceStore().getSnapshot(namespace, snapshot.snapshotId, tenant);
    if (!publishedSnapshot) {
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

  private async writeIndex(
    records: PlatformObjectRecord[],
    contentSignature: string,
    providerRegistry: PlatformObjectProviderRegistryResponse | undefined,
    tenant: PlatformTenantScope,
    ontologyVersionId: string | undefined,
    prepareCommit: PlatformObjectIndexRebuildOptions["prepareCommit"]
  ): Promise<PlatformObjectIndexWriteResult | null> {
    try {
      // rebuild() already canonicalizes once. Rebuilding the Map here doubled
      // peak heap for large tenant snapshots without adding correctness.
      const indexRecords = records;
      const indexedAt = new Date().toISOString();
      const links = objectLinkRecords(indexRecords, indexedAt, providerRegistry);
      const namespace = objectPersistenceNamespace(this.storage);
      const snapshot: PlatformObjectIndexSnapshot = {
        snapshotId: objectIndexSnapshotId(indexedAt, contentSignature, ontologyVersionId),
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
            snapshot,
            ...(ontologyVersionId ? { expectedActiveOntologyVersionId: ontologyVersionId } : {})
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
          },
          ...objectIndexCommitOperations(prepareCommit, snapshot, "snapshot_replace", providerRegistry?.providers.length ?? 0)
        ],
        writeProjection,
        {
          namespace,
          ...tenant,
          allowSupersededActiveView: true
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
      if (error instanceof PlatformMaterializationJobLeaseLostError) throw error;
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
    tenant: PlatformTenantScope,
    prepareCommit: PlatformObjectIndexRebuildOptions["prepareCommit"]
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
          expectedActiveOntologyVersionId: ontologyVersionId,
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
        },
        ...objectIndexCommitOperations(prepareCommit, reboundSnapshot, "ontology_bind", providerRegistry?.providers.length ?? 0)
      ],
      writeProjection,
      { namespace, ...tenant, allowSupersededActiveView: true }
    );
    const confirmedProjectionPublish = confirmedObjectIndexProjectionPublish(projectionLedger);
    return {
      snapshot: reboundSnapshot,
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
}

function objectIndexCommitOperations(
  prepareCommit: PlatformObjectIndexRebuildOptions["prepareCommit"],
  snapshot: PlatformObjectIndexSnapshot,
  writeMode: PlatformObjectIndexRebuildPublication["writeMode"],
  providers: number
) {
  return prepareCommit?.({
    snapshotId: snapshot.snapshotId,
    generatedAt: snapshot.ontologyBoundAt ?? snapshot.indexedAt,
    totalObjects: snapshot.totalObjects,
    totalLinks: snapshot.totalLinks,
    objectTypes: snapshot.objectTypes,
    providers,
    writeMode
  }) ?? [];
}
