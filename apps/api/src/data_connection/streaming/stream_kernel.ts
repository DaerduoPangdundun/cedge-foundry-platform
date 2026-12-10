import { createHash, randomUUID } from "node:crypto";
import type {
  DataConnectionContinuousCheckpointKind,
  DataConnectionStreamArchiveManifestRecord,
  DataConnectionStreamDefinitionRecord,
  DataConnectionStreamPartitionCheckpointRecord,
  DataConnectionStreamRecord,
  DataConnectionStreamRecordPage,
  DataConnectionStreamReplayPage,
  DataConnectionStreamSchemaField,
  DataConnectionStreamStatus
} from "#shared/data-connection";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import { requireDataConnectionTenantScope } from "../scope/project_scope.js";
import type { DataConnectionStreamRecordPageOptions } from "../storage/data_connection_stream_persistence.js";
import { compareDataConnectionSourceCheckpoints } from "./stream_checkpoint_order.js";

const STREAM_RESOURCE_TYPE = "stream";
const STREAM_RESOURCE_METADATA_KIND = "data_connection_stream";
const STREAM_RESOURCE_METADATA_VERSION = 1;
export const DATA_CONNECTION_STREAM_MAX_APPEND_RECORDS = 10_000;
export const DATA_CONNECTION_STREAM_MAX_RECORD_PAYLOAD_BYTES = 256 * 1024;
export const DATA_CONNECTION_STREAM_MAX_APPEND_BYTES = 16 * 1024 * 1024;
export const DATA_CONNECTION_STREAM_MAX_ARCHIVE_RECORDS = 100;
export const DATA_CONNECTION_STREAM_MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
export const DATA_CONNECTION_STREAM_MAX_ARCHIVE_LINE_BYTES = 1024 * 1024;

export function dataConnectionStreamArchiveCollection(scope: {
  organizationId: string;
  spaceId: string;
}, namespace: string): string {
  const digest = createHash("sha256")
    .update(scope.organizationId)
    .update("\u0000")
    .update(scope.spaceId)
    .update("\u0000")
    .update(namespace)
    .digest("hex")
    .slice(0, 24);
  return `data-connection-stream-archives-${digest}`;
}
const SUPPORTED_SCHEMA_TYPES = new Set([
  "string",
  "boolean",
  "integer",
  "long",
  "float",
  "double",
  "timestamp",
  "date",
  "json"
]);

export interface DataConnectionStreamKernelOptions {
  persistence: PlatformPersistenceService;
  namespace: string;
  blobStore?: PlatformBlobStore;
  clock?: () => Date;
  idFactory?: () => string;
}

export interface DataConnectionProjectStreamCreateRequest {
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  sourceId: string;
  syncId?: string;
  sourceBinding: DataConnectionStreamDefinitionRecord["sourceBinding"];
  name: string;
  actor: string;
  partitionCount: number;
  compression: DataConnectionStreamDefinitionRecord["compression"];
  schemaMode: DataConnectionStreamDefinitionRecord["schemaMode"];
  schema: DataConnectionStreamSchemaField[];
  hotRetentionSeconds: number;
  streamId?: string;
  resourceId?: string;
}

export interface DataConnectionStreamAppendInput {
  partitionId: number;
  checkpointKind: DataConnectionContinuousCheckpointKind;
  checkpointScope?: string;
  sourceCheckpoint: string;
  sourceEventId?: string;
  payload: Record<string, unknown>;
  receivedAt?: string;
}

export interface DataConnectionStreamAppendRequest {
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  streamId: string;
  records: DataConnectionStreamAppendInput[];
}

export interface DataConnectionStreamReadRequest {
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  streamId: string;
  partitionId?: number;
  checkpointScope?: string;
  storageTier?: DataConnectionStreamRecord["storageTier"];
  sourcePositions?: DataConnectionStreamRecordPageOptions["sourcePositions"];
  receivedAtOrAfter?: string;
  receivedAtBefore?: string;
  limit?: number;
  cursor?: NonNullable<DataConnectionStreamRecordPage["page"]["nextCursor"]>;
}

export interface DataConnectionStreamReplayRequest {
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  streamId: string;
  partitionId?: number;
  checkpointScope?: string;
  storageTier?: DataConnectionStreamRecord["storageTier"];
  limit?: number;
  cursor?: NonNullable<DataConnectionStreamReplayPage["page"]["nextCursor"]>;
}

export interface DataConnectionProjectStreamsRequest {
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  sourceId?: string;
  syncId?: string;
}

export interface DataConnectionStreamStatusRequest {
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  streamId: string;
  status: DataConnectionStreamStatus;
  actor: string;
}

export interface DataConnectionStreamArchiveRequest {
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  streamId: string;
  limit?: number;
}

