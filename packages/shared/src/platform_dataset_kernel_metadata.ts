import { PLATFORM_DATASET_KERNEL_VERSION } from "./platform_dataset_kernel_core.js";
import type {
  PlatformObjectProviderMetadata,
  PlatformObjectStorageKernelMetadata,
  PlatformObjectStorageReadSurfaceSource
} from "./objects.js";
import type {
  SearchStorageKernelMetadata,
  SearchStorageReadSurfaceSource
} from "./evidence.js";
import type {
  PlatformApplicationStorageKernelMetadata,
  PlatformApplicationStorageReadSurfaceSource
} from "./applications.js";
import type {
  PlatformVectorStoreStorageKernelMetadata,
  PlatformVectorStoreStorageReadSurfaceSource
} from "./vector_store.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelLineageMetadata,
  PlatformDatasetKernelLineageReadModel,
  PlatformDatasetKernelMetadata,
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelSourceRef
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelActiveView,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelLineageFromKernelMetadata,
  platformDatasetKernelLineageMetadataFromProvider,
  platformDatasetKernelLineageReadModelFromKernelMetadata,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelSchemaGovernance,
  platformDatasetKernelTransactionFromProvider
} from "./platform_dataset_kernel_runtime.js";
import {
  platformDatasetKernelReadModelFromTransactionProjectionPlan,
  platformDatasetKernelTransactionProjectionPlan,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "./platform_dataset_kernel_transaction_plan.js";
import { platformStorageKernelReadSurfaceContract } from "./platform_storage_kernel.js";
import {
  platformDatasetKernelFixedCollectionDigest,
  platformDatasetKernelFixedValueDigest
} from "./platform_dataset_kernel_fixed_digest.js";

export interface PlatformDatasetKernelObjectIndexSnapshotInput {
  snapshotId: string;
  indexedAt: string;
  totalObjects: number;
  totalLinks: number;
  objectTypes: Record<string, number>;
}

export interface PlatformDatasetKernelObjectIndexRecordInput {
  objectTypeId: string;
  objectId: string;
  displayName?: string;
  properties: Record<string, unknown>;
  source?: {
    sourceSystem?: string;
    dataSourceId?: string;
    recordId?: string;
    providerId?: string;
    dataConnectionSourceId?: string;
    sourceInstanceId?: string;
    latestSyncSnapshotId?: string;
  };
  updatedAt?: string;
}

export interface PlatformDatasetKernelGlobalSearchSnapshotInput {
  snapshotId: string;
  generatedAt: string;
  documentCount: number;
}

export interface PlatformDatasetKernelGlobalSearchDocumentInput {
  documentId: string;
  id: string;
  kind: string;
  title: string;
  context: string;
  text: string;
  raw?: unknown;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

export function platformDatasetKernelObjectQueryStorageMetadata(input: {
  source: PlatformObjectStorageReadSurfaceSource;
  generatedAt: string;
  snapshotId?: string;
  activeView?: PlatformObjectStorageKernelMetadata["activeView"];
  kernelRead?: PlatformObjectStorageKernelMetadata["kernelRead"];
}): PlatformObjectStorageKernelMetadata {
  const contract = platformStorageKernelReadSurfaceContract({
    surfaceId: "object-query.results",
    readerId: "platform-object-service.query",
    generatedAt: input.generatedAt
  });
  return {
    readSurface: {
      ...contract,
      source: input.source,
      ...(input.snapshotId ? { snapshotId: input.snapshotId } : {})
    },
    ...(input.activeView ? { activeView: input.activeView } : {}),
    ...(input.kernelRead ? { kernelRead: input.kernelRead } : {})
  };
}

export function platformDatasetKernelObjectQueryWithActiveView<T extends {
  kernel?: PlatformDatasetKernelLineageReadModel;
  storage?: PlatformObjectStorageKernelMetadata;
}>(
  envelope: T,
  activeView: PlatformDatasetKernelActiveView | undefined
): T {
  if (!activeView) return envelope;
  return {
    ...envelope,
    ...(envelope.kernel ? { kernel: { ...envelope.kernel, activeView } } : {}),
    ...(envelope.storage ? { storage: { ...envelope.storage, activeView } } : {})
  } as T;
}

export function platformDatasetKernelObjectQueryWithKernelRead<T extends {
  storage?: PlatformObjectStorageKernelMetadata;
}>(
  envelope: T,
  kernelRead: PlatformObjectStorageKernelMetadata["kernelRead"] | undefined
): T {
  if (!kernelRead) return envelope;
  return {
    ...envelope,
    ...(envelope.storage ? { storage: { ...envelope.storage, kernelRead } } : {})
  };
}

export function platformDatasetKernelGlobalSearchStorageMetadata(input: {
  source: SearchStorageReadSurfaceSource;
  generatedAt: string;
  snapshotId?: string;
}): SearchStorageKernelMetadata {
  const contract = platformStorageKernelReadSurfaceContract({
    surfaceId: "global-search.results",
    readerId: "platform-core-runtime.search",
    generatedAt: input.generatedAt
  });
  return {
    readSurface: {
      ...contract,
      source: input.source,
      ...(input.snapshotId ? { snapshotId: input.snapshotId } : {})
    }
  };
}

interface PlatformApplicationReadSurfaceDescriptor {
  surfaceId: string;
  readerId: string;
}

const PLATFORM_APPLICATION_READ_SURFACES: Record<
  PlatformApplicationStorageReadSurfaceSource,
  PlatformApplicationReadSurfaceDescriptor
> = {
  platform_applications_catalog: {
    surfaceId: "platform-applications.catalog",
    readerId: "platform-applications.list"
  },
  platform_application_detail: {
    surfaceId: "platform-applications.detail",
    readerId: "platform-applications.get"
  }
};

export function platformDatasetKernelApplicationStorageMetadata(input: {
  source: PlatformApplicationStorageReadSurfaceSource;
  generatedAt: string;
}): PlatformApplicationStorageKernelMetadata {
  const descriptor = PLATFORM_APPLICATION_READ_SURFACES[input.source];
  return {
    readSurface: {
      ...platformStorageKernelReadSurfaceContract({
        ...descriptor,
        generatedAt: input.generatedAt
      }),
      source: input.source
    }
  };
}

export function platformDatasetKernelVectorStoreStorageMetadata(input: {
  source: PlatformVectorStoreStorageReadSurfaceSource;
  generatedAt: string;
}): PlatformVectorStoreStorageKernelMetadata {
  return {
    readSurface: {
      ...platformStorageKernelReadSurfaceContract({
        surfaceId: "vector-store.search",
        readerId: "platform-vector-store.search",
        generatedAt: input.generatedAt
      }),
      source: input.source
    }
  };
}

export function platformDatasetKernelLineageFromMetadata(
  metadata: Array<Pick<PlatformDatasetKernelMetadata, "lineage"> | undefined>
): PlatformDatasetKernelLineageContract | undefined {
  return platformDatasetKernelLineageFromKernelMetadata(metadata);
}

export function platformDatasetKernelReadModelFromObjectIndexRecords(
  records: Array<{ properties: Record<string, unknown> }>,
  options: { generatedAt: string }
): PlatformDatasetKernelLineageReadModel | undefined {
  return platformDatasetKernelReadModelFromMetadata({
    generatedAt: options.generatedAt,
    provider: "object_index",
    metadata: records.map(platformDatasetKernelMetadataFromObjectIndexRecord)
  });
}

export function platformDatasetKernelWriteProjectionFromObjectIndexRebuild(
  snapshot: PlatformDatasetKernelObjectIndexSnapshotInput,
  _records: PlatformDatasetKernelObjectIndexRecordInput[],
  options: { generatedAt: string }
): PlatformDatasetKernelTransactionProjectionReadModel {
  const dataset = { datasetId: "object-index" };
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromObjectIndexSnapshot(snapshot);
  const transactionSource: PlatformDatasetKernelSourceRef = {
    provider: "object_index",
    sourceId: "object-index",
    sourceSystem: "platform_object_index",
    runId: snapshot.snapshotId
  };
  const rowEvents = objectIndexTypeSummaryRowEvents(
    snapshot,
    dataset,
    transactionSource,
    schemaGovernance
  );
  const activeView = objectIndexActiveView(snapshot, options.generatedAt, dataset, schemaGovernance);
  const transaction = platformDatasetKernelTransactionFromProvider("object_index", {
    transactionId: snapshot.snapshotId,
    dataset,
    operation: "snapshot",
    status: "committed",
    committedAt: snapshot.indexedAt,
    createdAt: snapshot.indexedAt,
    actor: "system:object_index",
    source: transactionSource,
    metrics: {
      rowCount: rowEvents.length
    },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "object_index",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents,
    activeView,
    schemaGovernance,
    lineage: platformDatasetKernelLineageFromDataset({
      dataset,
      upstream: [transaction.source],
      evidence: [
        `object-index-snapshot:${snapshot.snapshotId}`,
        `object-index-row-count:${snapshot.totalObjects}`,
        `object-index-rows-anchored-by-snapshot:${snapshot.snapshotId}`
      ]
    })
  }));
}

export function platformDatasetKernelSchemaGovernanceFromObjectIndexSnapshot(
  snapshot: PlatformDatasetKernelObjectIndexSnapshotInput
): PlatformDatasetKernelSchemaGovernance {
  const fieldFingerprint = objectIndexSchemaFingerprint(snapshot.objectTypes);
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: objectIndexSchemaDigest(snapshot),
    schemaVersion: "object-index.v1",
    fieldFingerprint,
    reviewState: "object_index_schema_tracked",
    changeStatus: "unchanged",
    evidence: [
      `object-index-schema:${snapshot.snapshotId}`,
      fieldFingerprint
    ]
  });
}

