import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import type {
  DataConnectionStreamDefinitionRecord,
  DataConnectionStreamArchiveManifestRecord,
  DataConnectionStreamPartitionCheckpointRecord,
  DataConnectionStreamRecord
} from "#shared/data-connection";
import type { PlatformProjectRecord, PlatformProjectResourceRecord } from "#shared/projects";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import {
  DATA_CONNECTION_STREAM_MAX_APPEND_RECORDS,
  DATA_CONNECTION_STREAM_MAX_RECORD_PAYLOAD_BYTES,
  createDataConnectionStreamKernel,
  dataConnectionStreamArchiveCollection
} from "./stream_kernel.js";
import { edgeTelemetryStreamSchema } from "./edge_gateway_ingest.js";

describe("Data Connection Stream Kernel", () => {
  it("isolates archive Blob collections by tenant and persistence namespace", () => {
    const first = dataConnectionStreamArchiveCollection(
      { organizationId: "org-one", spaceId: "space-one" },
      "runtime-one"
    );
    assert.match(first, /^data-connection-stream-archives-[a-f0-9]{24}$/);
    assert.notEqual(
      first,
      dataConnectionStreamArchiveCollection(
        { organizationId: "org-two", spaceId: "space-one" },
        "runtime-one"
      )
    );
    assert.notEqual(
      first,
      dataConnectionStreamArchiveCollection(
        { organizationId: "org-one", spaceId: "space-one" },
        "runtime-two"
      )
    );
  });

  it("fails closed when dedicated Stream persistence is unavailable", () => {
    assert.throws(
      () => createDataConnectionStreamKernel({
        persistence: {} as PlatformPersistenceService,
        namespace: "runtime-one"
      }),
      /Stream persistence is required/
    );
  });

  it("atomically creates the project Stream resource and definition", async () => {
    const fixture = persistenceFixture();
    const kernel = createDataConnectionStreamKernel({
      persistence: fixture.persistence,
      namespace: "runtime-one",
      clock: () => new Date("2026-07-28T06:00:00.000Z"),
      idFactory: idSequence("stream-one", "resource-one")
    });

    const created = await kernel.createProjectStream({
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      sourceId: "kafka-source-one",
      syncId: "orders-sync",
      sourceBinding: { kind: "redis_stream", streamKey: "orders", consumerGroup: "foundry-orders" },
      name: "Orders stream",
      actor: "stream-owner",
      partitionCount: 1,
      compression: "snappy",
      schemaMode: "explicit",
      schema: streamSchema(),
      hotRetentionSeconds: 86_400
    });

    assert.equal(fixture.batches.length, 1);
    assert.deepEqual(fixture.batches[0]?.map((operation) => operation.kind), [
      "project-resource.upsert",
      "data-connection.stream-definition.upsert"
    ]);
    assert.equal(created.definition.streamId, "stream-one");
    assert.equal(created.resource.resourceId, "resource-one");
    assert.equal(created.resource.resourceType, "stream");
    assert.equal(created.resource.metadata?.dataConnection && (created.resource.metadata.dataConnection as Record<string, unknown>).schemaDigest, created.definition.schemaDigest);
    const createResource = fixture.batches[0]?.[0];
    assert.equal(createResource?.kind === "project-resource.upsert" && createResource.expectedUpdatedAt, null);
  });

  it("persists an edge gateway binding with multiple deterministic partitions", async () => {
    const fixture = persistenceFixture();
    const kernel = createDataConnectionStreamKernel({
      persistence: fixture.persistence,
      namespace: "runtime-one",
      idFactory: idSequence("stream-edge", "resource-edge")
    });
    const created = await kernel.createProjectStream({
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      sourceId: "source-edge",
      syncId: "sync-edge",
      sourceBinding: { kind: "edge_gateway", gatewayId: "gateway-pond-a", protocol: "https_batch" },
      name: "Pond telemetry",
      actor: "stream-owner",
      partitionCount: 16,
      compression: "zstd",
      schemaMode: "explicit",
      schema: edgeTelemetryStreamSchema(),
      hotRetentionSeconds: 86_400
    });
    assert.deepEqual(created.definition.sourceBinding, {
      kind: "edge_gateway",
      gatewayId: "gateway-pond-a",
      protocol: "https_batch"
    });
    assert.equal(created.definition.partitionCount, 16);
  });

  it("allocates a distinct Streaming Sync identity when creating from a source", async () => {
    const fixture = persistenceFixture();
    const kernel = createDataConnectionStreamKernel({
      persistence: fixture.persistence,
      namespace: "runtime-one",
      idFactory: idSequence("stream-one", "resource-one", "streaming-sync-one")
    });
    const created = await kernel.createProjectStream({
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      sourceId: "source-redis-local",
      sourceBinding: { kind: "redis_stream", streamKey: "orders", consumerGroup: "foundry-orders" },
      name: "Orders stream",
      actor: "stream-owner",
      partitionCount: 1,
      compression: "none",
      schemaMode: "explicit",
      schema: streamSchema(),
      hotRetentionSeconds: 60
    });
    assert.equal(created.definition.syncId, "streaming-sync-one");
    assert.equal(
      created.resource.metadata?.dataConnection
        && (created.resource.metadata.dataConnection as Record<string, unknown>).syncId,
      "streaming-sync-one"
    );
  });

  it("requires explicit tenant scope before creating a governed Stream", async () => {
    const fixture = persistenceFixture();
    const kernel = createDataConnectionStreamKernel({
      persistence: fixture.persistence,
      namespace: "runtime-one"
    });
    await assert.rejects(
      kernel.createProjectStream({
        projectId: "project-one",
        sourceId: "kafka-source-one",
        syncId: "orders-sync",
        sourceBinding: { kind: "redis_stream", streamKey: "orders", consumerGroup: "foundry-orders" },
        name: "Orders stream",
        actor: "stream-owner",
        partitionCount: 1,
        compression: "none",
        schemaMode: "explicit",
        schema: streamSchema(),
        hotRetentionSeconds: 60
      }),
      /requires explicit organizationId and spaceId/
    );
    assert.equal(fixture.batches.length, 0);
  });

  it("updates Stream status and project-resource metadata in one batch", async () => {
    const definition = streamDefinition({ status: "configured" });
    const resource = streamResource(definition);
    const fixture = persistenceFixture({ definition, resource });
    const kernel = createDataConnectionStreamKernel({
      persistence: fixture.persistence,
      namespace: "runtime-one",
      clock: () => new Date("2026-07-28T06:10:00.000Z")
    });

    const running = await kernel.setStatus({
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one",
      status: "running",
      actor: "stream-operator"
    });

    assert.equal(running.status, "running");
    assert.deepEqual(fixture.batches.at(-1)?.map((operation) => operation.kind), [
      "project-resource.upsert",
      "data-connection.stream-definition.upsert"
    ]);
    const resourceWrite = fixture.batches.at(-1)?.[0];
    assert.equal(
      resourceWrite?.kind === "project-resource.upsert" && resourceWrite.expectedUpdatedAt,
      resource.updatedAt
    );
  });

  it("validates schema and commits deterministic records with partition checkpoints", async () => {
    const fixture = persistenceFixture({ definition: streamDefinition({ status: "running" }) });
    const kernel = createDataConnectionStreamKernel({
      persistence: fixture.persistence,
      namespace: "runtime-one",
      clock: () => new Date("2026-07-28T06:20:00.000Z")
    });
    const request = {
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one",
      records: [{
        partitionId: 0,
        checkpointKind: "redis_stream_id" as const,
        sourceCheckpoint: "42-0",
        payload: { orderId: "order-42", amount: 50 }
      }]
    };

    const first = await kernel.append(request);
    const second = await kernel.append(request);

    assert.equal(first.records[0]?.recordId, second.records[0]?.recordId);
    assert.equal(first.checkpoints[0]?.sourceCheckpoint, "42-0");
    assert.equal(first.records[0]?.storageTier, "hot");
    assert.equal(fixture.batches.at(-1)?.[0]?.kind, "data-connection.stream-records.append");
  });

  it("keeps distinct PostgreSQL events at one WAL LSN with stable event identities", async () => {
    const definition = streamDefinition({
      status: "running",
      sourceBinding: { kind: "postgres_cdc", slot: "foundry_orders", schema: "public", table: "orders" }
    });
    const fixture = persistenceFixture({ definition });
    const kernel = createDataConnectionStreamKernel({
      persistence: fixture.persistence,
      namespace: "runtime-one",
      clock: () => new Date("2026-08-21T01:00:00.000Z")
    });
    const committed = await kernel.append({
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one",
      records: [
        {
          partitionId: 0,
          checkpointKind: "postgres_lsn",
          sourceCheckpoint: "0/16B6C50",
          sourceEventId: "transaction-7/change-1",
          payload: { orderId: "order-1", amount: 10 }
        },
        {
          partitionId: 0,
          checkpointKind: "postgres_lsn",
          sourceCheckpoint: "0/16B6C50",
          sourceEventId: "transaction-7/change-2",
          payload: { orderId: "order-2", amount: 20 }
        }
      ]
    });
    assert.equal(new Set(committed.records.map((record) => record.recordId)).size, 2);
    assert.equal(committed.checkpoints.length, 1);
    assert.equal(committed.checkpoints[0]?.sourceCheckpoint, "0/16B6C50");

    await assert.rejects(
      kernel.append({
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        streamId: "stream-one",
        records: [
          { partitionId: 0, checkpointKind: "postgres_lsn", sourceCheckpoint: "0/16B6C60", payload: { orderId: "order-3", amount: 30 } },
          { partitionId: 0, checkpointKind: "postgres_lsn", sourceCheckpoint: "0/16B6C60", payload: { orderId: "order-4", amount: 40 } }
        ]
      }),
      /stable sourceEventId|repeats source position/
    );
  });

  it("rejects checkpoint regression and opaque acknowledgements before persistence", async () => {
    const fixture = persistenceFixture({ definition: streamDefinition({ status: "running" }) });
    const kernel = createDataConnectionStreamKernel({ persistence: fixture.persistence, namespace: "runtime-one" });
    await assert.rejects(
      kernel.append({
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        streamId: "stream-one",
        records: [
          { partitionId: 0, checkpointKind: "redis_stream_id", sourceCheckpoint: "100-0", payload: { orderId: "order-100", amount: 100 } },
          { partitionId: 0, checkpointKind: "redis_stream_id", sourceCheckpoint: "99-0", payload: { orderId: "order-99", amount: 99 } }
        ]
      }),
      /checkpoint regresses/
    );
    await assert.rejects(
      kernel.append({
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        streamId: "stream-one",
        records: [{
          partitionId: 0,
          checkpointKind: "pubsub_ack_id",
          sourceCheckpoint: "opaque-ack-token",
          payload: { orderId: "order-ack", amount: 1 }
        }]
      }),
      /requires redis_stream_id checkpoints/
    );
  });

  it("commits independent checkpoints for multiple durable scopes sharing one partition", async () => {
    const fixture = persistenceFixture({ definition: streamDefinition({
      status: "running",
      sourceBinding: { kind: "edge_gateway", gatewayId: "gateway-one", protocol: "https_batch" }
    }) });
    const kernel = createDataConnectionStreamKernel({ persistence: fixture.persistence, namespace: "runtime-one" });
    const committed = await kernel.append({
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one",
      records: [
        { partitionId: 0, checkpointScope: "device-a/boot-1", checkpointKind: "edge_sequence", sourceCheckpoint: "9", payload: { orderId: "a-9", amount: 9 } },
        { partitionId: 0, checkpointScope: "device-b/boot-4", checkpointKind: "edge_sequence", sourceCheckpoint: "3", payload: { orderId: "b-3", amount: 3 } }
      ]
    });
    assert.deepEqual(
      committed.checkpoints.map((checkpoint) => checkpoint.checkpointScope).sort(),
      ["device-a/boot-1", "device-b/boot-4"]
    );
  });

  it("rejects an unbounded append before loading or writing Stream state", async () => {
    const fixture = persistenceFixture({ definition: streamDefinition({ status: "running" }) });
    const kernel = createDataConnectionStreamKernel({
      persistence: fixture.persistence,
      namespace: "runtime-one"
    });
    await assert.rejects(
      () => kernel.append({
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        streamId: "stream-one",
        records: Array.from({ length: DATA_CONNECTION_STREAM_MAX_APPEND_RECORDS + 1 }, (_, index) => ({
          partitionId: 0,
          checkpointKind: "redis_stream_id" as const,
          sourceCheckpoint: String(index),
          payload: { orderId: `order-${index}`, amount: index }
        }))
      }),
      /exceeds 10000 records/
    );
    assert.equal(fixture.batches.length, 0);
  });

  it("rejects an oversized Stream record before persistence", async () => {
    const fixture = persistenceFixture({ definition: streamDefinition({ status: "running" }) });
    const kernel = createDataConnectionStreamKernel({
      persistence: fixture.persistence,
      namespace: "runtime-one"
    });
    await assert.rejects(
      () => kernel.append({
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        streamId: "stream-one",
        records: [{
          partitionId: 0,
          checkpointKind: "redis_stream_id",
          sourceCheckpoint: "1-0",
          payload: { orderId: "x".repeat(DATA_CONNECTION_STREAM_MAX_RECORD_PAYLOAD_BYTES), amount: 1 }
        }]
      }),
      /record payload exceeds 262144 bytes/
    );
    assert.equal(fixture.batches.length, 0);
  });

  it("rejects incompatible or unknown fields before persistence", async () => {
    const fixture = persistenceFixture({ definition: streamDefinition({ status: "running" }) });
    const kernel = createDataConnectionStreamKernel({
      persistence: fixture.persistence,
      namespace: "runtime-one"
    });

    await assert.rejects(
      kernel.append({
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        streamId: "stream-one",
        records: [{
          partitionId: 0,
          checkpointKind: "redis_stream_id",
          sourceCheckpoint: "43-0",
          payload: { orderId: "order-43", amount: "not-a-number" }
        }]
      }),
      /incompatible with schema/
    );
    assert.equal(fixture.batches.length, 0);
  });

  it("archives expired hot records into a checksummed blob manifest and hydrates cold reads", async () => {
    const record: DataConnectionStreamRecord = {
      recordId: "record-one",
      streamId: "stream-one",
      projectId: "project-one",
      resourceId: "resource-one",
      sourceId: "kafka-source-one",
      syncId: "orders-sync",
      partitionId: 0,
      checkpointKind: "kafka_offset",
      sourceCheckpoint: "42",
      schemaDigest: "schema-one",
      payload: { orderId: "order-42", amount: 50 },
      storageTier: "hot",
      receivedAt: "2026-07-28T06:00:00.000Z"
    };
    const fixture = persistenceFixture({
      definition: streamDefinition({ hotRetentionSeconds: 60 }),
      records: [record]
    });
    const blobs = memoryBlobStore();
    const kernel = createDataConnectionStreamKernel({
      persistence: fixture.persistence,
      namespace: "runtime-one",
      blobStore: blobs.store,
      clock: () => new Date("2026-07-28T06:20:00.000Z")
    });

    const manifest = await kernel.archive({
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one"
    });
    const page = await kernel.read({
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one"
    });

    assert.equal(manifest?.recordCount, 1);
    assert.equal(manifest?.sha256, createHash("sha256").update([...blobs.blobs.values()][0]!).digest("hex"));
    assert.equal(fixture.records[0]?.storageTier, "cold");
    assert.equal(fixture.records[0]?.payload && Object.keys(fixture.records[0]!.payload).length, 0);
    assert.deepEqual(page.items[0]?.payload, { orderId: "order-42", amount: 50 });
    assert.equal(page.items[0]?.archiveId, manifest?.archiveId);
  });

  it("deletes an unpublished archive Blob after a definitive database failure", async () => {
    const fixture = persistenceFixture({
      definition: streamDefinition({ hotRetentionSeconds: 60 }),
      records: [streamRecordFixture()]
    });
    const blobs = memoryBlobStore();
    const persistence = {
      ...fixture.persistence,
      writeBatch: async () => { throw new Error("database write failed"); }
    } as PlatformPersistenceService;
    const kernel = createDataConnectionStreamKernel({
      persistence,
      namespace: "runtime-one",
      blobStore: blobs.store,
      clock: () => new Date("2026-07-28T06:20:00.000Z")
    });

    await assert.rejects(
      () => kernel.archive({
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        streamId: "stream-one"
      }),
      /database write failed/
    );
    assert.equal(blobs.blobs.size, 0);
    assert.equal(fixture.manifests.size, 0);
  });

  it("reconciles a committed archive after an ambiguous database acknowledgement", async () => {
    const fixture = persistenceFixture({
      definition: streamDefinition({ hotRetentionSeconds: 60 }),
      records: [streamRecordFixture()]
    });
    const blobs = memoryBlobStore();
    const writeBatch = fixture.persistence.writeBatch.bind(fixture.persistence);
    const persistence = {
      ...fixture.persistence,
      writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
        await writeBatch(operations);
        throw new Error("database acknowledgement lost");
      }
    } as PlatformPersistenceService;
    const kernel = createDataConnectionStreamKernel({
      persistence,
      namespace: "runtime-one",
      blobStore: blobs.store,
      clock: () => new Date("2026-07-28T06:20:00.000Z")
    });

    const manifest = await kernel.archive({
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one"
    });
    assert.equal(manifest?.archiveId, [...fixture.manifests.keys()][0]);
    assert.equal(blobs.blobs.size, 1);
    assert.equal(fixture.records[0]?.storageTier, "cold");
  });

  it("fails closed when a cold archive blob does not match its manifest digest", async () => {
    const blobs = memoryBlobStore();
    const original = Buffer.from(`${JSON.stringify(streamRecordFixture())}\n`);
    const written = await blobs.store.write({ content: original, collection: "data-connection-stream-archives" });
    const manifest = archiveManifestFixture(written.blobRef, written.sha256, written.sizeBytes);
    blobs.blobs.set(written.blobRef, Buffer.from("tampered\n"));
    const fixture = persistenceFixture({
      definition: streamDefinition(),
      records: [{
        ...streamRecordFixture(),
        payload: {},
        storageTier: "cold",
        archivedAt: manifest.createdAt,
        archiveId: manifest.archiveId
      }],
      manifests: [manifest]
    });
    const kernel = createDataConnectionStreamKernel({
      persistence: fixture.persistence,
      namespace: "runtime-one",
      blobStore: blobs.store
    });

    await assert.rejects(
      kernel.read({
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        streamId: "stream-one"
      }),
      /integrity check failed/
    );
  });
});