export interface DataConnectionStreamKernel {
  createProjectStream(request: DataConnectionProjectStreamCreateRequest): Promise<{
    definition: DataConnectionStreamDefinitionRecord;
    resource: PlatformProjectResourceRecord;
  }>;
  setStatus(request: DataConnectionStreamStatusRequest): Promise<DataConnectionStreamDefinitionRecord>;
  append(request: DataConnectionStreamAppendRequest): Promise<{
    records: DataConnectionStreamRecord[];
    checkpoints: DataConnectionStreamPartitionCheckpointRecord[];
  }>;
  listProjectStreams(request: DataConnectionProjectStreamsRequest): Promise<DataConnectionStreamDefinitionRecord[]>;
  read(request: DataConnectionStreamReadRequest): Promise<DataConnectionStreamRecordPage>;
  replay(request: DataConnectionStreamReplayRequest): Promise<DataConnectionStreamReplayPage>;
  listArchives(
    request: Omit<DataConnectionStreamArchiveRequest, "limit">
  ): Promise<DataConnectionStreamArchiveManifestRecord[]>;
  archive(request: DataConnectionStreamArchiveRequest): Promise<DataConnectionStreamArchiveManifestRecord | null>;
}

export function createDataConnectionStreamKernel(
  options: DataConnectionStreamKernelOptions
): DataConnectionStreamKernel {
  const clock = options.clock ?? (() => new Date());
  const idFactory = options.idFactory ?? randomUUID;
  const streamPersistence = requireStreamPersistence(options.persistence);
  const projectPersistence = requireProjectPersistence(options.persistence);

  return {
    createProjectStream: async (request) => {
      const tenant = requireDataConnectionTenantScope(request);
      validateCreateRequest(request);
      const project = await projectPersistence.getProject(
        options.namespace,
        request.projectId,
        tenant
      );
      if (!project || project.status !== "active") {
        throw new Error(`active project not found: ${request.projectId}`);
      }

      const streamId = requiredIdentifier(request.streamId ?? idFactory(), "streamId");
      const resourceId = requiredIdentifier(request.resourceId ?? idFactory(), "resourceId");
      const syncId = requiredIdentifier(request.syncId ?? idFactory(), "syncId");
      const [existingDefinition, existingResource] = await Promise.all([
        streamPersistence.getDefinition(options.namespace, streamId, {
          ...tenant,
          projectId: request.projectId
        }),
        projectPersistence.getResource(
          options.namespace,
          request.projectId,
          resourceId,
          tenant
        )
      ]);
      if (existingDefinition || existingResource) {
        throw new Error("stream or project resource identity already exists");
      }

      const now = clock().toISOString();
      const sourceBinding = normalizedSourceBinding(request.sourceBinding);
      const definition: DataConnectionStreamDefinitionRecord = {
        streamId,
        projectId: request.projectId,
        resourceId,
        sourceId: request.sourceId.trim(),
        syncId,
        sourceBinding,
        name: request.name.trim(),
        status: "configured",
        partitionCount: request.partitionCount,
        compression: request.compression,
        schemaMode: request.schemaMode,
        schemaDigest: streamSchemaDigest(request.schema),
        schema: request.schema.map((field) => ({ ...field, name: field.name.trim(), type: field.type.trim() })),
        hotRetentionSeconds: request.hotRetentionSeconds,
        createdAt: now,
        updatedAt: now
      };
      const resource = projectStreamResource(definition, request.actor.trim());
      const operations: PlatformPersistenceWriteOperation[] = [
        {
          kind: "project-resource.upsert",
          namespace: options.namespace,
          ...tenant,
          resource,
          expectedUpdatedAt: null
        },
        {
          kind: "data-connection.stream-definition.upsert",
          namespace: options.namespace,
          ...tenant,
          definition
        }
      ];
      await options.persistence.writeBatch(operations);
      return { definition, resource };
    },

    setStatus: async (request) => {
      const tenant = requireDataConnectionTenantScope(request);
      const definition = await streamPersistence.getDefinition(
        options.namespace,
        request.streamId,
        { ...tenant, projectId: request.projectId }
      );
      if (!definition) throw new Error(`stream definition not found: ${request.streamId}`);
      assertStreamTransition(definition.status, request.status);
      const resource = await projectPersistence.getResource(
        options.namespace,
        request.projectId,
        definition.resourceId,
        tenant
      );
      if (!resource || resource.resourceType !== STREAM_RESOURCE_TYPE) {
        throw new Error(`stream project resource not found: ${definition.resourceId}`);
      }
      const updatedAt = clock().toISOString();
      const updatedDefinition = { ...definition, status: request.status, updatedAt };
      const updatedResource: PlatformProjectResourceRecord = {
        ...resource,
        status: request.status === "stopped" ? "archived" : "active",
        updatedAt,
        updatedBy: request.actor.trim(),
        metadata: {
          ...(resource.metadata ?? {}),
          dataConnection: streamResourceMetadata(updatedDefinition)
        }
      };
      await options.persistence.writeBatch([
        {
          kind: "project-resource.upsert",
          namespace: options.namespace,
          ...tenant,
          resource: updatedResource,
          expectedUpdatedAt: resource.updatedAt
        },
        {
          kind: "data-connection.stream-definition.upsert",
          namespace: options.namespace,
          ...tenant,
          definition: updatedDefinition
        }
      ]);
      return updatedDefinition;
    },

    append: async (request) => {
      const tenant = requireDataConnectionTenantScope(request);
      if (request.records.length === 0) throw new Error("stream append requires at least one record");
      if (request.records.length > DATA_CONNECTION_STREAM_MAX_APPEND_RECORDS) {
        throw new Error(`stream append exceeds ${DATA_CONNECTION_STREAM_MAX_APPEND_RECORDS} records`);
      }
      const definition = await streamPersistence.getDefinition(
        options.namespace,
        request.streamId,
        { ...tenant, projectId: request.projectId }
      );
      if (!definition) throw new Error(`stream definition not found: ${request.streamId}`);
      if (definition.status !== "running") {
        throw new Error(`stream is not running: ${request.streamId}`);
      }

      const seenPositions = new Set<string>();
      const lastPositionByScope = new Map<string, DataConnectionStreamAppendInput>();
      let appendPayloadBytes = 0;
      const records = request.records.map((input) => {
        validateAppendInput(definition, input);
        const payloadBytes = serializedJsonBytes(input.payload, "stream record payload");
        if (payloadBytes > DATA_CONNECTION_STREAM_MAX_RECORD_PAYLOAD_BYTES) {
          throw new Error(
            `stream record payload exceeds ${DATA_CONNECTION_STREAM_MAX_RECORD_PAYLOAD_BYTES} bytes`
          );
        }
        appendPayloadBytes += payloadBytes;
        if (appendPayloadBytes > DATA_CONNECTION_STREAM_MAX_APPEND_BYTES) {
          throw new Error(`stream append exceeds ${DATA_CONNECTION_STREAM_MAX_APPEND_BYTES} payload bytes`);
        }
        const checkpointScope = normalizedCheckpointComponent(input.checkpointScope, "checkpointScope");
        const sourceEventId = normalizedCheckpointComponent(input.sourceEventId, "sourceEventId");
        validateAppendOrder(input, checkpointScope, sourceEventId, lastPositionByScope, seenPositions);
        const receivedAt = input.receivedAt ?? clock().toISOString();
        return {
          recordId: streamRecordId(definition.streamId, input),
          streamId: definition.streamId,
          projectId: definition.projectId,
          resourceId: definition.resourceId,
          sourceId: definition.sourceId,
          syncId: definition.syncId,
          partitionId: input.partitionId,
          checkpointKind: input.checkpointKind,
          ...(checkpointScope ? { checkpointScope } : {}),
          sourceCheckpoint: input.sourceCheckpoint.trim(),
          ...(sourceEventId ? { sourceEventId } : {}),
          schemaDigest: definition.schemaDigest,
          payload: structuredClone(input.payload),
          storageTier: "hot" as const,
          receivedAt
        };
      });
      const lastRecordByPartition = new Map<string, DataConnectionStreamRecord>();
      for (const record of records) {
        lastRecordByPartition.set(streamCheckpointScopeKey(record.partitionId, record.checkpointScope), record);
      }
      const updatedAt = clock().toISOString();
      const checkpoints = [...lastRecordByPartition.values()].map((record) => ({
        streamId: definition.streamId,
        projectId: definition.projectId,
        resourceId: definition.resourceId,
        sourceId: definition.sourceId,
        syncId: definition.syncId,
        partitionId: record.partitionId,
        checkpointKind: record.checkpointKind,
        ...(record.checkpointScope ? { checkpointScope: record.checkpointScope } : {}),
        sourceCheckpoint: record.sourceCheckpoint,
        status: "ready" as const,
        consecutiveFailures: 0,
        updatedAt
      }));
      await options.persistence.writeBatch([{
        kind: "data-connection.stream-records.append",
        namespace: options.namespace,
        ...tenant,
        records,
        checkpoints
      }]);
      return { records, checkpoints };
    },

    listProjectStreams: async (request) => {
      const tenant = requireDataConnectionTenantScope(request);
      return streamPersistence.listDefinitions(options.namespace, {
        ...tenant,
        projectId: request.projectId,
        ...(request.sourceId?.trim() ? { sourceId: request.sourceId.trim() } : {}),
        ...(request.syncId?.trim() ? { syncId: request.syncId.trim() } : {})
      });
    },

    read: async (request) => {
      const tenant = requireDataConnectionTenantScope(request);
      const definition = await streamPersistence.getDefinition(
        options.namespace,
        request.streamId,
        { ...tenant, projectId: request.projectId }
      );
      if (!definition) throw new Error(`stream definition not found: ${request.streamId}`);
      const page = await streamPersistence.listRecordsPage(options.namespace, {
        ...tenant,
        projectId: request.projectId,
        streamId: request.streamId,
        ...(request.partitionId === undefined ? {} : { partitionId: request.partitionId }),
        ...(request.checkpointScope === undefined ? {} : { checkpointScope: request.checkpointScope.trim() }),
        ...(request.storageTier ? { storageTier: request.storageTier } : {}),
        ...(request.sourcePositions ? { sourcePositions: request.sourcePositions } : {}),
        ...(request.receivedAtOrAfter ? { receivedAtOrAfter: request.receivedAtOrAfter } : {}),
        ...(request.receivedAtBefore ? { receivedAtBefore: request.receivedAtBefore } : {}),
        ...(request.limit === undefined ? {} : { limit: request.limit }),
        ...(request.cursor ? { cursor: request.cursor } : {})
      });
      return hydrateArchivedRecords(
        page,
        options.blobStore,
        streamPersistence,
        options.namespace,
        { ...tenant, projectId: request.projectId, streamId: request.streamId }
      );
    },

    replay: async (request) => {
      const tenant = requireDataConnectionTenantScope(request);
      const definition = await streamPersistence.getDefinition(
        options.namespace,
        request.streamId,
        { ...tenant, projectId: request.projectId }
      );
      if (!definition) throw new Error(`stream definition not found: ${request.streamId}`);
      const page = await streamPersistence.listReplayPage(options.namespace, {
        ...tenant,
        projectId: request.projectId,
        streamId: request.streamId,
        ...(request.partitionId === undefined ? {} : { partitionId: request.partitionId }),
        ...(request.checkpointScope === undefined ? {} : { checkpointScope: request.checkpointScope.trim() }),
        ...(request.storageTier ? { storageTier: request.storageTier } : {}),
        ...(request.limit === undefined ? {} : { limit: request.limit }),
        ...(request.cursor ? { cursor: request.cursor } : {})
      });
      return hydrateArchivedRecords(
        page,
        options.blobStore,
        streamPersistence,
        options.namespace,
        { ...tenant, projectId: request.projectId, streamId: request.streamId }
      );
    },

    listArchives: async (request) => {
      const tenant = requireDataConnectionTenantScope(request);
      const definition = await streamPersistence.getDefinition(
        options.namespace,
        request.streamId,
        { ...tenant, projectId: request.projectId }
      );
      if (!definition) throw new Error(`stream definition not found: ${request.streamId}`);
      return streamPersistence.listArchiveManifests(options.namespace, {
        ...tenant,
        projectId: request.projectId,
        streamId: request.streamId
      });
    },

    archive: async (request) => {
      const tenant = requireDataConnectionTenantScope(request);
      if (!options.blobStore) throw new Error("Stream cold storage requires a platform blob store");
      if (!options.blobStore.writeStream) {
        throw new Error("Stream cold storage requires bounded-memory Blob streaming writes");
      }
      const definition = await streamPersistence.getDefinition(
        options.namespace,
        request.streamId,
        { ...tenant, projectId: request.projectId }
      );
      if (!definition) throw new Error(`stream definition not found: ${request.streamId}`);
      const archivedAt = clock().toISOString();
      const cutoff = new Date(
        Date.parse(archivedAt) - definition.hotRetentionSeconds * 1000
      ).toISOString();
      const page = await streamPersistence.listRecordsPage(options.namespace, {
        ...tenant,
        projectId: request.projectId,
        streamId: request.streamId,
        storageTier: "hot",
        receivedAtBefore: cutoff,
        limit: Math.max(
          1,
          Math.min(DATA_CONNECTION_STREAM_MAX_ARCHIVE_RECORDS, Math.floor(request.limit ?? DATA_CONNECTION_STREAM_MAX_ARCHIVE_RECORDS))
        )
      });
      if (!page.items.length) return null;
      const blob = await options.blobStore.writeStream({
        collection: dataConnectionStreamArchiveCollection(tenant, options.namespace),
        content: streamArchiveJsonLines(page.items),
        fileName: `${definition.streamId}-${archivedAt}.jsonl`,
        mediaType: "application/x-ndjson",
        metadata: {
          kind: "data_connection_stream_archive",
          organizationId: tenant.organizationId,
          spaceId: tenant.spaceId,
          namespace: options.namespace,
          projectId: definition.projectId,
          streamId: definition.streamId,
          recordCount: page.items.length
        }
      });
      const receivedTimes = page.items.map((record) => record.receivedAt).sort();
      const manifest: DataConnectionStreamArchiveManifestRecord = {
        archiveId: `stream-archive-${blob.sha256}`,
        streamId: definition.streamId,
        projectId: definition.projectId,
        resourceId: definition.resourceId,
        sourceId: definition.sourceId,
        syncId: definition.syncId,
        blobRef: blob.blobRef,
        blobBackend: blob.backend,
        format: "jsonl_v1",
        sha256: blob.sha256,
        sizeBytes: blob.sizeBytes,
        recordCount: page.items.length,
        firstReceivedAt: receivedTimes[0]!,
        lastReceivedAt: receivedTimes.at(-1)!,
        createdAt: archivedAt
      };
      try {
        await options.persistence.writeBatch([{
          kind: "data-connection.stream-records.archive",
          namespace: options.namespace,
          ...tenant,
          projectId: request.projectId,
          streamId: request.streamId,
          recordIds: page.items.map((record) => record.recordId),
          archivedAt,
          manifest
        }]);
      } catch (error) {
        const committed = await reconcileAmbiguousStreamArchiveCommit(
          streamPersistence,
          options.namespace,
          manifest,
          { ...tenant, projectId: request.projectId, streamId: request.streamId }
        );
        if (committed) return committed;
        await options.blobStore.delete(blob.blobRef);
        throw error;
      }
      return manifest;
    }
  };
}

