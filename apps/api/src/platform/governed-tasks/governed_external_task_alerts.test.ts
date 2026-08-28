import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GovernedExternalTaskRunRecord, GovernedExternalTaskWorkerRecord } from "#shared";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.js";
import { reconcileGovernedExternalTaskAlerts } from "./governed_external_task_alerts.js";

describe("governed external task alerts", () => {
  it("persists alert openings and recoveries for worker and run conditions", async () => {
    const persistence = createMemoryPlatformPersistence();
    const governedTasks = persistence.governedExternalTasks;
    assert(governedTasks);
    const now = new Date("2026-07-16T04:00:00.000Z");
    const thresholds = { workerHeartbeatStaleAfterMs: 120_000, queueAgeWarningMs: 900_000 };
    const worker = workerRecord({
      status: "offline",
      desiredState: "disabled",
      lastHeartbeatAt: "2026-07-16T03:00:00.000Z"
    });
    const failed = runRecord("failed-run", "failed", "2026-07-16T03:55:00.000Z");
    const queued = runRecord("queued-run", "queued", "2026-07-16T03:00:00.000Z");

    const opened = await reconcileGovernedExternalTaskAlerts({
      persistence: governedTasks,
      namespace: "test",
      workers: [worker],
      runs: [failed, queued],
      thresholds,
      now
    });
    assert.deepEqual(opened.summary, { warning: 3, critical: 2 });
    assert.deepEqual(new Set(opened.activeAlerts.map((alert) => alert.kind)), new Set([
      "worker_offline",
      "worker_disabled",
      "worker_heartbeat_stale",
      "run_failed",
      "queue_age_exceeded"
    ]));
    assert.equal(opened.events.length, 5);
    assert.equal(opened.events.every((event) => event.action === "opened"), true);

    const retry = { ...runRecord("retry-run", "running", now.toISOString()), retryOfRunId: failed.runId };
    const recovered = await reconcileGovernedExternalTaskAlerts({
      persistence: governedTasks,
      namespace: "test",
      workers: [workerRecord({ lastHeartbeatAt: now.toISOString() })],
      runs: [{ ...queued, status: "running" }, failed, retry],
      thresholds,
      now: new Date("2026-07-16T04:01:00.000Z")
    });
    assert.deepEqual(recovered.summary, { warning: 0, critical: 0 });
    assert.equal(recovered.activeAlerts.length, 0);
    assert.equal(recovered.events.length, 10);
    assert.equal(recovered.events.slice(0, 5).every((event) => event.action === "resolved"), true);
  });
});

function workerRecord(overrides: Partial<GovernedExternalTaskWorkerRecord> = {}): GovernedExternalTaskWorkerRecord {
  return {
    kind: "governed_external_task_worker",
    workerId: "worker-one",
    principalId: "worker-principal",
    status: "online",
    desiredState: "active",
    supportedTaskIds: ["task-one"],
    startedAt: "2026-07-16T00:00:00.000Z",
    lastHeartbeatAt: "2026-07-16T04:00:00.000Z",
    offlineAfterMs: 60_000,
    capacity: 1,
    activeRunCount: 0,
    availableCapacity: 1,
    ...overrides
  };
}

function runRecord(
  runId: string,
  status: GovernedExternalTaskRunRecord["status"],
  queuedAt: string
): GovernedExternalTaskRunRecord {
  return {
    kind: "governed_external_task_run",
    runId,
    taskId: "task-one",
    idempotencyKey: `key-${runId}`,
    approvalId: "approval-one",
    status,
    requestedBy: "requester",
    approvedBy: "reviewer",
    parameters: {},
    attempt: 1,
    maxAttempts: 2,
    createdAt: queuedAt,
    updatedAt: queuedAt,
    queuedAt
  };
}