export function platformDatasetKernelReadModelFromObjectProviders(
  providers: PlatformObjectProviderMetadata[],
  options: { generatedAt: string }
): PlatformDatasetKernelLineageReadModel | undefined {
  return platformDatasetKernelReadModelFromMetadata({
    generatedAt: options.generatedAt,
    provider: "object_index",
    metadata: providers.map(platformDatasetKernelMetadataFromObjectProvider)
  });
}

export function platformDatasetKernelReadModelFromGlobalSearchResults(
  results: Array<{ raw?: unknown }>,
  options: { generatedAt: string }
): PlatformDatasetKernelLineageReadModel | undefined {
  return platformDatasetKernelReadModelFromMetadata({
    generatedAt: options.generatedAt,
    provider: "global_search",
    metadata: results.map(platformDatasetKernelMetadataFromGlobalSearchResult)
  });
}

export function platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot(
  snapshot: PlatformDatasetKernelGlobalSearchSnapshotInput,
  documents: PlatformDatasetKernelGlobalSearchDocumentInput[],
  options: { generatedAt: string }
): PlatformDatasetKernelTransactionProjectionReadModel {
  const dataset = { datasetId: "global-search" };
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromGlobalSearchSnapshot(snapshot, documents);
  const transactionSource: PlatformDatasetKernelSourceRef = {
    provider: "global_search",
    sourceId: "global-search",
    sourceSystem: "platform_global_search",
    runId: snapshot.snapshotId
  };
  const rowEvents = globalSearchDocumentKindSummaryRowEvents(
    snapshot,
    documents,
    dataset,
    transactionSource,
    schemaGovernance
  );
  const contentDigest = globalSearchActiveViewContentDigest(snapshot, documents);
  const activeView = platformDatasetKernelActiveView({
    dataset,
    viewId: "global-search:active-view",
    transactionId: snapshot.snapshotId,
    transactionCommittedAt: snapshot.generatedAt,
    rowCount: snapshot.documentCount,
    contentDigest,
    schemaDigest: schemaGovernance.schemaDigest,
    generatedAt: options.generatedAt
  });
  const transaction = platformDatasetKernelTransactionFromProvider("global_search", {
    transactionId: snapshot.snapshotId,
    dataset,
    operation: "snapshot",
    status: "committed",
    committedAt: snapshot.generatedAt,
    createdAt: snapshot.generatedAt,
    actor: "system:global_search",
    source: transactionSource,
    metrics: {
      rowCount: rowEvents.length
    },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "global_search",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents,
    activeView,
    schemaGovernance,
    lineage: platformDatasetKernelLineageFromDataset({
      dataset,
      upstream: [transaction.source],
      evidence: [`global-search-snapshot:${snapshot.snapshotId}`, contentDigest]
    })
  }));
}