async function hydrateArchivedRecords<TPage extends { items: DataConnectionStreamRecord[] }>(
  page: TPage,
  blobStore: PlatformBlobStore | undefined,
  persistence: NonNullable<PlatformPersistenceService["dataConnectionStream"]>,
  namespace: string,
  scope: {
    organizationId: string;
    spaceId: string;
    projectId: string;
    streamId: string;
  }
): Promise<TPage> {
  const archived = page.items.filter((record) => record.storageTier === "cold");
  if (!archived.length) return page;
  if (!blobStore) throw new Error("Stream cold records require a platform blob store");
  const byRecordId = new Map<string, DataConnectionStreamRecord>();
  for (const archiveId of new Set(archived.map((record) => record.archiveId))) {
    if (!archiveId) throw new Error("Stream cold record is missing its archive manifest identity");
    const manifest = await persistence.getArchiveManifest(namespace, archiveId, scope);
    if (!manifest) throw new Error(`Stream archive manifest not found: ${archiveId}`);
    const requestedRecordIds = new Set(
      archived.filter((record) => record.archiveId === archiveId).map((record) => record.recordId)
    );
    const records = await readVerifiedStreamArchive(blobStore, manifest, requestedRecordIds);
    for (const record of records) byRecordId.set(record.recordId, record);
  }
  return {
    ...page,
    items: page.items.map((record) => {
      if (record.storageTier !== "cold") return record;
      const archivedRecord = byRecordId.get(record.recordId);
      if (!archivedRecord) {
        throw new Error(`Stream archive record not found: ${record.recordId}`);
      }
      return {
        ...archivedRecord,
        ...(record.appendSequence ? { appendSequence: record.appendSequence } : {}),
        storageTier: "cold",
        archivedAt: record.archivedAt,
        archiveId: record.archiveId
      };
    })
  };
}

