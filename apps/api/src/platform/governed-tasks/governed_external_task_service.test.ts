import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ControlPanelApprovalRecord } from "#shared/control-panel";
import type { GovernedExternalTaskRunRecord, GovernedExternalTaskWorkerRecord } from "#shared";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  GOVERNED_EXTERNAL_TASK_AREA,
  GOVERNED_EXTERNAL_TASK_RECORD_TYPE,
  GOVERNED_EXTERNAL_TASK_WORKER_RECORD_TYPE,
  createGovernedExternalTaskService,
  governedExternalTaskApprovalConsumptionKey,
  governedExternalTaskRequestDigest
} from "./governed_external_task_service.js";
import {
  parseGovernedExternalTaskAlertThresholds,
  parseGovernedExternalTaskSchedulingPolicies
} from "./governed_external_task_registry.js";

describe("governed external task service", () => {
  it("requires an independently approved, task-bound request from the original requester", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createGovernedExternalTaskService({ persistence, namespace: "test" });

    await assert.rejects(
      () => service.enqueue(enqueueRequest(), { actor: "requester", approval: approval({ status: "pending" }) }),
      /requires an approved approval/
    );
    await assert.rejects(
      () => service.enqueue(enqueueRequest(), {
        actor: "requester",
        approval: approval({ requestedBy: "requester", reviewedBy: "REQUESTER" })
      }),
      /different account/
    );
    await assert.rejects(
      () => service.enqueue(enqueueRequest(), {
        actor: "other-requester",
        approval: approval()
      }),
      /enqueue actor must match/
    );
    await assert.rejects(
      () => service.enqueue(enqueueRequest(), {
        actor: "requester",
        approval: approval({ payload: { governedTaskId: "another-task" } })
      }),
      /not bound to the immutable governed task request/
    );
    await assert.rejects(
      () => service.enqueue({ ...enqueueRequest(), parameters: { changed: true } }, {
        actor: "requester",
        approval: approval()
      }),
      /immutable governed task request/
    );
    await assert.rejects(
      () => service.enqueue(enqueueRequest(), {
        actor: "requester",
        approval: approval({ consumption: undefined })
      }),
      /must be consumed/
    );
  });

  it("rejects task ids that are not present in the server-owned registry", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createGovernedExternalTaskService({
      persistence,
      namespace: "test",
      schedulingPolicies: [{ taskId: enqueueRequest().taskId, maxConcurrentRuns: 1 }]
    });
    await assert.rejects(
      () => service.enqueue({ ...enqueueRequest(), taskId: "unregistered-task" }, {
        actor: "requester",
        approval: approval()
      }),
      /not registered/
    );
    await assert.rejects(
      () => service.heartbeatWorker({
        workerId: "worker-one",
        supportedTaskIds: ["unregistered-task"],
        startedAt: "2026-07-15T00:00:00.000Z"
      }, "service-principal"),
      /not registered/
    );
    await assert.rejects(
      () => service.claim({ workerId: "worker-one", supportedTaskIds: ["unregistered-task"] }),
      /not registered/
    );
  });

  it("bounds worker and claim capability arrays before persistence", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createGovernedExternalTaskService({ persistence, namespace: "test" });
    const supportedTaskIds = Array.from({ length: 257 }, (_, index) => `task-${index}`);

    await assert.rejects(
      () => service.heartbeatWorker({
        workerId: "worker-one",
        supportedTaskIds,
        startedAt: "2026-07-15T00:00:00.000Z"
      }, "service-principal"),
      /at most 256 entries/
    );
    await assert.rejects(
      () => service.claim({ workerId: "worker-one", supportedTaskIds }),
      /at most 256 entries/
    );
  });

  it("enqueues idempotently, leases externally, heartbeats, and records terminal success", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createGovernedExternalTaskService({ persistence, namespace: "test" });

    const first = await service.enqueue(enqueueRequest(), { actor: "requester", approval: approval() });
    const duplicate = await service.enqueue(enqueueRequest(), { actor: "requester", approval: approval() });
    assert.equal(first.created, true);
    assert.equal(duplicate.created, false);
    assert.equal(duplicate.run.runId, first.run.runId);

    const unsupported = await service.claim({ workerId: "worker-one", supportedTaskIds: ["other-task"] });
    assert.equal(unsupported.claimed, false);

    const claim = await service.claim({
      workerId: "worker-one",
      supportedTaskIds: ["platform.db-scale-evidence.multi-hour"],
      leaseMs: 30_000
    });
    assert.equal(claim.claimed, true);
    assert.equal(claim.run?.status, "running");
    assert.equal(claim.run?.attempt, 1);
    assert.ok(claim.run?.leaseToken);

    await assert.rejects(
      () => service.heartbeat(first.run.runId, { workerId: "worker-two", leaseToken: claim.run!.leaseToken! }),
      /lease ownership mismatch/
    );
    const heartbeat = await service.heartbeat(first.run.runId, {
      workerId: "worker-one",
      leaseToken: claim.run!.leaseToken!,
      leaseMs: 60_000
    });
    assert.equal(heartbeat.run.status, "running");
    assert.ok(heartbeat.run.lastHeartbeatAt);

    const completed = await service.complete(first.run.runId, {
      workerId: "worker-one",
      leaseToken: claim.run!.leaseToken!,
      status: "succeeded",
      exitCode: 0,
      summary: "36 evidence windows completed",
      artifactRefs: ["artifacts/db-scale-evidence/latest.json"]
    });
    assert.equal(completed.run.status, "succeeded");
    assert.equal(completed.run.workerId, undefined);
    assert.equal(completed.run.leaseToken, undefined);
    assert.equal(completed.run.exitCode, 0);
    assert.deepEqual(completed.run.artifactRefs, ["artifacts/db-scale-evidence/latest.json"]);

    const list = await service.list();
    assert.equal(list.summary.succeeded, 1);
    assert.equal(list.summary.running, 0);
  });

  it("claims the oldest eligible run beyond the first persistence page", async () => {
    const persistence = createMemoryPlatformPersistence();
    const governedTasks = persistence.governedExternalTasks;
    assert(governedTasks);
    const taskId = enqueueRequest().taskId;
    const oldest = queuedRun("oldest-run", taskId, "2026-07-15T00:00:00.000Z");
    const newer = Array.from({ length: 500 }, (_, index) => queuedRun(
      `newer-run-${String(index).padStart(3, "0")}`,
      taskId,
      new Date(Date.parse("2026-07-15T00:00:01.000Z") + index * 1_000).toISOString()
    ));
    await governedTasks.commit("test", [oldest, ...newer].map((run) => ({
      kind: "run.upsert" as const,
      record: {
        recordId: run.runId,
        payload: run,
        createdAt: run.createdAt,
        updatedAt: run.updatedAt
      }
    })));

    const service = createGovernedExternalTaskService({ persistence, namespace: "test" });
    const claim = await service.claim({ workerId: "worker-one", supportedTaskIds: [taskId] });

    assert.equal(claim.claimed, true);
    assert.equal(claim.run?.runId, oldest.runId);
  });

  it("requeues retryable failures and reclaims expired leases without overlapping live leases", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createGovernedExternalTaskService({ persistence, namespace: "test" });
    const retryRequest = { ...enqueueRequest(), idempotencyKey: "retry-once", maxAttempts: 2 };
    const queued = await service.enqueue(retryRequest, { actor: "requester", approval: approvalFor(retryRequest) });
    const firstClaim = await service.claim({
      workerId: "worker-one",
      supportedTaskIds: [queued.run.taskId],
      leaseMs: 30_000
    });
    const overlapping = await service.claim({ workerId: "worker-two", supportedTaskIds: [queued.run.taskId] });
    assert.equal(overlapping.claimed, false);

    const retried = await service.complete(queued.run.runId, {
      workerId: "worker-one",
      leaseToken: firstClaim.run!.leaseToken!,
      status: "failed",
      retryable: true,
      exitCode: 1,
      error: "temporary database maintenance window"
    });
    assert.equal(retried.run.status, "queued");
    assert.equal(retried.run.attempt, 1);

    const secondClaim = await service.claim({ workerId: "worker-two", supportedTaskIds: [queued.run.taskId] });
    assert.equal(secondClaim.run?.attempt, 2);
    await service.complete(queued.run.runId, {
      workerId: "worker-two",
      leaseToken: secondClaim.run!.leaseToken!,
      status: "failed",
      retryable: true,
      exitCode: 1,
      error: "retry budget exhausted"
    });
    const exhausted = await service.list();
    assert.equal(exhausted.summary.failed, 1);

    const reclaimRequest = { ...enqueueRequest(), idempotencyKey: "expired-lease", maxAttempts: 2 };
    const reclaimQueued = await service.enqueue(reclaimRequest, { actor: "requester", approval: approvalFor(reclaimRequest) });
    const staleClaim = await service.claim({ workerId: "worker-stale", supportedTaskIds: [reclaimQueued.run.taskId] });
    const stored = await persistence.getRecord<GovernedExternalTaskRunRecord>({
      namespace: "test",
      area: GOVERNED_EXTERNAL_TASK_AREA,
      recordType: GOVERNED_EXTERNAL_TASK_RECORD_TYPE,
      recordId: reclaimQueued.run.runId
    });
    assert.ok(stored);
    await persistence.upsertRecord({
      ...stored!,
      updatedAt: "2026-07-15T00:00:00.000Z",
      payload: {
        ...staleClaim.run!,
        updatedAt: "2026-07-15T00:00:00.000Z",
        leaseUntil: "2026-07-15T00:00:00.000Z"
      }
    }, { updatedAt: stored!.updatedAt, payloadStatus: "running" });
    const reclaimed = await service.claim({ workerId: "worker-recovery", supportedTaskIds: [reclaimQueued.run.taskId] });
    assert.equal(reclaimed.run?.runId, reclaimQueued.run.runId);
    assert.equal(reclaimed.run?.attempt, 2);
    assert.equal(reclaimed.run?.workerId, "worker-recovery");
  });

  it("cancels queued work, cooperatively cancels leases, and queues linked manual retries", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createGovernedExternalTaskService({ persistence, namespace: "test" });
    const cancellationRequest = { ...enqueueRequest(), idempotencyKey: "governed-cancellation" };
    const queued = await service.enqueue(cancellationRequest, { actor: "requester", approval: approvalFor(cancellationRequest) });

    const cancelled = await service.cancel(queued.run.runId, { reason: "Operator cancelled before execution." }, "admin-two");
    assert.equal(cancelled.run.status, "cancelled");
    assert.equal(cancelled.run.cancellationRequestedBy, "admin-two");
    assert.equal(cancelled.run.cancellationCompletedAt, cancelled.run.cancellationRequestedAt);
    assert.equal((await service.claim({ workerId: "worker-one", supportedTaskIds: [queued.run.taskId] })).claimed, false);

    const retry = await service.retry(cancelled.run.runId, { reason: "Configuration corrected." }, "admin-two");
    assert.equal(retry.run.status, "queued");
    assert.equal(retry.run.retryOfRunId, cancelled.run.runId);
    assert.equal(retry.run.retryRequestedBy, "admin-two");
    assert.notEqual(retry.run.runId, cancelled.run.runId);
    await assert.rejects(
      () => service.retry(cancelled.run.runId, { reason: "Duplicate retry." }, "admin-two"),
      /already has active retry/
    );

    const claim = await service.claim({ workerId: "worker-one", supportedTaskIds: [retry.run.taskId] });
    assert.equal(claim.run?.status, "running");
    await assert.rejects(
      () => service.complete(retry.run.runId, {
        workerId: "worker-one",
        leaseToken: claim.run!.leaseToken!,
        status: "cancelled"
      }),
      /cancellation was not requested/
    );
    const requested = await service.cancel(retry.run.runId, { reason: "Operator requested cooperative stop." }, "admin-two");
    assert.equal(requested.run.status, "running");
    assert.equal(requested.run.cancellationReason, "Operator requested cooperative stop.");
    const heartbeat = await service.heartbeat(retry.run.runId, {
      workerId: "worker-one",
      leaseToken: claim.run!.leaseToken!
    });
    assert.ok(heartbeat.run.cancellationRequestedAt);
    const stopped = await service.complete(retry.run.runId, {
      workerId: "worker-one",
      leaseToken: claim.run!.leaseToken!,
      status: "cancelled",
      summary: "Worker stopped the command cooperatively."
    });
    assert.equal(stopped.run.status, "cancelled");
    assert.ok(stopped.run.cancellationCompletedAt);
    assert.equal(stopped.run.leaseToken, undefined);
    assert.equal((await service.list()).summary.cancelled, 2);
  });

  it("finds an older active manual retry beyond newer terminal retry records", async () => {
    const persistence = createMemoryPlatformPersistence();
    const governedTasks = persistence.governedExternalTasks;
    assert(governedTasks);
    const service = createGovernedExternalTaskService({ persistence, namespace: "test" });
    const manualRetryRequest = { ...enqueueRequest(), idempotencyKey: "manual-retry-active-beyond-page" };
    const queued = await service.enqueue(manualRetryRequest, { actor: "requester", approval: approvalFor(manualRetryRequest) });
    const cancelled = await service.cancel(queued.run.runId, { reason: "Prepare retry history." }, "admin-two");
    const activeRetry = await service.retry(cancelled.run.runId, { reason: "Still active." }, "admin-two");
    const newerTerminalRetries = Array.from({ length: 11 }, (_, index): GovernedExternalTaskRunRecord => ({
      ...activeRetry.run,
      runId: `terminal-retry-${index}`,
      idempotencyKey: `terminal-retry-key-${index}`,
      status: "failed",
      createdAt: `2030-01-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`,
      updatedAt: `2030-01-${String(index + 1).padStart(2, "0")}T00:00:01.000Z`,
      finishedAt: `2030-01-${String(index + 1).padStart(2, "0")}T00:00:01.000Z`
    }));
    await governedTasks.commit("test", newerTerminalRetries.map((run) => ({
      kind: "run.upsert" as const,
      record: {
        recordId: run.runId,
        payload: run,
        createdAt: run.createdAt,
        updatedAt: run.updatedAt
      }
    })));

    await assert.rejects(
      () => service.retry(cancelled.run.runId, { reason: "Must not overlap." }, "admin-two"),
      new RegExp(`already has active retry ${activeRetry.run.runId}`)
    );
  });

  it("allows only one live run per task id across different idempotency keys", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createGovernedExternalTaskService({ persistence, namespace: "test" });
    const firstRequest = { ...enqueueRequest(), idempotencyKey: "task-run-one" };
    const secondRequest = { ...enqueueRequest(), idempotencyKey: "task-run-two" };
    await service.enqueue(firstRequest, { actor: "requester", approval: approvalFor(firstRequest) });
    await service.enqueue(secondRequest, { actor: "requester", approval: approvalFor(secondRequest) });

    const first = await service.claim({ workerId: "worker-one", supportedTaskIds: [enqueueRequest().taskId] });
    const second = await service.claim({ workerId: "worker-two", supportedTaskIds: [enqueueRequest().taskId] });
    assert.equal(first.claimed, true);
    assert.equal(second.claimed, false);

    await service.complete(first.run!.runId, {
      workerId: "worker-one",
      leaseToken: first.run!.leaseToken!,
      status: "succeeded"
    });
    const afterCompletion = await service.claim({ workerId: "worker-two", supportedTaskIds: [enqueueRequest().taskId] });
    assert.equal(afterCompletion.claimed, true);
    assert.notEqual(afterCompletion.run?.runId, first.run?.runId);
  });

  it("applies declarative per-task concurrency across multiple workers and reports fleet capacity", async () => {
    const persistence = createMemoryPlatformPersistence();
    const taskId = enqueueRequest().taskId;
    const service = createGovernedExternalTaskService({
      persistence,
      namespace: "test",
      schedulingPolicies: [{ taskId, maxConcurrentRuns: 2 }]
    });
    for (const idempotencyKey of ["parallel-one", "parallel-two", "parallel-three"]) {
      const parallelRequest = { ...enqueueRequest(), idempotencyKey };
      await service.enqueue(parallelRequest, { actor: "requester", approval: approvalFor(parallelRequest) });
    }
    const startedAt = new Date().toISOString();
    for (const [workerId, principalId] of [["worker-one", "principal-one"], ["worker-two", "principal-two"]]) {
      await service.heartbeatWorker({ workerId, supportedTaskIds: [taskId], startedAt }, principalId);
    }
    const first = await service.claim({ workerId: "worker-one", supportedTaskIds: [taskId] });
    const second = await service.claim({ workerId: "worker-two", supportedTaskIds: [taskId] });
    const blocked = await service.claim({ workerId: "worker-three", supportedTaskIds: [taskId] });
    assert.equal(first.claimed, true);
    assert.equal(second.claimed, true);
    assert.equal(blocked.claimed, false);

    const list = await service.list();
    assert.deepEqual(list.fleetCapacity, {
      registeredWorkers: 2,
      onlineWorkers: 2,
      activeWorkers: 2,
      totalSlots: 2,
      usedSlots: 2,
      availableSlots: 0
    });
    assert.deepEqual(list.schedulingPolicies, [{
      taskId,
      maxConcurrentRuns: 2,
      eligibleWorkers: 2,
      activeRuns: 2,
      queuedRuns: 1,
      effectiveCapacity: 2,
      availableCapacity: 0
    }]);
    assert.equal(list.workers.find((worker) => worker.workerId === "worker-one")?.activeRunCount, 1);
  });

  it("parses bounded scheduling policy from the shared declarative registry", () => {
    assert.deepEqual(parseGovernedExternalTaskSchedulingPolicies({
      kind: "governed_external_task_registry",
      version: 1,
      tasks: [{ id: "task.one", maxConcurrentRuns: 3 }]
    }), [{ taskId: "task.one", maxConcurrentRuns: 3 }]);
    assert.deepEqual(parseGovernedExternalTaskSchedulingPolicies({
      kind: "governed_external_task_registry",
      version: 1,
      tasks: [{ id: "provider.task", maxConcurrentRuns: 1, claimEnabled: false }]
    }), [{ taskId: "provider.task", maxConcurrentRuns: 1, claimEnabled: false }]);
    assert.deepEqual(parseGovernedExternalTaskSchedulingPolicies({
      kind: "governed_external_task_registry",
      version: 1,
      tasks: [{ id: "provider.task/v1", maxConcurrentRuns: 1, claimEnabled: false }]
    }), [{ taskId: "provider.task/v1", maxConcurrentRuns: 1, claimEnabled: false }]);
    assert.throws(() => parseGovernedExternalTaskSchedulingPolicies({
      kind: "governed_external_task_registry",
      version: 1,
      tasks: [{ id: "task.one", maxConcurrentRuns: 0 }]
    }), /between 1 and 32/);
  });

  it("keeps registered provider tasks unclaimable until their isolated worker boundary is enabled", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createGovernedExternalTaskService({
      persistence,
      namespace: "test",
      schedulingPolicies: [{ taskId: enqueueRequest().taskId, maxConcurrentRuns: 1, claimEnabled: false }]
    });
    await service.enqueue(enqueueRequest(), { actor: "requester", approval: approval() });
    await assert.rejects(() => service.heartbeatWorker({
      workerId: "generic-worker",
      supportedTaskIds: [enqueueRequest().taskId],
      startedAt: "2026-07-23T00:00:00.000Z"
    }, "generic-principal"), /not claim-enabled/);
    await assert.rejects(
      () => service.claim({ workerId: "generic-worker", supportedTaskIds: [enqueueRequest().taskId] }),
      /not claim-enabled/
    );
  });

  it("parses bounded alert thresholds from the shared declarative registry", () => {
    assert.deepEqual(parseGovernedExternalTaskAlertThresholds({
      kind: "governed_external_task_registry",
      version: 1,
      alerts: { workerHeartbeatStaleAfterMs: 120_000, queueAgeWarningMs: 900_000 }
    }), { workerHeartbeatStaleAfterMs: 120_000, queueAgeWarningMs: 900_000 });
    assert.throws(() => parseGovernedExternalTaskAlertThresholds({
      kind: "governed_external_task_registry",
      version: 1,
      alerts: { workerHeartbeatStaleAfterMs: 1, queueAgeWarningMs: 900_000 }
    }), /workerHeartbeatStaleAfterMs/);
  });

  it("registers authenticated worker presence and derives offline state from persistent heartbeats", async () => {
    const persistence = createMemoryPlatformPersistence();
    const service = createGovernedExternalTaskService({ persistence, namespace: "test" });
    const request = {
      workerId: "governed-task-worker",
      supportedTaskIds: ["platform.db-scale-evidence.multi-hour"],
      startedAt: "2026-07-16T00:00:00.000Z",
      offlineAfterMs: 30_000,
      version: "1",
      hostname: "worker-host",
      processId: 1234
    };

    await assert.rejects(
      () => service.authorizeWorker("governed-task-worker", "svcuser-one"),
      /must register before claiming/
    );
    const heartbeat = await service.heartbeatWorker(request, "svcuser-one");
    assert.equal(heartbeat.worker.status, "online");
    assert.equal(heartbeat.worker.desiredState, "active");
    assert.equal(heartbeat.worker.principalId, "svcuser-one");
    await service.authorizeWorker("governed-task-worker", "svcuser-one");
    await assert.rejects(
      () => service.authorizeWorker("governed-task-worker", "svcuser-two"),
      /registered to a different principal/
    );
    await assert.rejects(
      () => service.heartbeatWorker(request, "svcuser-two"),
      /registered to a different principal/
    );

    const online = await service.list();
    assert.equal(online.workerSummary.online, 1);
    assert.equal(online.workerSummary.offline, 0);
    assert.deepEqual(online.workerLifecycleSummary, { active: 1, draining: 0, disabled: 0 });
    assert.deepEqual(online.workers[0]?.supportedTaskIds, ["platform.db-scale-evidence.multi-hour"]);
    assert.equal(online.workers[0]?.capacity, 1);
    assert.equal(online.workers[0]?.availableCapacity, 1);

    const draining = await service.setWorkerLifecycle("governed-task-worker", {
      desiredState: "draining",
      reason: "Drain before runtime maintenance."
    }, "admin-two");
    assert.equal(draining.worker.desiredState, "draining");
    assert.equal(draining.worker.lifecycleChangedBy, "admin-two");
    await service.authorizeWorker("governed-task-worker", "svcuser-one");
    await assert.rejects(
      () => service.authorizeWorker("governed-task-worker", "svcuser-one", { requireActive: true }),
      /is not active/
    );
    const drainingHeartbeat = await service.heartbeatWorker(request, "svcuser-one");
    assert.equal(drainingHeartbeat.worker.desiredState, "draining");
    const selfStatus = await service.getWorker("governed-task-worker", "svcuser-one");
    assert.equal(selfStatus.worker.desiredState, "draining");
    assert.equal(selfStatus.worker.activeRunId, undefined);
    await assert.rejects(
      () => service.getWorker("governed-task-worker", "svcuser-two"),
      /registered to a different principal/
    );
    const drainedList = await service.list();
    assert.deepEqual(drainedList.workerLifecycleSummary, { active: 0, draining: 1, disabled: 0 });
    await service.setWorkerLifecycle("governed-task-worker", {
      desiredState: "active",
      reason: "Maintenance completed."
    }, "admin-two");
    await service.authorizeWorker("governed-task-worker", "svcuser-one", { requireActive: true });
    const audit = await service.listWorkerLifecycleAudit();
    assert.equal(audit.events.length, 2);
    assert.deepEqual(audit.events.map((event) => [event.previousState, event.nextState]), [
      ["draining", "active"],
      ["active", "draining"]
    ]);
    assert.equal(audit.events[0]?.changedBy, "admin-two");
    assert.equal(audit.events[0]?.reason, "Maintenance completed.");
    assert.match(audit.events[0]?.changedAt ?? "", /^\d{4}-\d{2}-\d{2}T/);

    const stored = await persistence.getRecord<GovernedExternalTaskWorkerRecord>({
      namespace: "test",
      area: GOVERNED_EXTERNAL_TASK_AREA,
      recordType: GOVERNED_EXTERNAL_TASK_WORKER_RECORD_TYPE,
      recordId: "governed-task-worker"
    });
    assert.ok(stored);
    await persistence.upsertRecord({
      ...stored!,
      updatedAt: "2026-07-15T00:00:00.000Z",
      payload: {
        ...stored!.payload,
        lastHeartbeatAt: "2026-07-15T00:00:00.000Z"
      }
    }, { updatedAt: stored!.updatedAt });
    const offline = await service.list();
    assert.equal(offline.workerSummary.online, 0);
    assert.equal(offline.workerSummary.offline, 1);
    assert.equal(offline.workers[0]?.status, "offline");
    await assert.rejects(
      () => service.authorizeWorker("governed-task-worker", "svcuser-one"),
      /heartbeat is offline/
    );
  });

  it("uses administrator-owned routing bindings and rejects worker capability escalation", async () => {
    const persistence = createMemoryPlatformPersistence();
    const taskId = enqueueRequest().taskId;
    const service = createGovernedExternalTaskService({
      persistence,
      namespace: "test",
      schedulingPolicies: [
        { taskId, maxConcurrentRuns: 1 },
        { taskId: "another-task", maxConcurrentRuns: 1 }
      ]
    });
    await service.heartbeatWorker({
      workerId: "routed-worker",
      supportedTaskIds: [taskId],
      startedAt: "2026-07-16T00:00:00.000Z"
    }, "routed-principal");
    await service.setWorkerLifecycle("routed-worker", {
      desiredState: "active",
      reason: "Assign the worker to the approved project Fleet.",
      routingBindings: [{
        taskId,
        projectId: "project-a",
        resourceType: "simulation_worker_fleet",
        resourceId: "project-a"
      }]
    }, "platform-admin");

    const governedTasks = persistence.governedExternalTasks;
    assert(governedTasks);
    const wrongProject = {
      ...queuedRun("project-b-run", taskId, "2026-07-16T00:00:00.000Z"),
      routing: {
        projectId: "project-b",
        resourceType: "simulation_worker_fleet",
        resourceId: "project-b"
      }
    };
    const assignedProject = {
      ...queuedRun("project-a-run", taskId, "2026-07-16T00:00:01.000Z"),
      routing: {
        projectId: "project-a",
        resourceType: "simulation_worker_fleet",
        resourceId: "project-a"
      }
    };
    await governedTasks.commit("test", [wrongProject, assignedProject].map((run) => ({
      kind: "run.upsert" as const,
      record: { recordId: run.runId, payload: run, createdAt: run.createdAt, updatedAt: run.updatedAt }
    })));

    const claim = await service.claim({ workerId: "routed-worker", supportedTaskIds: [taskId] });
    assert.equal(claim.run?.runId, "project-a-run");
    await assert.rejects(
      () => service.claim({ workerId: "routed-worker", supportedTaskIds: ["another-task"] }),
      /exceeds the worker's registered capabilities/
    );

    const heartbeat = await service.heartbeatWorker({
      workerId: "routed-worker",
      supportedTaskIds: [taskId],
      startedAt: "2026-07-16T00:00:00.000Z"
    }, "routed-principal");
    assert.deepEqual(heartbeat.worker.routingBindings, [{
      taskId,
      projectId: "project-a",
      resourceType: "simulation_worker_fleet",
      resourceId: "project-a"
    }]);
  });
});