export function platformDatasetKernelSchemaGovernanceFromGlobalSearchSnapshot(
  snapshot: PlatformDatasetKernelGlobalSearchSnapshotInput,
  documents: PlatformDatasetKernelGlobalSearchDocumentInput[]
): PlatformDatasetKernelSchemaGovernance {
  const fieldFingerprint = globalSearchSchemaFingerprint(documents);
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: [
      "global-search",
      snapshot.documentCount,
      fieldFingerprint
    ].join(":"),
    schemaVersion: "global-search.v1",
    fieldFingerprint,
    reviewState: "global_search_schema_tracked",
    changeStatus: "unchanged",
    evidence: [
      `global-search-schema:${snapshot.snapshotId}`,
      ...globalSearchSchemaEntries(documents).map((entry) => `global-search-document-kind:${entry}`)
    ]
  });
}

export function platformDatasetKernelReadModelFromAssetGraphNodes(
  nodes: Array<{ kernel?: PlatformDatasetKernelMetadata }>,
  options: { generatedAt: string }
): PlatformDatasetKernelLineageReadModel | undefined {
  return platformDatasetKernelReadModelFromMetadata({
    generatedAt: options.generatedAt,
    provider: "asset_graph",
    metadata: nodes.map((node) => node.kernel)
  });
}