async function* streamArchiveJsonLines(
  records: readonly DataConnectionStreamRecord[]
): AsyncIterable<Uint8Array> {
  let totalBytes = 0;
  for (const record of records) {
    const line = Buffer.from(`${JSON.stringify(record)}\n`, "utf8");
    if (line.byteLength > DATA_CONNECTION_STREAM_MAX_ARCHIVE_LINE_BYTES) {
      throw new Error(`stream archive record exceeds ${DATA_CONNECTION_STREAM_MAX_ARCHIVE_LINE_BYTES} bytes`);
    }
    totalBytes += line.byteLength;
    if (totalBytes > DATA_CONNECTION_STREAM_MAX_ARCHIVE_BYTES) {
      throw new Error(`stream archive exceeds ${DATA_CONNECTION_STREAM_MAX_ARCHIVE_BYTES} bytes`);
    }
    yield line;
  }
}

async function readVerifiedStreamArchive(
  blobStore: PlatformBlobStore,
  manifest: DataConnectionStreamArchiveManifestRecord,
  requestedRecordIds: ReadonlySet<string>
): Promise<DataConnectionStreamRecord[]> {
  if (manifest.sizeBytes > DATA_CONNECTION_STREAM_MAX_ARCHIVE_BYTES) {
    throw new Error(`Stream archive exceeds the bounded read limit: ${manifest.archiveId}`);
  }
  const hash = createHash("sha256");
  const selected = new Map<string, DataConnectionStreamRecord>();
  let pending = Buffer.alloc(0);
  let totalBytes = 0;
  let recordCount = 0;
  const consumeLine = (line: Buffer) => {
    if (line.byteLength === 0) return;
    if (line.byteLength > DATA_CONNECTION_STREAM_MAX_ARCHIVE_LINE_BYTES) {
      throw new Error(`Stream archive record exceeds the bounded line limit: ${manifest.archiveId}`);
    }
    let record: DataConnectionStreamRecord;
    try {
      record = JSON.parse(line.toString("utf8")) as DataConnectionStreamRecord;
    } catch (error) {
      throw new Error(`Stream archive integrity check failed: ${manifest.archiveId}`, { cause: error });
    }
    if (
      record.projectId !== manifest.projectId
      || record.streamId !== manifest.streamId
      || record.resourceId !== manifest.resourceId
      || record.sourceId !== manifest.sourceId
      || record.syncId !== manifest.syncId
    ) {
      throw new Error(`Stream archive identity mismatch: ${manifest.archiveId}`);
    }
    recordCount += 1;
    if (requestedRecordIds.has(record.recordId)) selected.set(record.recordId, record);
  };

  for await (const input of blobStore.stream(manifest.blobRef)) {
    const chunk = Buffer.from(input);
    totalBytes += chunk.byteLength;
    if (totalBytes > manifest.sizeBytes || totalBytes > DATA_CONNECTION_STREAM_MAX_ARCHIVE_BYTES) {
      throw new Error(`Stream archive integrity check failed: ${manifest.archiveId}`);
    }
    hash.update(chunk);
    const combined = pending.byteLength ? Buffer.concat([pending, chunk]) : chunk;
    let start = 0;
    for (let newline = combined.indexOf(0x0a, start); newline >= 0; newline = combined.indexOf(0x0a, start)) {
      consumeLine(combined.subarray(start, newline));
      start = newline + 1;
    }
    pending = Buffer.from(combined.subarray(start));
    if (pending.byteLength > DATA_CONNECTION_STREAM_MAX_ARCHIVE_LINE_BYTES) {
      throw new Error(`Stream archive record exceeds the bounded line limit: ${manifest.archiveId}`);
    }
  }
  if (pending.byteLength) consumeLine(pending);
  if (
    totalBytes !== manifest.sizeBytes
    || hash.digest("hex") !== manifest.sha256
    || recordCount !== manifest.recordCount
    || selected.size !== requestedRecordIds.size
  ) {
    throw new Error(`Stream archive integrity check failed: ${manifest.archiveId}`);
  }
  return [...selected.values()];
}