function enqueueRequest() {
  return {
    taskId: "platform.db-scale-evidence.multi-hour",
    idempotencyKey: "approval-one:multi-hour",
    approvalId: "approval-one",
    parameters: { strict: true }
  };
}

function queuedRun(runId: string, taskId: string, queuedAt: string): GovernedExternalTaskRunRecord {
  return {
    kind: "governed_external_task_run",
    runId,
    taskId,
    idempotencyKey: `key-${runId}`,
    approvalId: "approval-one",
    status: "queued",
    requestedBy: "requester",
    approvedBy: "reviewer",
    parameters: {},
    attempt: 0,
    maxAttempts: 1,
    createdAt: queuedAt,
    updatedAt: queuedAt,
    queuedAt
  };
}

function approval(overrides: Partial<ControlPanelApprovalRecord> = {}): ControlPanelApprovalRecord {
  return approvalFor(enqueueRequest(), overrides);
}

function approvalFor(
  request: ReturnType<typeof enqueueRequest>,
  overrides: Partial<ControlPanelApprovalRecord> = {}
): ControlPanelApprovalRecord {
  const requestDigest = governedExternalTaskRequestDigest(request);
  return {
    approvalId: "approval-one",
    kind: "control_panel_approval",
    moduleId: "actions",
    title: "Run platform evidence",
    status: "approved",
    createdAt: "2026-07-15T00:00:00.000Z",
    updatedAt: "2026-07-15T00:01:00.000Z",
    requestedAt: "2026-07-15T00:00:00.000Z",
    requestedBy: "requester",
    reviewedAt: "2026-07-15T00:01:00.000Z",
    reviewedBy: "reviewer",
    payload: {
      kind: "governed_external_task_request",
      governedTaskId: request.taskId,
      idempotencyKey: request.idempotencyKey,
      requestDigest
    },
    consumption: {
      consumer: "governed-external-task",
      idempotencyKey: governedExternalTaskApprovalConsumptionKey(request),
      consumedAt: "2026-07-15T00:01:01.000Z",
      consumedBy: "requester"
    },
    ...overrides
  };
}