export function platformDatasetKernelReadModelFromOntologyProjectionResources(
  resources: Array<{ kernel?: PlatformDatasetKernelMetadata }>,
  options: { generatedAt: string }
): PlatformDatasetKernelLineageReadModel | undefined {
  return platformDatasetKernelReadModelFromMetadata({
    generatedAt: options.generatedAt,
    provider: "ontology_projection",
    metadata: resources.map((resource) => resource.kernel)
  });
}

export function platformDatasetKernelMetadataFromObjectIndexRecord(
  record: { properties: Record<string, unknown> }
): PlatformDatasetKernelMetadata | undefined {
  return platformDatasetKernelMetadataFromUnknown(record.properties.kernel);
}

export function platformDatasetKernelMetadataFromGlobalSearchResult(
  result: { raw?: unknown }
): PlatformDatasetKernelMetadata | undefined {
  if (!isRecord(result.raw)) return undefined;
  return platformDatasetKernelMetadataFromUnknown(result.raw.kernel);
}

export function platformDatasetKernelLineageFromObjectProvider(
  provider: PlatformObjectProviderMetadata
): PlatformDatasetKernelLineageContract | undefined {
  const lineage = provider.lineage;
  if (!lineage) return undefined;
  const upstream: PlatformDatasetKernelSourceRef[] = [];
  if (lineage.dataConnectionSourceId) {
    upstream.push({
      provider: "object_index",
      sourceId: lineage.dataConnectionSourceId,
      ...(lineage.sourceInstanceId ? { sourceInstanceId: lineage.sourceInstanceId } : {}),
      ...(lineage.pluginId ? { sourceSystem: lineage.pluginId } : {}),
      ...(lineage.latestSyncSnapshotId ? { runId: lineage.latestSyncSnapshotId } : {})
    });
  }
  for (const syncId of lineage.syncIds ?? []) {
    upstream.push({
      provider: "object_index",
      sourceId: syncId,
      ...(lineage.pluginId ? { sourceSystem: lineage.pluginId } : {}),
      ...(lineage.sourceInstanceId ? { sourceInstanceId: lineage.sourceInstanceId } : {})
    });
  }
  return platformDatasetKernelLineageFromDataset({
    dataset: {
      datasetId: provider.dataSourceId,
      objectTypeId: provider.objectTypeId
    },
    upstream,
    evidence: [
      `object-provider:${provider.id}`,
      ...(lineage.dataConnectionSourceId ? [`data-connection-source:${lineage.dataConnectionSourceId}`] : []),
      ...(lineage.sourceInstanceId ? [`data-connection-source-instance:${lineage.sourceInstanceId}`] : []),
      ...(lineage.syncIds ?? []).map((syncId) => `data-connection-sync:${syncId}`),
      ...(lineage.latestSyncSnapshotId ? [`data-connection-sync-snapshot:${lineage.latestSyncSnapshotId}`] : []),
      ...(lineage.providerVersion ? [`object-provider-version:${lineage.providerVersion}`] : []),
      ...(lineage.pluginId ? [`plugin:${lineage.pluginId}`] : [])
    ]
  });
}

export function platformDatasetKernelMetadataFromObjectProvider(
  provider: PlatformObjectProviderMetadata
): PlatformDatasetKernelLineageMetadata | undefined {
  const lineage = platformDatasetKernelLineageFromObjectProvider(provider);
  if (!lineage) return undefined;
  return platformDatasetKernelLineageMetadataFromProvider("object_index", {
    lineage
  });
}