async function reconcileAmbiguousStreamArchiveCommit(
  persistence: NonNullable<PlatformPersistenceService["dataConnectionStream"]>,
  namespace: string,
  expected: DataConnectionStreamArchiveManifestRecord,
  scope: {
    organizationId: string;
    spaceId: string;
    projectId: string;
    streamId: string;
  }
): Promise<DataConnectionStreamArchiveManifestRecord | null> {
  const actual = await persistence.getArchiveManifest(namespace, expected.archiveId, scope);
  if (!actual) return null;
  if (
    actual.blobRef !== expected.blobRef
    || actual.sha256 !== expected.sha256
    || actual.sizeBytes !== expected.sizeBytes
    || actual.recordCount !== expected.recordCount
  ) {
    throw new Error(`Stream archive commit reconciliation mismatch: ${expected.archiveId}`);
  }
  return actual;
}

function serializedJsonBytes(value: unknown, label: string): number {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new Error(`${label} must be JSON serializable`);
  }
  if (serialized === undefined) throw new Error(`${label} must be JSON serializable`);
  return Buffer.byteLength(serialized, "utf8");
}

function requireStreamPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["dataConnectionStream"]> {
  if (!persistence.dataConnectionStream) {
    throw new Error("Data Connection Stream persistence is required");
  }
  return persistence.dataConnectionStream;
}

function requireProjectPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["projectResources"]> {
  if (!persistence.projectResources) {
    throw new Error("project resource persistence is required for Data Connection Streams");
  }
  return persistence.projectResources;
}

function normalizedSourceBinding(
  binding: DataConnectionStreamDefinitionRecord["sourceBinding"]
): DataConnectionStreamDefinitionRecord["sourceBinding"] {
  switch (binding.kind) {
    case "redis_stream":
      return {
        kind: "redis_stream",
        streamKey: binding.streamKey.trim(),
        consumerGroup: binding.consumerGroup.trim()
      };
    case "edge_gateway":
      return {
        kind: "edge_gateway",
        gatewayId: binding.gatewayId.trim(),
        protocol: "https_batch"
      };
    case "postgres_cdc":
      return {
        kind: "postgres_cdc",
        slot: binding.slot.trim(),
        schema: binding.schema.trim(),
        table: binding.table.trim()
      };
  }
}

function validateCreateRequest(request: DataConnectionProjectStreamCreateRequest): void {
  for (const [field, value] of [
    ["projectId", request.projectId],
    ["sourceId", request.sourceId],
    ["name", request.name],
    ["actor", request.actor]
  ] as const) {
    if (!value.trim()) throw new Error(`${field} is required`);
  }
  if (!request.sourceBinding) throw new Error("stream source binding is required");
  if (request.sourceBinding.kind === "redis_stream"
    && (!request.sourceBinding.streamKey?.trim() || !request.sourceBinding.consumerGroup?.trim())) {
    throw new Error("Redis Stream key and consumer group are required");
  }
  if (request.sourceBinding.kind === "edge_gateway"
    && (!request.sourceBinding.gatewayId?.trim() || request.sourceBinding.protocol !== "https_batch")) {
    throw new Error("Edge gateway identity and HTTPS batch protocol are required");
  }
  if (request.sourceBinding.kind === "postgres_cdc" && (
    !request.sourceBinding.slot?.trim()
    || !request.sourceBinding.schema?.trim()
    || !request.sourceBinding.table?.trim()
  )) {
    throw new Error("PostgreSQL CDC slot, schema, and table are required");
  }
  if (!Number.isSafeInteger(request.partitionCount) || request.partitionCount < 1) {
    throw new Error("partitionCount must be a positive integer");
  }
  if ((request.sourceBinding.kind === "redis_stream" || request.sourceBinding.kind === "postgres_cdc")
    && request.partitionCount !== 1) {
    throw new Error(`${request.sourceBinding.kind} bindings use exactly one platform Stream partition`);
  }
  if (!Number.isSafeInteger(request.hotRetentionSeconds) || request.hotRetentionSeconds < 0) {
    throw new Error("hotRetentionSeconds must be a non-negative integer");
  }
  if (request.schema.length === 0) throw new Error("stream schema is required");
  const names = new Set<string>();
  for (const field of request.schema) {
    const name = field.name.trim();
    const type = field.type.trim();
    if (!name || names.has(name)) throw new Error(`invalid or duplicate stream field: ${name}`);
    if (!SUPPORTED_SCHEMA_TYPES.has(type)) throw new Error(`unsupported stream field type: ${type}`);
    names.add(name);
  }
}