function persistenceFixture(initial: {
  definition?: DataConnectionStreamDefinitionRecord;
  resource?: PlatformProjectResourceRecord;
  records?: DataConnectionStreamRecord[];
  manifests?: DataConnectionStreamArchiveManifestRecord[];
} = {}) {
  const batches: PlatformPersistenceWriteOperation[][] = [];
  const definitions = new Map<string, DataConnectionStreamDefinitionRecord>();
  const resources = new Map<string, PlatformProjectResourceRecord>();
  if (initial.definition) definitions.set(initial.definition.streamId, initial.definition);
  if (initial.resource) resources.set(initial.resource.resourceId, initial.resource);
  const project: PlatformProjectRecord = {
    projectId: "project-one",
    name: "Project one",
    portfolio: "default",
    role: "owner",
    status: "active",
    icon: "folder-open",
    createdAt: "2026-07-28T05:00:00.000Z",
    createdBy: "owner",
    updatedAt: "2026-07-28T05:00:00.000Z",
    updatedBy: "owner",
    tags: [],
    members: []
  };
  const records: DataConnectionStreamRecord[] = [...(initial.records ?? [])];
  const manifests = new Map((initial.manifests ?? []).map((manifest) => [manifest.archiveId, manifest]));
  const checkpoints: DataConnectionStreamPartitionCheckpointRecord[] = [];
  const persistence = {
    dataConnectionStream: {
      getDefinition: async (_namespace: string, streamId: string) => definitions.get(streamId) ?? null,
      listDefinitions: async () => [...definitions.values()],
      listRecordsPage: async (_namespace: string, filters: {
        storageTier?: "hot" | "cold";
        receivedAtBefore?: string;
      }) => ({
        items: records.filter((record) =>
          (!filters.storageTier || record.storageTier === filters.storageTier)
          && (!filters.receivedAtBefore || record.receivedAt < filters.receivedAtBefore)
        ),
        page: { limit: 10_000, nextCursor: null }
      }),
      getArchiveManifest: async (_namespace: string, archiveId: string) => manifests.get(archiveId) ?? null,
      listArchiveManifests: async () => [...manifests.values()],
      listCheckpoints: async () => checkpoints
    },
    projectResources: {
      getProject: async (_namespace: string, projectId: string) => projectId === project.projectId ? project : null,
      listProjects: async () => [project],
      getResource: async (_namespace: string, _projectId: string, resourceId: string) => resources.get(resourceId) ?? null,
      listResources: async () => [...resources.values()]
    },
    writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
      batches.push(operations);
      for (const operation of operations) {
        if (operation.kind === "data-connection.stream-definition.upsert") {
          definitions.set(operation.definition.streamId, operation.definition);
        } else if (operation.kind === "project-resource.upsert") {
          resources.set(operation.resource.resourceId, operation.resource);
        } else if (operation.kind === "data-connection.stream-records.append") {
          records.push(...operation.records);
          checkpoints.push(...operation.checkpoints);
        } else if (operation.kind === "data-connection.stream-records.archive") {
          manifests.set(operation.manifest.archiveId, operation.manifest);
          for (const record of records) {
            if (!operation.recordIds.includes(record.recordId)) continue;
            record.storageTier = "cold";
            record.archivedAt = operation.archivedAt;
            record.archiveId = operation.manifest.archiveId;
            record.payload = {};
          }
        }
      }
    }
  } as unknown as PlatformPersistenceService;
  return { persistence, batches, definitions, resources, records, checkpoints, manifests };
}

