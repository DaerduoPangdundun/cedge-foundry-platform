import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { createClient } from "redis";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { DataConnectionStreamKernel } from "./stream_kernel.js";
import {
  createDataConnectionRedisStreamConsumer,
  createRedisStreamTransport
} from "./redis_stream_consumer.js";

const redisUrl = process.env.STREAM_REDIS_URL?.trim();

describe("Data Connection Redis Stream consumer integration", {
  skip: !redisUrl
}, () => {
  it("consumes and acknowledges a real Redis Stream message after kernel commit", async () => {
    const streamKey = `foundry:test:data-connection-stream:${randomUUID()}`;
    const group = `foundry-test-${randomUUID()}`;
    const admin = createClient({ url: redisUrl! });
    await admin.connect();
    const transport = await createRedisStreamTransport(redisUrl!);
    const appended: unknown[] = [];
    const kernel = {
      append: async (request: unknown) => {
        appended.push(request);
        return { records: [], checkpoints: [] };
      },
      createProjectStream: async () => {
        throw new Error("not used");
      },
      setStatus: async () => {
        throw new Error("not used");
      },
      listProjectStreams: async () => [],
      read: async () => ({ records: [] })
    } as unknown as DataConnectionStreamKernel;
    const persistence = {
      dataConnectionStream: {
        getDefinition: async () => ({
          streamId: "integration-stream",
          projectId: "integration-project",
          resourceId: "integration-resource",
          sourceId: "integration-source",
          syncId: "integration-sync",
          sourceBinding: { kind: "redis_stream", streamKey, consumerGroup: group },
          name: "Integration stream",
          status: "running",
          partitionCount: 1,
          compression: "none",
          schemaMode: "explicit",
          schemaDigest: "integration-schema",
          schema: [{ name: "orderId", type: "string", nullable: false }],
          hotRetentionSeconds: 60,
          createdAt: "2026-07-28T06:00:00.000Z",
          updatedAt: "2026-07-28T06:00:00.000Z"
        }),
        listDefinitions: async () => [],
        listRecordsPage: async () => ({ records: [] }),
        listCheckpoints: async () => []
      },
      withAdvisoryLock: async <T>(_key: string, task: () => Promise<T>) => task()
    } as unknown as PlatformPersistenceService;

    try {
      const messageId = await admin.sendCommand([
        "XADD",
        streamKey,
        "*",
        "payload",
        JSON.stringify({ orderId: "real-redis-order", amount: 15 })
      ]);
      assert.equal(typeof messageId, "string");
      const consumer = createDataConnectionRedisStreamConsumer({
        persistence,
        kernel,
        transport,
        namespace: "integration-runtime",
        organizationId: "integration-org",
        spaceId: "integration-space",
        projectId: "integration-project",
        streamId: "integration-stream",
        streamKey,
        consumerGroup: group,
        consumerName: "integration-worker",
        blockMs: 100
      });

      const result = await consumer.runOnce();
      const pending = await admin.sendCommand(["XPENDING", streamKey, group]);

      assert.deepEqual(result, { claimed: 0, read: 1, committed: 1, acknowledged: 1 });
      assert.equal(appended.length, 1);
      assert.ok(Array.isArray(pending));
      assert.equal(pending[0], 0);
    } finally {
      await transport.close?.();
      await admin.sendCommand(["DEL", streamKey]);
      if (admin.isOpen) await admin.quit();
    }
  });
});
