import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionStreamStatus } from "#shared/data-connection";
import type { DataConnectionRedisStreamConsumer } from "./redis_stream_consumer.js";
import type { DataConnectionStreamKernel } from "./stream_kernel.js";
import { createDataConnectionStreamWorker } from "./stream_worker.js";

describe("Data Connection Stream worker", () => {
  it("runs continuously, exposes metrics, and persists pause/stop transitions", async () => {
    const statuses: DataConnectionStreamStatus[] = [];
    let calls = 0;
    const consumer = consumerFixture(async (signal) => {
      calls += 1;
      if (calls === 1) {
        return { claimed: 1, read: 2, committed: 3, acknowledged: 3 };
      }
      await untilAborted(signal);
      throw abortError();
    });
    const worker = createDataConnectionStreamWorker({
      consumer,
      kernel: kernelFixture(statuses),
      ...workerIdentity()
    });

    await worker.start();
    await waitUntil(() => worker.metrics().batches === 1);
    await worker.pause();

    assert.equal(worker.metrics().status, "paused");
    assert.equal(worker.metrics().messagesClaimed, 1);
    assert.equal(worker.metrics().messagesRead, 2);
    assert.equal(worker.metrics().messagesCommitted, 3);
    assert.equal(worker.metrics().messagesAcknowledged, 3);
    assert.deepEqual(statuses, ["running", "paused"]);

    await worker.stop();
    assert.equal(worker.metrics().status, "stopped");
    assert.deepEqual(statuses, ["running", "paused", "stopped"]);
  });

  it("resumes a paused worker through the same governed running transition", async () => {
    const statuses: DataConnectionStreamStatus[] = [];
    const consumer = consumerFixture(async (signal) => {
      await untilAborted(signal);
      throw abortError();
    });
    const worker = createDataConnectionStreamWorker({
      consumer,
      kernel: kernelFixture(statuses),
      ...workerIdentity()
    });

    await worker.start();
    await worker.pause();
    await worker.resume();
    await worker.stop();

    assert.deepEqual(statuses, ["running", "paused", "running", "stopped"]);
  });

  it("uses exponential retry and blocks after the configured failure threshold", async () => {
    const statuses: DataConnectionStreamStatus[] = [];
    const waits: number[] = [];
    const consumer = consumerFixture(async () => {
      throw new Error("Redis unavailable");
    });
    const worker = createDataConnectionStreamWorker({
      consumer,
      kernel: kernelFixture(statuses),
      maximumConsecutiveFailures: 3,
      retryInitialMs: 10,
      retryMaximumMs: 100,
      wait: async (milliseconds) => {
        waits.push(milliseconds);
      },
      ...workerIdentity()
    });

    await worker.start();
    await waitUntil(() => worker.metrics().status === "blocked");

    assert.deepEqual(waits, [10, 20]);
    assert.equal(worker.metrics().consecutiveFailures, 3);
    assert.equal(worker.metrics().totalFailures, 3);
    assert.match(worker.metrics().lastError ?? "", /Redis unavailable/);
    assert.deepEqual(statuses, ["running", "blocked"]);
  });

  it("does not permit a blocked worker to restart without an explicit recovery transition", async () => {
    const worker = createDataConnectionStreamWorker({
      consumer: consumerFixture(async () => {
        throw new Error("permanent failure");
      }),
      kernel: kernelFixture([]),
      maximumConsecutiveFailures: 1,
      retryInitialMs: 0,
      retryMaximumMs: 0,
      ...workerIdentity()
    });

    await worker.start();
    await waitUntil(() => worker.metrics().status === "blocked");

    await assert.rejects(worker.start(), /must be paused or stopped before restart/);
  });
});

function workerIdentity() {
  return {
    organizationId: "org-one",
    spaceId: "space-one",
    projectId: "project-one",
    streamId: "stream-one",
    actor: "stream-operator"
  };
}

function consumerFixture(
  runOnce: DataConnectionRedisStreamConsumer["runOnce"]
): DataConnectionRedisStreamConsumer {
  return {
    runOnce,
    close: async () => undefined
  };
}

function kernelFixture(statuses: DataConnectionStreamStatus[]): DataConnectionStreamKernel {
  return {
    setStatus: async (request) => {
      statuses.push(request.status);
      return {
        streamId: "stream-one",
        projectId: "project-one",
        resourceId: "resource-one",
        sourceId: "redis-source-one",
        syncId: "sync-one",
        sourceBinding: { kind: "redis_stream", streamKey: "orders", consumerGroup: "foundry-orders" },
        name: "Orders",
        status: request.status,
        partitionCount: 1,
        compression: "none",
        schemaMode: "explicit",
        schemaDigest: "schema-one",
        schema: [{ name: "orderId", type: "string", nullable: false }],
        hotRetentionSeconds: 60,
        createdAt: "2026-07-28T06:00:00.000Z",
        updatedAt: "2026-07-28T06:00:00.000Z"
      };
    },
    createProjectStream: async () => {
      throw new Error("not used");
    },
    append: async () => {
      throw new Error("not used");
    },
    listProjectStreams: async () => [],
    read: async () => ({ items: [], page: { limit: 100, nextCursor: null } }),
    replay: async () => ({ items: [], page: { limit: 100, nextCursor: null } }),
    listArchives: async () => [],
    archive: async () => null
  };
}

function untilAborted(signal?: AbortSignal): Promise<void> {
  if (!signal) return Promise.reject(new Error("signal is required"));
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
}

function abortError(): Error {
  return Object.assign(new Error("aborted"), { name: "AbortError" });
}

async function waitUntil(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 2_000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("timed out waiting for Stream worker state");
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}