function memoryBlobStore(): { store: PlatformBlobStore; blobs: Map<string, Buffer> } {
  const blobs = new Map<string, Buffer>();
  const write = async (input: { content: Buffer; collection?: string }) => {
    const sha256 = createHash("sha256").update(input.content).digest("hex");
    const blobRef = `local://platform-blobs/runtime/${input.collection ?? "general"}/${sha256}`;
    blobs.set(blobRef, Buffer.from(input.content));
    return {
      backend: "local-fs" as const,
      blobRef,
      sha256,
      sizeBytes: input.content.byteLength,
      metadata: {}
    };
  };
  const store: PlatformBlobStore = {
    write,
    writeStream: async (input) => {
      const chunks: Buffer[] = [];
      for await (const chunk of input.content) chunks.push(Buffer.from(chunk));
      const content = Buffer.concat(chunks);
      const reference = await write({ content, collection: input.collection });
      await input.validateBeforePublish?.({ sha256: reference.sha256, sizeBytes: reference.sizeBytes });
      return reference;
    },
    read: async (blobRef) => Buffer.from(blobs.get(blobRef) ?? Buffer.alloc(0)),
    stream: async function* (blobRef) {
      yield Buffer.from(blobs.get(blobRef) ?? Buffer.alloc(0));
    },
    delete: async (blobRef) => blobs.delete(blobRef),
    list: async () => []
  };
  return { store, blobs };
}

