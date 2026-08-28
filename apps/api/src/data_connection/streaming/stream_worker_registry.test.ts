import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionStreamDefinitionRecord,
  DataConnectionStreamPartitionCheckpointRecord
} from "#shared/data-connection";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { RedisStreamTransport } from "./redis_stream_consumer.js";
import type { DataConnectionStreamKernel } from "./stream_kernel.js";
import {
  DATA_CONNECTION_STREAM_WORKER_CLOSE_CONCURRENCY,
  createDataConnectionStreamWorkerRegistry,
  dataConnectionStreamHealth
} from "./stream_worker_registry.js";

describe("Data Connection Stream worker registry", () => {
  it("creates a configured Redis worker and governs start, pause, resume, and stop", async () => {
    const fixture = registryFixture();
    let transports = 0;
    const registry = createDataConnectionStreamWorkerRegistry({
      persistence: fixture.persistence,
      kernel: fixture.kernel,
      namespace: "runtime-one",
      redisUrlResolver: () => "redis://runtime.internal:6379",
      transportFactory: async () => {
        transports += 1;
        return transportFixture();
      },
      consumerNameFactory: () => "worker-one"
    });

    const started = await registry.start(controlRequest());
    const paused = await registry.pause(controlRequest());
    const resumed = await registry.resume(controlRequest());
    const stopped = await registry.stop(controlRequest());

    assert.equal(started.status, "running");
    assert.equal(paused.status, "paused");
    assert.equal(resumed.status, "running");
    assert.equal(stopped.status, "stopped");
    assert.equal(transports, 1);
    assert.deepEqual(fixture.statuses, ["running", "paused", "running", "stopped"]);
    await registry.close();
  });

  it("fails closed without runtime credentials for the persisted source binding", async () => {
    const fixture = registryFixture();
    const registry = createDataConnectionStreamWorkerRegistry({
      persistence: fixture.persistence,
      kernel: fixture.kernel,
      namespace: "runtime-one",
      redisUrlResolver: () => undefined
    });

    await assert.rejects(
      registry.start(controlRequest()),
      /runtime credentials are unavailable/
    );
    assert.deepEqual(fixture.statuses, []);
  });

  it("persists a remote pause even when this process does not own the worker", async () => {
    const fixture = registryFixture(streamDefinition({ status: "running" }));
    const registry = createDataConnectionStreamWorkerRegistry({
      persistence: fixture.persistence,
      kernel: fixture.kernel,
      namespace: "runtime-one",
      redisUrlResolver: () => "redis://runtime.internal:6379",
      transportFactory: async () => transportFixture()
    });

    const paused = await registry.pause(controlRequest());

    assert.equal(paused.status, "paused");
    assert.deepEqual(fixture.statuses, ["paused"]);
    assert.equal(fixture.definition.status, "paused");
  });

  it("reports persisted status with zero local counters after process restart", async () => {
    const fixture = registryFixture(streamDefinition({ status: "blocked" }));
    const registry = createDataConnectionStreamWorkerRegistry({
      persistence: fixture.persistence,
      kernel: fixture.kernel,
      namespace: "runtime-one",
      redisUrlResolver: () => "redis://runtime.internal:6379"
    });

    const metrics = await registry.metrics({
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      streamId: "stream-one"
    });

    assert.equal(metrics.status, "blocked");
    assert.equal(metrics.messagesCommitted, 0);
  });

  it("bounds shutdown across active stream workers", async () => {
    const definitions = new Map<string, DataConnectionStreamDefinitionRecord>();
    const statuses: string[] = [];
    let activeCloses = 0;
    let peakCloses = 0;
    let releaseCloses!: () => void;
    const closeGate = new Promise<void>((resolve) => { releaseCloses = resolve; });
    const workerCount = DATA_CONNECTION_STREAM_WORKER_CLOSE_CONCURRENCY * 2 + 1;
    for (let index = 0; index < workerCount; index += 1) {
      const definition = streamDefinition({
        streamId: `stream-${index}`,
        resourceId: `resource-${index}`,
        sourceBinding: {
          kind: "redis_stream",
          streamKey: `orders-${index}`,
          consumerGroup: `foundry-orders-${index}`
        }
      });
      definitions.set(definition.streamId, definition);
    }
    const persistence = {
      dataConnectionStream: {
        getDefinition: async (_namespace: string, streamId: string) => definitions.get(streamId),
        listDefinitions: async () => [...definitions.values()],
        listRecordsPage: async () => ({ items: [], page: { limit: 100, nextCursor: null } }),
        listCheckpoints: async () => []
      },
      withAdvisoryLock: async <T>(_key: string, task: () => Promise<T>) => task()
    } as unknown as PlatformPersistenceService;
    const kernel = {
      setStatus: async (request: Parameters<DataConnectionStreamKernel["setStatus"]>[0]) => {
        statuses.push(request.status);
        const current = definitions.get(request.streamId);
        if (!current) throw new Error(`missing stream ${request.streamId}`);
        const updated = { ...current, status: request.status };
        definitions.set(request.streamId, updated);
        return updated;
      }
    } as unknown as DataConnectionStreamKernel;
    const registry = createDataConnectionStreamWorkerRegistry({
      persistence,
      kernel,
      namespace: "runtime-one",
      redisUrlResolver: () => "redis://runtime.internal:6379",
      transportFactory: async () => ({
        ...transportFixture(),
        close: async () => {
          activeCloses += 1;
          peakCloses = Math.max(peakCloses, activeCloses);
          await closeGate;
          activeCloses -= 1;
        }
      })
    });

    await Promise.all([...definitions.values()].map((definition, index) => registry.start({
      ...controlRequest(),
      streamId: definition.streamId,
      actor: `stream-operator-${index}`
    })));
    const closing = registry.close();
    for (let attempt = 0; attempt < 100 && peakCloses < DATA_CONNECTION_STREAM_WORKER_CLOSE_CONCURRENCY; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    releaseCloses();
    await closing;

    assert.equal(peakCloses, DATA_CONNECTION_STREAM_WORKER_CLOSE_CONCURRENCY);
    assert.equal(statuses.filter((status) => status === "stopped").length, workerCount);
  });

  it("derives critical health from persisted checkpoint failures and expired leases", () => {
    const health = dataConnectionStreamHealth(
      streamDefinition({ status: "running" }),
      [checkpoint({
        status: "running",
        leaseExpiresAt: "2026-07-28T05:59:00.000Z",
        consecutiveFailures: 3
      })],
      false,
      new Date("2026-07-28T06:00:00.000Z")
    );

    assert.equal(health.health.status, "critical");
    assert.deepEqual(health.health.reasons, [
      "stream_checkpoint_lease_expired",
      "stream_failure_threshold_reached",
      "stream_worker_recovery_required"
    ]);
    assert.equal(health.summary.expiredLeases, 1);
    assert.equal(health.summary.maxConsecutiveFailures, 3);
  });

  it("requires worker recovery after restart without treating an intentional pause as unhealthy", () => {
    const running = dataConnectionStreamHealth(
      streamDefinition({ status: "running" }),
      [],
      false,
      new Date("2026-07-28T06:00:00.000Z")
    );
    const paused = dataConnectionStreamHealth(
      streamDefinition({ status: "paused" }),
      [checkpoint({ status: "paused" })],
      false,
      new Date("2026-07-28T06:00:00.000Z")
    );

    assert.equal(running.health.status, "attention");
    assert.deepEqual(running.health.reasons, ["stream_worker_recovery_required"]);
    assert.equal(paused.health.status, "healthy");
    assert.deepEqual(paused.health.reasons, []);
  });
});

function controlRequest() {
  return {
    organizationId: "org-one",
    spaceId: "space-one",
    projectId: "project-one",
    streamId: "stream-one",
    actor: "stream-operator"
  };
}

function registryFixture(initial = streamDefinition()) {
  let definition = initial;
  const statuses: string[] = [];
  const persistence = {
    dataConnectionStream: {
      getDefinition: async () => definition,
      listDefinitions: async () => [definition],
      listRecordsPage: async () => ({ items: [], page: { limit: 100, nextCursor: null } }),
      listCheckpoints: async () => []
    },
    withAdvisoryLock: async <T>(_key: string, task: () => Promise<T>) => task()
  } as unknown as PlatformPersistenceService;
  const kernel = {
    setStatus: async (request) => {
      statuses.push(request.status);
      definition = { ...definition, status: request.status };
      return definition;
    },
    append: async () => ({ records: [], checkpoints: [] }),
    createProjectStream: async () => {
      throw new Error("not used");
    },
    listProjectStreams: async () => [definition],
    read: async () => ({ items: [], page: { limit: 100, nextCursor: null } }),
    replay: async () => ({ items: [], page: { limit: 100, nextCursor: null } }),
    listArchives: async () => [],
    archive: async () => null
  } as DataConnectionStreamKernel;
  return {
    persistence,
    kernel,
    statuses,
    get definition() {
      return definition;
    }
  };
}

function streamDefinition(
  overrides: Partial<DataConnectionStreamDefinitionRecord> = {}
): DataConnectionStreamDefinitionRecord {
  return {
    streamId: "stream-one",
    projectId: "project-one",
    resourceId: "resource-one",
    sourceId: "redis-source-one",
    syncId: "sync-one",
    sourceBinding: {
      kind: "redis_stream",
      streamKey: "orders",
      consumerGroup: "foundry-orders"
    },
    name: "Orders",
    status: "configured",
    partitionCount: 1,
    compression: "none",
    schemaMode: "explicit",
    schemaDigest: "schema-one",
    schema: [{ name: "orderId", type: "string", nullable: false }],
    hotRetentionSeconds: 60,
    createdAt: "2026-07-28T06:00:00.000Z",
    updatedAt: "2026-07-28T06:00:00.000Z",
    ...overrides
  };
}

function checkpoint(
  overrides: Partial<DataConnectionStreamPartitionCheckpointRecord> = {}
): DataConnectionStreamPartitionCheckpointRecord {
  return {
    streamId: "stream-one",
    projectId: "project-one",
    resourceId: "resource-one",
    sourceId: "redis-source-one",
    syncId: "sync-one",
    partitionId: 0,
    checkpointKind: "redis_stream_id",
    sourceCheckpoint: "1-0",
    status: "ready",
    consecutiveFailures: 0,
    updatedAt: "2026-07-28T06:00:00.000Z",
    ...overrides
  };
}

function transportFixture(): RedisStreamTransport {
  return {
    ensureGroup: async () => undefined,
    claimPending: async () => [],
    readNew: async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return [];
    },
    acknowledge: async (_streamKey, _group, ids) => ids.length,
    close: async () => undefined
  };
}
