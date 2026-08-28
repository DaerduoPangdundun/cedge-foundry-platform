import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createPlatformProjectionWorkerService,
  type PlatformProjectionWorker
} from "./platform_projection_workers.js";
import type { PlatformProjectionRunResult } from "./platform_projection_runner.js";

describe("platform projection worker service", () => {
  it("drains completed batches until a worker reaches an idle status", async () => {
    const worker = sequenceWorker("worker-a", [
      runResult("completed", 2, 2),
      runResult("completed", 1, 3),
      runResult("empty", 0)
    ]);
    const service = createPlatformProjectionWorkerService([worker]);

    assert.deepEqual(service.listWorkers(), [{
      workerId: "worker-a",
      label: "Worker A",
      namespace: "runtime-one",
      area: "foundry-config",
      stream: "foundry-config",
      projectionId: "projection-a"
    }]);

    const result = await service.drain({ maxBatchesPerWorker: 10 });
    assert.equal(result.summary.workers, 1);
    assert.equal(result.summary.batches, 3);
    assert.equal(result.summary.completed, 2);
    assert.equal(result.summary.empty, 1);
    assert.equal(result.summary.transactions, 3);
    assert.deepEqual(result.workers.map((record) => record.status), ["completed", "completed", "empty"]);
  });

  it("records worker failures without aborting the whole drain", async () => {
    const service = createPlatformProjectionWorkerService([
      sequenceWorker("worker-ok", [runResult("empty", 0)]),
      {
        workerId: "worker-error",
        label: "Worker Error",
        namespace: "runtime-one",
        area: "code",
        stream: "code",
        projectionId: "projection-error",
        runBatch: async () => {
          throw new Error("projection failed");
        }
      }
    ]);

    const result = await service.drain();
    assert.equal(result.summary.workers, 2);
    assert.equal(result.summary.empty, 1);
    assert.equal(result.summary.errors, 1);
    assert.equal(result.workers.find((record) => record.workerId === "worker-error")?.error, "projection failed");
  });

  it("drains projection workers concurrently while preserving each worker batch order", async () => {
    const events: string[] = [];
    const slowRelease = deferred<void>();
    const service = createPlatformProjectionWorkerService([
      {
        workerId: "worker-slow",
        label: "Worker Slow",
        namespace: "runtime-one",
        area: "foundry-config",
        stream: "foundry-config",
        projectionId: "projection-slow",
        runBatch: async () => {
          events.push("slow:start");
          await slowRelease.promise;
          events.push("slow:finish");
          return runResult("empty", 0);
        }
      },
      sequenceWorker("worker-fast", [
        runResult("completed", 1, 1),
        runResult("empty", 0)
      ], (workerId, batch) => {
        events.push(`${workerId}:batch:${batch}`);
      })
    ]);

    const drain = service.drain({ maxBatchesPerWorker: 5 });
    await flushMicrotasks();

    assert.deepEqual(events, [
      "slow:start",
      "worker-fast:batch:0",
      "worker-fast:batch:1"
    ]);

    slowRelease.resolve();
    const result = await drain;

    assert.deepEqual(events, [
      "slow:start",
      "worker-fast:batch:0",
      "worker-fast:batch:1",
      "slow:finish"
    ]);
    assert.deepEqual(
      result.workers
        .filter((record) => record.workerId === "worker-fast")
        .map((record) => record.status),
      ["completed", "empty"]
    );
  });

  it("bounds worker drain concurrency while preserving registration order", async () => {
    let active = 0;
    let peak = 0;
    const workers = Array.from({ length: 12 }, (_, index): PlatformProjectionWorker => ({
      workerId: `worker-${index}`,
      label: `Worker ${index}`,
      namespace: "runtime-one",
      area: "foundry-config",
      stream: "foundry-config",
      projectionId: `projection-${index}`,
      runBatch: async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise<void>((resolve) => setImmediate(resolve));
        active -= 1;
        return runResult("empty", 0);
      }
    }));

    const result = await createPlatformProjectionWorkerService(workers).drain();

    assert.equal(peak, 4);
    assert.deepEqual(
      result.workers.map((record) => record.workerId),
      workers.map((worker) => worker.workerId)
    );
  });

  it("rejects duplicate worker ids", () => {
    assert.throws(
      () => createPlatformProjectionWorkerService([
        sequenceWorker("duplicate-worker", [runResult("empty", 0)]),
        sequenceWorker("duplicate-worker", [runResult("empty", 0)])
      ]),
      /duplicate platform projection worker id/
    );
  });
});

function sequenceWorker(
  workerId: string,
  results: PlatformProjectionRunResult[],
  onBatch?: (workerId: string, batch: number) => void
): PlatformProjectionWorker {
  let index = 0;
  return {
    workerId,
    label: title(workerId),
    namespace: "runtime-one",
    area: "foundry-config",
    stream: "foundry-config",
    projectionId: workerId === "worker-a" ? "projection-a" : "projection-b",
    runBatch: async () => {
      const batch = index++;
      onBatch?.(workerId, batch);
      return results[Math.min(batch, results.length - 1)] ?? runResult("empty", 0);
    }
  };
}

function runResult(
  status: PlatformProjectionRunResult["status"],
  transactionCount: number,
  checkpointSeq?: number
): PlatformProjectionRunResult {
  return {
    status,
    claimedAt: "2026-06-13T00:00:00.000Z",
    leaseUntil: "2026-06-13T00:05:00.000Z",
    leaseToken: "token",
    transactionCount,
    transactions: [],
    ...(checkpointSeq === undefined
      ? {}
      : {
          checkpoint: {
            namespace: "runtime-one",
            area: "foundry-config",
            stream: "foundry-config",
            projectionId: "projection-a",
            checkpointSeq,
            updatedAt: "2026-06-13T00:00:00.000Z"
          }
        })
  };
}

function title(value: string): string {
  return value.split("-").map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" ");
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
} {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((innerResolve) => {
    resolve = innerResolve;
  });
  return { promise, resolve };
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 5; index += 1) {
    await Promise.resolve();
  }
}