function objectIndexTypeSummaryRowEvents(
  snapshot: PlatformDatasetKernelObjectIndexSnapshotInput,
  dataset: PlatformDatasetKernelActiveView["dataset"],
  source: PlatformDatasetKernelSourceRef,
  schemaGovernance: PlatformDatasetKernelSchemaGovernance
): PlatformDatasetKernelRowEvent[] {
  const rowEvents: PlatformDatasetKernelRowEvent[] = [];
  const objectTypes = Object.entries(snapshot.objectTypes).sort(([left], [right]) => left.localeCompare(right));
  for (const [objectTypeId, objectCount] of objectTypes) {
    rowEvents.push(platformDatasetKernelRowEventFromProvider("object_index", {
      eventId: `object-index:${snapshot.snapshotId}:object-type:${objectTypeId}`,
      rowId: `object-type:${objectTypeId}`,
      dataset,
      operation: "upsert",
      transactionId: snapshot.snapshotId,
      sourcePrimaryKey: `object-type:${objectTypeId}`,
      contentDigest: platformDatasetKernelFixedValueDigest("object-index-object-type-row", [
        snapshot.snapshotId,
        objectTypeId,
        objectCount
      ]),
      payload: {
        objectTypeId,
        objectCount,
        snapshotId: snapshot.snapshotId
      },
      committedAt: snapshot.indexedAt,
      diagnostics: [],
      source,
      schemaGovernanceReference: {
        kind: "platform_dataset_kernel_schema_governance_reference",
        tableId: schemaGovernance.tableId!,
        recordId: schemaGovernance.recordId!,
        schemaDigest: schemaGovernance.schemaDigest!
      },
      lineage: platformDatasetKernelLineageFromDataset({
        dataset,
        upstream: [source],
        evidence: [`object-index-object-type:${objectTypeId}`]
      })
    }));
  }
  return rowEvents;
}

function objectIndexActiveView(
  snapshot: PlatformDatasetKernelObjectIndexSnapshotInput,
  generatedAt: string,
  dataset: PlatformDatasetKernelActiveView["dataset"],
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance
): PlatformDatasetKernelActiveView {
  return platformDatasetKernelActiveView({
    dataset,
    viewId: "object-index:active-view",
    transactionId: snapshot.snapshotId,
    transactionCommittedAt: snapshot.indexedAt,
    rowCount: snapshot.totalObjects,
    contentDigest: objectIndexActiveViewContentDigest(snapshot),
    ...(schemaGovernance?.schemaDigest ? { schemaDigest: schemaGovernance.schemaDigest } : {}),
    generatedAt
  });
}

function objectIndexActiveViewContentDigest(snapshot: PlatformDatasetKernelObjectIndexSnapshotInput): string {
  return platformDatasetKernelFixedValueDigest("object-index-active-view", [
    "object-index-active-view",
    snapshot.snapshotId,
    snapshot.totalObjects,
    snapshot.totalLinks,
    objectIndexSchemaFingerprint(snapshot.objectTypes)
  ]);
}

function objectIndexSchemaDigest(snapshot: PlatformDatasetKernelObjectIndexSnapshotInput): string {
  return platformDatasetKernelFixedValueDigest("object-index-schema", [
    "object-index",
    snapshot.totalObjects,
    snapshot.totalLinks,
    objectIndexSchemaFingerprint(snapshot.objectTypes)
  ]);
}

function objectIndexSchemaFingerprint(objectTypes: Record<string, number>): string {
  if (!Object.keys(objectTypes).length) return "object-index:empty";
  return platformDatasetKernelFixedCollectionDigest("object-index-schema-fields", objectIndexTypeEntries(objectTypes));
}

function* objectIndexTypeEntries(objectTypes: Record<string, number>): Generator<unknown> {
  for (const [objectTypeId, count] of Object.entries(objectTypes)) yield [objectTypeId, count];
}

function globalSearchDocumentKindSummaryRowEvents(
  snapshot: PlatformDatasetKernelGlobalSearchSnapshotInput,
  documents: PlatformDatasetKernelGlobalSearchDocumentInput[],
  dataset: PlatformDatasetKernelActiveView["dataset"],
  source: PlatformDatasetKernelSourceRef,
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance
): PlatformDatasetKernelRowEvent[] {
  const counts = new Map<string, { kind: string; resourceType: string; count: number }>();
  for (const document of documents) {
    const resourceType = document.resourceType ?? "document";
    const key = globalSearchDocumentKindKey(document.kind, resourceType);
    const current = counts.get(key);
    if (current) current.count += 1;
    else counts.set(key, { kind: document.kind, resourceType, count: 1 });
  }
  return [...counts.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, summary]) => platformDatasetKernelRowEventFromProvider("global_search", {
      eventId: `global-search:${snapshot.snapshotId}:document-kind:${key}`,
      rowId: `document-kind:${key}`,
      dataset,
      operation: "upsert",
      transactionId: snapshot.snapshotId,
      sourcePrimaryKey: `document-kind:${key}`,
      contentDigest: platformDatasetKernelFixedValueDigest("global-search-document-kind-row", [
        snapshot.snapshotId,
        summary.kind,
        summary.resourceType,
        summary.count
      ]),
      payload: {
        documentKind: summary.kind,
        resourceType: summary.resourceType,
        documentCount: summary.count,
        snapshotId: snapshot.snapshotId
      },
      committedAt: snapshot.generatedAt,
      diagnostics: [],
      source,
      ...(schemaGovernance ? { schemaGovernance } : {}),
      lineage: platformDatasetKernelLineageFromDataset({
        dataset,
        upstream: [source],
        evidence: [`global-search-document-kind:${key}`]
      })
    }));
}