function streamRecordFixture(): DataConnectionStreamRecord {
  return {
    recordId: "record-one",
    streamId: "stream-one",
    projectId: "project-one",
    resourceId: "resource-one",
    sourceId: "kafka-source-one",
    syncId: "orders-sync",
    partitionId: 0,
    checkpointKind: "kafka_offset",
    sourceCheckpoint: "42",
    schemaDigest: "schema-one",
    payload: { orderId: "order-42", amount: 50 },
    storageTier: "hot",
    receivedAt: "2026-07-28T06:00:00.000Z"
  };
}

function archiveManifestFixture(
  blobRef: string,
  sha256: string,
  sizeBytes: number
): DataConnectionStreamArchiveManifestRecord {
  return {
    archiveId: `stream-archive-${sha256}`,
    streamId: "stream-one",
    projectId: "project-one",
    resourceId: "resource-one",
    sourceId: "kafka-source-one",
    syncId: "orders-sync",
    blobRef,
    blobBackend: "local-fs",
    format: "jsonl_v1",
    sha256,
    sizeBytes,
    recordCount: 1,
    firstReceivedAt: "2026-07-28T06:00:00.000Z",
    lastReceivedAt: "2026-07-28T06:00:00.000Z",
    createdAt: "2026-07-28T06:20:00.000Z"
  };
}

