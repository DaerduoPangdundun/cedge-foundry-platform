import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { DataConnectionStreamKernel } from "./stream_kernel.js";
import {
  createDataConnectionRedisStreamConsumer,
  parseAutoClaimResponse,
  parseReadGroupResponse,
  type RedisStreamMessage,
  type RedisStreamTransport
} from "./redis_stream_consumer.js";

describe("Data Connection Redis Stream consumer", () => {
  it("commits new messages before acknowledging their Redis positions", async () => {
    const events: string[] = [];
    const appended: unknown[] = [];
    const transport = transportFixture({
      events,
      read: [
        message("1710000000000-0", { orderId: "order-1", amount: 10 }),
        message("1710000000001-0", { orderId: "order-2", amount: 20 })
      ]
    });
    const consumer = createDataConnectionRedisStreamConsumer({
      persistence: persistenceWithLock(events),
      kernel: kernelFixture(events, appended),
      transport,
      ...consumerIdentity()
    });

    const result = await consumer.runOnce();

    assert.deepEqual(result, { claimed: 0, read: 2, committed: 2, acknowledged: 2 });
    assert.ok(events.indexOf("kernel.append") < events.indexOf("redis.ack"));
    const append = appended[0] as { records: Array<Record<string, unknown>> };
    assert.equal(append.records[1]?.sourceCheckpoint, "1710000000001-0");
    assert.equal(append.records[0]?.checkpointKind, "redis_stream_id");
  });

  it("replays claimed pending messages before reading new messages", async () => {
    const events: string[] = [];
    const transport = transportFixture({
      events,
      claimed: [message("1710000000000-0", { orderId: "pending", amount: 1 })],
      read: [message("1710000000001-0", { orderId: "new", amount: 2 })]
    });
    const consumer = createDataConnectionRedisStreamConsumer({
      persistence: persistenceWithLock(events),
      kernel: kernelFixture(events, []),
      transport,
      ...consumerIdentity()
    });

    const result = await consumer.runOnce();

    assert.deepEqual(result, { claimed: 1, read: 0, committed: 1, acknowledged: 1 });
    assert.equal(events.includes("redis.read"), false);
  });

  it("does not acknowledge when durable append fails", async () => {
    const events: string[] = [];
    const transport = transportFixture({
      events,
      read: [message("1710000000000-0", { orderId: "order-1", amount: 10 })]
    });
    const kernel = kernelFixture(events, []);
    kernel.append = async () => {
      events.push("kernel.append");
      throw new Error("PostgreSQL commit failed");
    };
    const consumer = createDataConnectionRedisStreamConsumer({
      persistence: persistenceWithLock(events),
      kernel,
      transport,
      ...consumerIdentity()
    });

    await assert.rejects(consumer.runOnce(), /PostgreSQL commit failed/);
    assert.equal(events.includes("redis.ack"), false);
  });

  it("fails closed on partial acknowledgement after commit", async () => {
    const events: string[] = [];
    const transport = transportFixture({
      events,
      read: [message("1710000000000-0", { orderId: "order-1", amount: 10 })],
      acknowledged: 0
    });
    const consumer = createDataConnectionRedisStreamConsumer({
      persistence: persistenceWithLock(events),
      kernel: kernelFixture(events, []),
      transport,
      ...consumerIdentity()
    });

    await assert.rejects(consumer.runOnce(), /acknowledged 0 of 1 committed/);
    assert.deepEqual(events.slice(-2), ["kernel.append", "redis.ack"]);
  });

  it("leaves a committed message pending when cancellation arrives before acknowledgement", async () => {
    const events: string[] = [];
    const controller = new AbortController();
    const transport = transportFixture({
      events,
      read: [message("1710000000000-0", { orderId: "order-1", amount: 10 })]
    });
    const kernel = kernelFixture(events, []);
    kernel.append = async (request) => {
      events.push("kernel.append");
      controller.abort(new Error("operator canceled"));
      return { records: [], checkpoints: [] };
    };
    const consumer = createDataConnectionRedisStreamConsumer({
      persistence: persistenceWithLock(events),
      kernel,
      transport,
      ...consumerIdentity()
    });

    await assert.rejects(consumer.runOnce(controller.signal), /operator canceled/);
    assert.equal(events.includes("redis.ack"), false);
  });

  it("requires a distributed partition lock", () => {
    assert.throws(
      () => createDataConnectionRedisStreamConsumer({
        persistence: {} as PlatformPersistenceService,
        kernel: kernelFixture([], []),
        transport: transportFixture({ events: [] }),
        ...consumerIdentity()
      }),
      /advisory locking is required/
    );
  });

  it("creates a recovered consumer group from the durable partition checkpoint", async () => {
    const events: string[] = [];
    const starts: string[] = [];
    const persistence = persistenceWithLock(events);
    persistence.dataConnectionStream!.listCheckpoints = async () => [{
      streamId: "stream-one",
      projectId: "project-one",
      resourceId: "resource-one",
      sourceId: "redis-source-one",
      syncId: "sync-one",
      partitionId: 0,
      checkpointKind: "redis_stream_id",
      sourceCheckpoint: "1709999999999-0",
      status: "ready",
      consecutiveFailures: 0,
      updatedAt: "2026-07-28T06:00:00.000Z"
    }];
    const transport = transportFixture({ events, groupStarts: starts });
    const consumer = createDataConnectionRedisStreamConsumer({
      persistence,
      kernel: kernelFixture(events, []),
      transport,
      ...consumerIdentity()
    });

    await consumer.runOnce();

    assert.deepEqual(starts, ["1709999999999-0"]);
  });

  it("parses raw XAUTOCLAIM and XREADGROUP replies", () => {
    const rawMessage = ["1710000000000-0", ["payload", "{\"orderId\":\"order-1\"}", "kind", "order"]];
    assert.deepEqual(parseAutoClaimResponse(["0-0", [rawMessage], []]), [{
      id: "1710000000000-0",
      fields: { payload: "{\"orderId\":\"order-1\"}", kind: "order" }
    }]);
    assert.deepEqual(parseReadGroupResponse([["orders", [rawMessage]]]), [{
      id: "1710000000000-0",
      fields: { payload: "{\"orderId\":\"order-1\"}", kind: "order" }
    }]);
  });
});