function globalSearchSchemaFingerprint(documents: PlatformDatasetKernelGlobalSearchDocumentInput[]): string {
  const entries = globalSearchSchemaEntries(documents);
  return entries.length ? entries.join("|") : "global-search:empty";
}

function globalSearchSchemaEntries(documents: PlatformDatasetKernelGlobalSearchDocumentInput[]): string[] {
  const entries = new Set<string>();
  for (const document of documents) {
    entries.add(globalSearchDocumentKindKey(document.kind, document.resourceType ?? "document"));
  }
  return [...entries].sort();
}

function globalSearchDocumentKindKey(kind: string, resourceType: string): string {
  return [kind, resourceType].join(":");
}

function globalSearchActiveViewContentDigest(
  snapshot: PlatformDatasetKernelGlobalSearchSnapshotInput,
  documents: PlatformDatasetKernelGlobalSearchDocumentInput[]
): string {
  return platformDatasetKernelFixedCollectionDigest(
    "global-search-active-view",
    globalSearchDigestEntries(snapshot, documents)
  );
}

function* globalSearchDigestEntries(
  snapshot: PlatformDatasetKernelGlobalSearchSnapshotInput,
  documents: PlatformDatasetKernelGlobalSearchDocumentInput[]
): Generator<unknown> {
  yield ["snapshot", snapshot.snapshotId, snapshot.documentCount];
  for (const document of documents) yield [
    "document",
    document.documentId,
    document.kind,
    document.resourceType ?? "document",
    document
  ];
}

function platformDatasetKernelReadModelFromMetadata(options: {
  generatedAt: string;
  provider: PlatformDatasetKernelProvider;
  metadata: Array<PlatformDatasetKernelMetadata | undefined>;
}): PlatformDatasetKernelLineageReadModel | undefined {
  return platformDatasetKernelLineageReadModelFromKernelMetadata(options.provider, {
    generatedAt: options.generatedAt,
    metadata: options.metadata
  });
}

function platformDatasetKernelMetadataFromUnknown(value: unknown): PlatformDatasetKernelMetadata | undefined {
  if (!isRecord(value)) return undefined;
  return value as unknown as PlatformDatasetKernelMetadata;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function platformDatasetKernelLineageFromOntologyProjection(options: {
  datasetId: string;
  objectTypeId?: string;
  sourceId: string;
  sourceSystem?: string;
  mirrorId?: string;
  runId?: string;
  evidence?: string[];
}): PlatformDatasetKernelLineageContract {
  return platformDatasetKernelLineageFromDataset({
    dataset: {
      datasetId: options.datasetId,
      ...(options.objectTypeId ? { objectTypeId: options.objectTypeId } : {})
    },
    upstream: [{
      provider: "ontology_projection",
      sourceId: options.sourceId,
      ...(options.sourceSystem ? { sourceSystem: options.sourceSystem } : {}),
      ...(options.mirrorId ? { mirrorId: options.mirrorId } : {}),
      ...(options.runId ? { runId: options.runId } : {})
    }],
    evidence: options.evidence ?? [`ontology-projection:${options.sourceId}`]
  });
}

export function platformDatasetKernelMetadataFromOntologyProjection(
  options: Parameters<typeof platformDatasetKernelLineageFromOntologyProjection>[0]
): PlatformDatasetKernelLineageMetadata {
  return platformDatasetKernelLineageMetadataFromProvider("ontology_projection", {
    lineage: platformDatasetKernelLineageFromOntologyProjection(options)
  });
}

/** Provider contract identity for historical object replay primitive writers. */
export function platformDatasetKernelObjectReplayContractMetadata(): PlatformDatasetKernelMetadata {
  return { contractVersion: PLATFORM_DATASET_KERNEL_VERSION };
}