function validateAppendInput(
  definition: DataConnectionStreamDefinitionRecord,
  input: DataConnectionStreamAppendInput
): void {
  if (!Number.isSafeInteger(input.partitionId) || input.partitionId < 0 || input.partitionId >= definition.partitionCount) {
    throw new Error(`stream partition is outside the configured range: ${input.partitionId}`);
  }
  const expectedCheckpointKind = definition.sourceBinding.kind === "redis_stream"
    ? "redis_stream_id"
    : definition.sourceBinding.kind === "edge_gateway"
      ? "edge_sequence"
      : "postgres_lsn";
  if (input.checkpointKind !== expectedCheckpointKind) {
    throw new Error(
      `${definition.sourceBinding.kind} stream requires ${expectedCheckpointKind} checkpoints`
    );
  }
  if (!input.sourceCheckpoint.trim()) throw new Error("sourceCheckpoint is required");
  compareDataConnectionSourceCheckpoints(input.checkpointKind, input.sourceCheckpoint, input.sourceCheckpoint);
  const schemaFields = new Map(definition.schema.map((field) => [field.name, field]));
  for (const key of Object.keys(input.payload)) {
    if (!schemaFields.has(key)) throw new Error(`stream record contains an unknown field: ${key}`);
  }
  for (const field of definition.schema) {
    const value = input.payload[field.name];
    if (value === null || value === undefined) {
      if (!field.nullable) throw new Error(`stream record is missing required field: ${field.name}`);
      continue;
    }
    if (!streamFieldValueMatches(field.type, value)) {
      throw new Error(`stream record field is incompatible with schema: ${field.name}`);
    }
  }
}

function validateAppendOrder(
  input: DataConnectionStreamAppendInput,
  checkpointScope: string,
  sourceEventId: string,
  lastPositionByScope: Map<string, DataConnectionStreamAppendInput>,
  seenPositions: Set<string>
): void {
  const scopeKey = streamCheckpointScopeKey(input.partitionId, checkpointScope);
  const positionKey = [scopeKey, input.checkpointKind, input.sourceCheckpoint.trim(), sourceEventId].join("\u0000");
  if (seenPositions.has(positionKey)) {
    throw new Error(`stream append repeats source position ${input.sourceCheckpoint.trim()} event ${sourceEventId || "<default>"}`);
  }
  seenPositions.add(positionKey);
  const previous = lastPositionByScope.get(scopeKey);
  if (previous) {
    if (previous.checkpointKind !== input.checkpointKind) {
      throw new Error(`stream checkpoint kind changes within scope ${checkpointScope || "<default>"}`);
    }
    const comparison = compareDataConnectionSourceCheckpoints(
      input.checkpointKind,
      previous.sourceCheckpoint,
      input.sourceCheckpoint
    );
    if (comparison > 0) {
      throw new Error(`stream append checkpoint regresses within scope ${checkpointScope || "<default>"}`);
    }
    if (comparison === 0 && (!previous.sourceEventId?.trim() || !sourceEventId)) {
      throw new Error("multiple events at one source checkpoint require a stable sourceEventId for every event");
    }
  }
  lastPositionByScope.set(scopeKey, {
    ...input,
    ...(checkpointScope ? { checkpointScope } : {}),
    ...(sourceEventId ? { sourceEventId } : {})
  });
}