function consumerIdentity() {
  return {
    namespace: "runtime-one",
    organizationId: "org-one",
    spaceId: "space-one",
    projectId: "project-one",
    streamId: "stream-one",
    streamKey: "orders",
    consumerGroup: "foundry-stream-one",
    consumerName: "worker-one",
    blockMs: 0
  };
}

function message(id: string, payload: Record<string, unknown>): RedisStreamMessage {
  return { id, fields: { payload: JSON.stringify(payload) } };
}

function persistenceWithLock(events: string[]): PlatformPersistenceService {
  return {
    dataConnectionStream: {
      getDefinition: async () => ({
        streamId: "stream-one",
        projectId: "project-one",
        resourceId: "resource-one",
        sourceId: "redis-source-one",
        syncId: "sync-one",
        sourceBinding: { kind: "redis_stream", streamKey: "orders", consumerGroup: "foundry-stream-one" },
        name: "Orders",
        status: "running",
        partitionCount: 1,
        compression: "none",
        schemaMode: "explicit",
        schemaDigest: "schema-one",
        schema: [{ name: "orderId", type: "string", nullable: false }],
        hotRetentionSeconds: 60,
        createdAt: "2026-07-28T06:00:00.000Z",
        updatedAt: "2026-07-28T06:00:00.000Z"
      }),
      listDefinitions: async () => [],
      listRecordsPage: async () => ({ items: [], page: { limit: 100, nextCursor: null } }),
      listCheckpoints: async () => []
    },
    withAdvisoryLock: async <T>(_key: string, task: () => Promise<T>): Promise<T> => {
      events.push("postgres.lock");
      return task();
    }
  } as unknown as PlatformPersistenceService;
}

function kernelFixture(events: string[], appended: unknown[]): DataConnectionStreamKernel {
  return {
    createProjectStream: async () => {
      throw new Error("not used");
    },
    setStatus: async () => {
      throw new Error("not used");
    },
    append: async (request) => {
      events.push("kernel.append");
      appended.push(request);
      return { records: [], checkpoints: [] };
    },
    listProjectStreams: async () => [],
    read: async () => ({ items: [], page: { limit: 100, nextCursor: null } }),
    replay: async () => ({ items: [], page: { limit: 100, nextCursor: null } }),
    listArchives: async () => [],
    archive: async () => null
  };
}

function transportFixture(options: {
  events: string[];
  claimed?: RedisStreamMessage[];
  read?: RedisStreamMessage[];
  acknowledged?: number;
  groupStarts?: string[];
}): RedisStreamTransport {
  return {
    ensureGroup: async (_streamKey, _group, startId) => {
      options.events.push("redis.group");
      options.groupStarts?.push(startId);
    },
    claimPending: async () => {
      options.events.push("redis.claim");
      return options.claimed ?? [];
    },
    readNew: async () => {
      options.events.push("redis.read");
      return options.read ?? [];
    },
    acknowledge: async (_streamKey, _group, ids) => {
      options.events.push("redis.ack");
      return options.acknowledged ?? ids.length;
    }
  };
}