function streamSchema() {
  return [
    { name: "orderId", type: "string", nullable: false },
    { name: "amount", type: "double", nullable: false }
  ];
}

function streamDefinition(
  overrides: Partial<DataConnectionStreamDefinitionRecord> = {}
): DataConnectionStreamDefinitionRecord {
  return {
    streamId: "stream-one",
    projectId: "project-one",
    resourceId: "resource-one",
    sourceId: "kafka-source-one",
    syncId: "orders-sync",
    sourceBinding: { kind: "redis_stream", streamKey: "orders", consumerGroup: "foundry-orders" },
    name: "Orders stream",
    status: "running",
    partitionCount: 1,
    compression: "snappy",
    schemaMode: "explicit",
    schemaDigest: "schema-one",
    schema: streamSchema(),
    hotRetentionSeconds: 86_400,
    createdAt: "2026-07-28T06:00:00.000Z",
    updatedAt: "2026-07-28T06:00:00.000Z",
    ...overrides
  };
}

function streamResource(definition: DataConnectionStreamDefinitionRecord): PlatformProjectResourceRecord {
  return {
    resourceId: definition.resourceId,
    projectId: definition.projectId,
    name: definition.name,
    kind: "workspace",
    resourceType: "stream",
    status: "active",
    icon: "data-lineage",
    createdAt: definition.createdAt,
    createdBy: "stream-owner",
    updatedAt: definition.updatedAt,
    updatedBy: "stream-owner",
    tags: ["data-connection", "stream"],
    metadata: { dataConnection: { streamId: definition.streamId } }
  };
}

function idSequence(...ids: string[]): () => string {
  let index = 0;
  return () => ids[index++] ?? `generated-${index}`;
}