function normalizedCheckpointComponent(value: string | undefined, field: string): string {
  const normalized = value?.trim() ?? "";
  if (normalized.length > 512) throw new Error(`${field} exceeds 512 characters`);
  if (normalized.includes("\u0000")) throw new Error(`${field} contains an invalid null character`);
  return normalized;
}

function streamCheckpointScopeKey(partitionId: number, checkpointScope: string | undefined): string {
  return `${partitionId}\u0000${checkpointScope?.trim() ?? ""}`;
}

function streamFieldValueMatches(type: string, value: unknown): boolean {
  if (type === "string") return typeof value === "string";
  if (type === "boolean") return typeof value === "boolean";
  if (type === "integer" || type === "long") return typeof value === "number" && Number.isSafeInteger(value);
  if (type === "float" || type === "double") return typeof value === "number" && Number.isFinite(value);
  if (type === "timestamp" || type === "date") {
    return typeof value === "string" && Number.isFinite(Date.parse(value));
  }
  return type === "json" && value !== undefined;
}

function streamSchemaDigest(schema: DataConnectionStreamSchemaField[]): string {
  return createHash("sha256")
    .update(JSON.stringify(schema.map((field) => ({
      name: field.name.trim(),
      type: field.type.trim(),
      nullable: field.nullable
    }))))
    .digest("hex");
}

function streamRecordId(
  streamId: string,
  input: Pick<DataConnectionStreamAppendInput, "partitionId" | "checkpointKind" | "checkpointScope" | "sourceCheckpoint" | "sourceEventId">
): string {
  const digest = createHash("sha256")
    .update([
      streamId,
      String(input.partitionId),
      input.checkpointKind,
      input.checkpointScope?.trim() ?? "",
      input.sourceCheckpoint.trim(),
      input.sourceEventId?.trim() ?? ""
    ].join("\u0000"))
    .digest("hex");
  return `stream-record:${digest}`;
}

function projectStreamResource(
  definition: DataConnectionStreamDefinitionRecord,
  actor: string
): PlatformProjectResourceRecord {
  return {
    resourceId: definition.resourceId,
    projectId: definition.projectId,
    name: definition.name,
    kind: "workspace",
    resourceType: STREAM_RESOURCE_TYPE,
    status: "active",
    icon: "data-lineage",
    section: "dataConnection",
    sourceUrl: `/foundry/?${new URLSearchParams({
      section: "dataConnection",
      projectId: definition.projectId,
      sourceId: definition.sourceId,
      syncId: definition.syncId
    }).toString()}`,
    createdAt: definition.createdAt,
    createdBy: actor,
    updatedAt: definition.updatedAt,
    updatedBy: actor,
    tags: ["data-connection", "stream", definition.sourceId],
    metadata: {
      dataConnection: streamResourceMetadata(definition)
    }
  };
}

function streamResourceMetadata(definition: DataConnectionStreamDefinitionRecord): Record<string, unknown> {
  return {
    kind: STREAM_RESOURCE_METADATA_KIND,
    version: STREAM_RESOURCE_METADATA_VERSION,
    streamId: definition.streamId,
    sourceId: definition.sourceId,
    syncId: definition.syncId,
    sourceBinding: structuredClone(definition.sourceBinding),
    status: definition.status,
    partitionCount: definition.partitionCount,
    compression: definition.compression,
    schemaMode: definition.schemaMode,
    schemaDigest: definition.schemaDigest,
    hotRetentionSeconds: definition.hotRetentionSeconds,
    updatedAt: definition.updatedAt
  };
}

function assertStreamTransition(
  current: DataConnectionStreamStatus,
  next: DataConnectionStreamStatus
): void {
  const transitions: Record<DataConnectionStreamStatus, ReadonlySet<DataConnectionStreamStatus>> = {
    configured: new Set(["running", "stopped"]),
    running: new Set(["paused", "stopped", "blocked"]),
    paused: new Set(["running", "stopped"]),
    stopped: new Set(["running"]),
    blocked: new Set(["paused", "stopped"])
  };
  if (current === next) return;
  if (!transitions[current].has(next)) {
    throw new Error(`invalid stream status transition: ${current} -> ${next}`);
  }
}

function requiredIdentifier(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error(`${field} is required`);
  return normalized;
}
