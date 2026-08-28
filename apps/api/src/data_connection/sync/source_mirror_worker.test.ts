import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionConnectorRequest,
  DataConnectionRegistryResponse,
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSourceMirrorCheckpointDrainRequest,
  DataConnectionSourceMirrorCheckpointDrainResponse,
  DataConnectionSyncRunRequest,
  DataConnectionSyncRunResponse
} from "#shared/data-connection";
import { createPlatformProjectionWorkerService } from "../../core/persistence/platform_projection_workers.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createDataConnectionServiceFromConnectors } from "../connectors/service.js";
import { serviceOptions, sourceMirrorRunRecord, windchillArtifactAdapter } from "../connectors/service.test_support.js";
import { createDataConnectionSourceMirrorStore } from "../storage/source_mirror_store.js";
import { withMemoryDataConnectionMirrorGenerations } from "../storage/data_connection_mirror_generation_memory.test_support.js";
import {
  controlDataConnectionSourceMirrorCheckpoint,
  createDataConnectionSourceMirrorProjectionWorker,
  drainDataConnectionSourceMirrorCheckpoints,
  runDataConnectionSourceMirrorProjectionBatch
} from "./source_mirror_worker.js";

const TEST_TENANT = { organizationId: "platform", spaceId: "platform-default" } as const;

describe("Data Connection source mirror projection worker", () => {
  it("drains due checkpoints through the Data Connection service", async () => {
    const requests: DataConnectionSourceMirrorCheckpointDrainRequest[] = [];
    const worker = createDataConnectionSourceMirrorProjectionWorker({
      workerId: "runtime:data-connection-source-mirror-checkpoints",
      storage: { namespace: "runtime" },
      dataConnection: {
        reconcileSourceMirrorAlertSubscriptions: async () => emptyAlertSweep(),
        drainSourceMirrorCheckpoints: async (request) => {
          requests.push(request);
          return drainResponse({ completed: 2, drained: 2 });
        }
      },
      limit: 7,
      clock: fixedClock("2026-06-22T00:00:00.000Z", "2026-06-22T00:00:01.000Z")
    });

    assert.equal(worker.namespace, "runtime");
    assert.equal(worker.area, "data-connection");
    assert.equal(worker.stream, "source-mirror-checkpoints");
    assert.equal(worker.projectionId, "data-connection.source-mirror-checkpoints");

    const result = await worker.runBatch();

    assert.equal(result.status, "completed");
    assert.equal(result.claimedAt, "2026-06-22T00:00:00.000Z");
    assert.equal(result.leaseUntil, "2026-06-22T00:00:01.000Z");
    assert.equal(result.transactionCount, 2);
    assert.deepEqual(result.transactions, []);
    assert.deepEqual(requests[0], {
      requestedBy: "platform.data-connection.source-mirror-worker",
      workerId: "runtime:data-connection-source-mirror-checkpoints",
      limit: 7,
      now: "2026-06-22T00:00:00.000Z"
    });
  });

  it("stops the projection drain loop when checkpoints only block", async () => {
    let drains = 0;
    const service = createPlatformProjectionWorkerService([
      createDataConnectionSourceMirrorProjectionWorker({
        workerId: "runtime:data-connection-source-mirror-checkpoints",
        dataConnection: {
          reconcileSourceMirrorAlertSubscriptions: async () => emptyAlertSweep(),
          drainSourceMirrorCheckpoints: async () => {
            drains += 1;
            return drainResponse({ completed: 0, blocked: 1, drained: 1 });
          }
        },
        clock: fixedClock("2026-06-22T00:00:00.000Z", "2026-06-22T00:00:01.000Z")
      })
    ]);

    const drain = await service.drain({ maxBatchesPerWorker: 5 });

    assert.equal(drains, 1);
    assert.equal(drain.workers.length, 1);
    assert.equal(drain.workers[0]?.status, "empty");
    assert.equal(drain.workers[0]?.transactionCount, 1);
    assert.equal(drain.summary.empty, 1);
    assert.equal(drain.summary.transactions, 1);
  });

  it("bounds worker batch limits before calling the service", async () => {
    const requests: DataConnectionSourceMirrorCheckpointDrainRequest[] = [];
    const result = await runDataConnectionSourceMirrorProjectionBatch({
      workerId: "runtime:data-connection-source-mirror-checkpoints",
      limit: 500,
      dataConnection: {
        reconcileSourceMirrorAlertSubscriptions: async () => emptyAlertSweep(),
        drainSourceMirrorCheckpoints: async (request) => {
          requests.push(request);
          return drainResponse({ completed: 0, drained: 0 });
        }
      },
      clock: fixedClock("2026-06-22T00:00:00.000Z", "2026-06-22T00:00:00.000Z")
    });

    assert.equal(result.status, "empty");
    assert.equal(requests[0]?.limit, 50);
  });

  it("drains runnable due checkpoints without being blocked by a non-runnable checkpoint page", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime" },
      persistence
    });
    for (let index = 0; index < 500; index += 1) {
      await store.writeCheckpoint(sourceMirrorCheckpointRecord({
        checkpointId: `checkpoint-paused-${String(index).padStart(3, "0")}`,
        mirrorId: `mirror-paused-${String(index).padStart(3, "0")}`,
        status: "paused",
        nextRunAt: "2026-06-21T00:00:00.000Z"
      }));
    }
    await store.writeCheckpoint(sourceMirrorCheckpointRecord({
      checkpointId: "checkpoint-ready-after-first-page",
      mirrorId: "mirror-ready-after-first-page",
      status: "ready",
      nextRunAt: "2026-06-22T00:00:00.000Z"
    }));

    const runRequests: string[] = [];
    const drain = await drainDataConnectionSourceMirrorCheckpoints(
      store,
      sourceMirrorRegistry(),
      {
        requestedBy: "source-mirror-worker-test",
        limit: 1,
        now: "2026-06-22T00:01:00.000Z"
      },
      {},
      async (request) => {
        runRequests.push(request.syncIds[0] ?? "");
        return syncRunResponse();
      }
    );

    assert.equal(drain.summary.due, 1);
    assert.equal(drain.summary.completed, 1);
    assert.deepEqual(runRequests, ["sync-source-one"]);
    assert.equal(drain.checkpoints[0]?.checkpointId, "checkpoint-ready-after-first-page");
  });

  it("fails closed when the due checkpoint cursor does not advance", async () => {
    const persistence = createMemoryPlatformPersistence();
    const audit = persistence.dataConnectionAudit;
    assert.ok(audit);
    const repeatedCursor = {
      dueAt: "2026-07-22T00:00:00.000Z",
      checkpointId: "checkpoint-stalled"
    };
    audit.listSourceMirrorCheckpointsPage = async () => ({
      checkpoints: [],
      limit: 2,
      nextCursor: repeatedCursor
    });
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime" },
      persistence
    });

    await assert.rejects(
      drainDataConnectionSourceMirrorCheckpoints(
        store,
        sourceMirrorRegistry(),
        {
          requestedBy: "source-mirror-worker-test",
          limit: 2,
          now: "2026-07-22T00:01:00.000Z"
        },
        {},
        async () => syncRunResponse()
      ),
      /source mirror checkpoint pagination cursor did not advance/
    );
  });

  it("does not auto-drain ready checkpoints without a scheduled due time", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime" },
      persistence
    });
    await store.writeCheckpoint(sourceMirrorCheckpointRecord({
      checkpointId: "checkpoint-ready-unscheduled",
      mirrorId: "mirror-ready-unscheduled",
      status: "ready"
    }));

    const runRequests: DataConnectionSyncRunRequest[] = [];
    const drain = await drainDataConnectionSourceMirrorCheckpoints(
      store,
      sourceMirrorRegistry(),
      {
        requestedBy: "source-mirror-worker-test",
        limit: 1,
        now: "2026-06-22T00:01:00.000Z"
      },
      {},
      async (request) => {
        runRequests.push(request);
        return syncRunResponse();
      }
    );

    assert.equal(drain.summary.due, 0);
    assert.equal(drain.summary.drained, 0);
    assert.equal(drain.summary.completed, 0);
    assert.deepEqual(runRequests, []);
  });

  it("drains replay-required checkpoints without a scheduled due time", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime" },
      persistence
    });
    await store.writeCheckpoint(sourceMirrorCheckpointRecord({
      checkpointId: "checkpoint-replay-unscheduled",
      mirrorId: "mirror-replay-unscheduled",
      status: "replay_required",
      replayFromCheckpoint: "cursor-one",
      replayReason: "repair"
    }));

    const runRequests: DataConnectionSyncRunRequest[] = [];
    const drain = await drainDataConnectionSourceMirrorCheckpoints(
      store,
      sourceMirrorRegistry(),
      {
        requestedBy: "source-mirror-worker-test",
        limit: 1,
        now: "2026-06-22T00:01:00.000Z"
      },
      {},
      async (request) => {
        runRequests.push(request);
        return syncRunResponse();
      }
    );

    assert.equal(drain.summary.due, 1);
    assert.equal(drain.summary.completed, 1);
    assert.equal(runRequests[0]?.syncIds[0], "sync-source-one");
  });

  it("claims a single-consumer lease before dispatch and clears it only after commit", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime" },
      persistence
    });
    await store.writeCheckpoint(sourceMirrorCheckpointRecord({
      nextRunAt: "2026-06-22T00:00:00.000Z"
    }));
    const lockKeys: string[] = [];

    const drain = await drainDataConnectionSourceMirrorCheckpoints(
      store,
      sourceMirrorRegistry(),
      {
        requestedBy: "source-mirror-worker-test",
        workerId: "worker-one",
        leaseDurationMs: 60_000,
        limit: 1,
        now: "2026-06-22T00:01:00.000Z"
      },
      {},
      async () => {
        const claimed = await store.getCheckpoint("checkpoint-one");
        assert.equal(claimed?.status, "running");
        assert.equal(claimed?.leaseOwner, "worker-one");
        assert.equal(claimed?.leaseExpiresAt, "2026-06-22T00:02:00.000Z");
        return syncRunResponse();
      },
      [],
      async (key, task) => {
        lockKeys.push(key);
        return task();
      }
    );

    const committed = await store.getCheckpoint("checkpoint-one");
    assert.equal(drain.summary.completed, 1);
    assert.equal(lockKeys.length, 1);
    assert.equal(committed?.status, "ready");
    assert.equal(committed?.leaseOwner, undefined);
    assert.equal(committed?.leaseExpiresAt, undefined);
    assert.equal(committed?.consecutiveFailures, undefined);
  });

  it("preserves the cursor and persists exponential replay backoff after connector failure", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime" },
      persistence
    });
    await store.writeCheckpoint(sourceMirrorCheckpointRecord({
      checkpoint: "lsn-before",
      nextRunAt: "2026-06-22T00:00:00.000Z"
    }));

    const drain = await drainDataConnectionSourceMirrorCheckpoints(
      store,
      sourceMirrorRegistry(),
      {
        workerId: "worker-one",
        limit: 1,
        now: "2026-06-22T00:01:00.000Z"
      },
      {},
      async () => {
        throw new Error("connector unavailable");
      },
      [{
        scheduleId: "schedule-one",
        syncId: "sync-source-one",
        syncName: "Sync source one",
        sourceId: "source-one",
        sourceName: "Source one",
        status: "active",
        schedule: "every minute",
        intervalMs: 60_000,
        nextRunAt: "2026-06-22T00:00:00.000Z",
        dryRun: false,
        operationalPolicy: {
          ingestionSemantics: "change_data_capture",
          eventTime: { mode: "processing_time" },
          freshnessObjective: {
            kind: "internal_slo",
            maxDataAgeSeconds: 60,
            upstreamSlaVerified: false
          },
          executionBudget: {
            maxConnectorCalls: 5,
            maxWallClockMs: 60_000
          },
          failurePolicy: {
            maxConsecutiveFailures: 3,
            initialBackoffMs: 1_000,
            maxBackoffMs: 10_000
          }
        },
        createdAt: "2026-06-20T00:00:00.000Z",
        updatedAt: "2026-06-20T00:00:00.000Z",
        diagnostics: []
      }]
    );

    const failed = await store.getCheckpoint("checkpoint-one");
    assert.equal(drain.summary.blocked, 1);
    assert.equal(failed?.status, "replay_required");
    assert.equal(failed?.checkpoint, "lsn-before");
    assert.equal(failed?.replayFromCheckpoint, "lsn-before");
    assert.equal(failed?.nextRunAt, "2026-06-22T00:01:01.000Z");
    assert.equal(failed?.consecutiveFailures, 1);
    assert.equal(failed?.leaseOwner, undefined);
    assert.match(failed?.replayReason ?? "", /connector unavailable/);
  });

  it("renews an active lease and propagates operator cancellation through AbortSignal", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime" },
      persistence
    });
    await store.writeCheckpoint(sourceMirrorCheckpointRecord({
      checkpoint: "lsn-before-cancel",
      nextRunAt: "2026-06-22T00:00:00.000Z"
    }));
    let signalObserved = false;
    const runtimeNow = Date.parse("2026-06-22T00:01:30.000Z");

    const drain = await drainDataConnectionSourceMirrorCheckpoints(
      store,
      sourceMirrorRegistry(),
      {
        workerId: "worker-one",
        leaseDurationMs: 60_000,
        limit: 1,
        now: "2026-06-22T00:01:00.000Z"
      },
      {},
      async (_request, options) => {
        assert.ok(options?.signal);
        signalObserved = true;
        await new Promise<void>((resolve, reject) => {
          options.signal!.addEventListener("abort", () => reject(options.signal!.reason), { once: true });
          setTimeout(async () => {
            const running = await store.getCheckpoint("checkpoint-one");
            assert.equal(running?.leaseExpiresAt, "2026-06-22T00:02:30.000Z");
            const controlled = await controlDataConnectionSourceMirrorCheckpoint(
              store,
              "checkpoint-one",
              {
                action: "cancel",
                reason: "Maintenance window.",
                requestedBy: "operator-test"
              }
            );
            assert.equal(controlled?.checkpoint.status, "paused");
            resolve();
          }, 12);
        });
        if (options.signal!.aborted) throw options.signal!.reason;
        await new Promise<void>((_resolve, reject) => {
          options.signal!.addEventListener("abort", () => reject(options.signal!.reason), { once: true });
        });
        return syncRunResponse();
      },
      [],
      undefined,
      {
        heartbeatIntervalMs: 5,
        now: () => new Date(runtimeNow)
      }
    );

    const paused = await store.getCheckpoint("checkpoint-one");
    assert.equal(signalObserved, true);
    assert.equal(drain.summary.blocked, 1);
    assert.equal(paused?.status, "paused");
    assert.equal(paused?.checkpoint, "lsn-before-cancel");
    assert.equal(paused?.leaseOwner, undefined);
    assert.equal(paused?.replayReason, "Maintenance window.");
    assert.equal(paused?.consecutiveFailures, undefined);
  });

  it("fails closed on active-lease resume and resumes only after the lease is released", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime" },
      persistence
    });
    await store.writeCheckpoint(sourceMirrorCheckpointRecord({
      status: "paused",
      checkpoint: "lsn-resume",
      consecutiveFailures: 3,
      leaseOwner: "worker-one",
      leaseExpiresAt: "2099-01-01T00:00:00.000Z"
    }));

    await assert.rejects(
      () => controlDataConnectionSourceMirrorCheckpoint(store, "checkpoint-one", {
        action: "resume",
        requestedBy: "operator-test"
      }),
      (error: unknown) => (
        error instanceof Error
        && "status" in error
        && error.status === 409
        && /active execution lease/.test(error.message)
      )
    );
    assert.equal(
      await controlDataConnectionSourceMirrorCheckpoint(store, "missing-checkpoint", {
        action: "pause",
        requestedBy: "operator-test"
      }),
      null
    );

    const paused = await store.getCheckpoint("checkpoint-one");
    await store.writeCheckpoint({
      ...paused!,
      leaseExpiresAt: "2020-01-01T00:00:00.000Z"
    });
    const resumed = await controlDataConnectionSourceMirrorCheckpoint(store, "checkpoint-one", {
      action: "resume",
      reason: "Source recovered.",
      requestedBy: "operator-test"
    });

    assert.equal(resumed?.checkpoint.status, "replay_required");
    assert.equal(resumed?.checkpoint.replayFromCheckpoint, "lsn-resume");
    assert.equal(resumed?.checkpoint.replayReason, "Source recovered.");
    assert.equal(resumed?.checkpoint.leaseOwner, undefined);
    assert.equal(resumed?.checkpoint.leaseExpiresAt, undefined);
    assert.equal(resumed?.checkpoint.consecutiveFailures, undefined);
  });

  it("matches checkpoints to the sync id encoded in the mirror id before target refs", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime" },
      persistence
    });
    await store.writeCheckpoint(sourceMirrorCheckpointRecord({
      checkpointId: "source-mirror-checkpoint:source-mirror:project-one:no-resource-type:no-resource:source-one:sync-source-two",
      mirrorId: "source-mirror:project-one:no-resource-type:no-resource:source-one:sync-source-two",
      projectId: "project-one",
      targetDatasetId: "dataset-not-in-registry",
      targetObjectTypeId: "entityset:External/SystemObject",
      mode: "snapshot",
      checkpoint: "cursor-before-append",
      nextRunAt: "2026-06-22T00:00:00.000Z"
    }));

    const runRequests: DataConnectionSyncRunRequest[] = [];
    const drain = await drainDataConnectionSourceMirrorCheckpoints(
      store,
      sourceMirrorRegistry({
        syncs: [{
          id: "sync-source-one",
          sourceId: "source-one",
          name: "Sync source one",
          mode: "incremental",
          status: "ready",
          target: "dataset-one",
          description: "Sync source one",
          schedule: "manual",
          tools: [],
          blockers: [],
          objectRefs: ["dataset-one"]
        }, {
          id: "sync-source-two",
          sourceId: "source-one",
          name: "Sync source two",
          mode: "incremental",
          status: "ready",
          target: "dataset-two",
          description: "Sync source two",
          schedule: "manual",
          transactionType: "append",
          tools: [],
          blockers: [],
          objectRefs: ["dataset-two"]
        }]
      }),
      {
        requestedBy: "source-mirror-worker-test",
        limit: 1,
        now: "2026-06-22T00:01:00.000Z"
      },
      { projectId: "project-one" },
      async (request) => {
        runRequests.push(request);
        return syncRunResponse({ syncId: request.syncIds[0] ?? "sync-source-two" });
      }
    );

    assert.equal(drain.summary.completed, 1);
    assert.equal(drain.results[0]?.syncId, "sync-source-two");
    assert.deepEqual(runRequests.map((request) => request.syncIds[0]), ["sync-source-two"]);
    assert.equal(runRequests[0]?.transactionType, "append");
    assert.equal(runRequests[0]?.sourceCursor, "cursor-before-append");
    assert.equal(runRequests[0]?.checkpointBefore, "cursor-before-append");
    assert.deepEqual(runRequests[0]?.objectRefs, ["entityset:External/SystemObject"]);
  });

  it("does not match checkpoint sync ids across source boundaries", async () => {
    const persistence = createMemoryPlatformPersistence();
    const store = createDataConnectionSourceMirrorStore({
      storage: { namespace: "runtime" },
      persistence
    });
    await store.writeCheckpoint(sourceMirrorCheckpointRecord({
      checkpointId: "source-mirror-checkpoint:source-mirror:project-one:no-resource-type:no-resource:source-two:sync-source-one",
      mirrorId: "source-mirror:project-one:no-resource-type:no-resource:source-two:sync-source-one",
      projectId: "project-one",
      sourceId: "source-two",
      sourceInstanceId: "source-two:instance",
      targetDatasetId: "dataset-not-in-registry",
      targetObjectTypeId: "entityset:External/SystemObject",
      nextRunAt: "2026-06-22T00:00:00.000Z"
    }));

    const runRequests: DataConnectionSyncRunRequest[] = [];
    const drain = await drainDataConnectionSourceMirrorCheckpoints(
      store,
      sourceMirrorRegistry({
        syncs: [{
          id: "sync-source-one",
          sourceId: "source-one",
          name: "Sync source one",
          mode: "incremental",
          status: "ready",
          target: "dataset-one",
          description: "Sync source one",
          schedule: "manual",
          tools: [],
          blockers: [],
          objectRefs: ["dataset-one"]
        }, {
          id: "sync-source-two-a",
          sourceId: "source-two",
          name: "Sync source two A",
          mode: "incremental",
          status: "ready",
          target: "dataset-two-a",
          description: "Sync source two A",
          schedule: "manual",
          tools: [],
          blockers: [],
          objectRefs: ["dataset-two-a"]
        }, {
          id: "sync-source-two-b",
          sourceId: "source-two",
          name: "Sync source two B",
          mode: "incremental",
          status: "ready",
          target: "dataset-two-b",
          description: "Sync source two B",
          schedule: "manual",
          tools: [],
          blockers: [],
          objectRefs: ["dataset-two-b"]
        }]
      }),
      {
        requestedBy: "source-mirror-worker-test",
        limit: 1,
        now: "2026-06-22T00:01:00.000Z"
      },
      { projectId: "project-one" },
      async (request) => {
        runRequests.push(request);
        return syncRunResponse({ syncId: request.syncIds[0] ?? "sync-source-two-a" });
      }
    );

    assert.equal(drain.summary.skipped, 1);
    assert.equal(drain.results[0]?.status, "skipped");
    assert.deepEqual(runRequests, []);
  });

  it("replays failed snapshot checkpoints through the immutable projection worker batch", async () => {
    const calls: DataConnectionConnectorRequest[] = [];
    const service = createDataConnectionServiceFromConnectors({
      ...serviceOptions(),
      persistence: withMemoryDataConnectionMirrorGenerations(createMemoryPlatformPersistence()),
      adapters: [windchillArtifactAdapter(calls)]
    });
    const mirrorId = [
      "source-mirror",
      "demo-manufacturing-ops",
      "data-connection-source",
      "windchill-source",
      "source-windchill-wrs-core",
      "sync-windchill-parts-bom"
    ].join(":");
    await service.upsertSyncSchedule?.({
      syncId: "sync-windchill-parts-bom",
      intervalMs: 60_000,
      nextRunAt: "2026-06-22T00:05:00.000Z",
      dryRun: false,
      requestedBy: "source-mirror-worker-test"
    }, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      resourceType: "data-connection-source"
    });
    await service.recordSourceMirrorRun?.(sourceMirrorRunRecord({
      runId: "windchill-worker-replay-failed",
      mirrorId,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      resourceType: "data-connection-source",
      sourceId: "source-windchill-wrs-core",
      sourceName: "Windchill WRS/OData",
      sourceInstanceId: "source-windchill-wrs-core:instance",
      mode: "snapshot",
      status: "failed",
      targetDatasetId: "ontology/windchill",
      targetObjectTypeId: "entityset:ProdMgmt/Parts",
      checkpointBefore: "cursor-worker-replay",
      checkpointAfter: undefined,
      errorCode: "windchill.timeout",
      errorMessage: "Windchill worker replay source timed out.",
      diagnostics: ["Windchill worker replay source timed out."],
      finishedAt: "2026-06-22T00:05:00.000Z",
      provenance: {
        provider: "source_mirror",
        registryVersion: "test",
        sourceSystem: "windchill"
      }
    }), {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      resourceType: "data-connection-source"
    });

    const result = await runDataConnectionSourceMirrorProjectionBatch({
      workerId: "runtime:data-connection-source-mirror-checkpoints",
      dataConnection: service,
      limit: 1,
      scope: {
        ...TEST_TENANT,
        projectId: "demo-manufacturing-ops",
        resourceId: "windchill-source",
        resourceType: "data-connection-source"
      },
      clock: fixedClock("2026-06-22T00:06:00.000Z", "2026-06-22T00:06:01.000Z")
    });
    const ready = await service.listSourceMirrorCheckpoints?.(10, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      resourceType: "data-connection-source"
    });
    const outputCheckpoints = await service.listSourceMirrorCheckpoints?.(10, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceType: "dataset",
      actor: "system:test",
      sourceAccessMode: "read"
    });
    const outputCheckpoint = outputCheckpoints?.items[0];
    assert.ok(outputCheckpoint?.resourceId);
    assert.ok(outputCheckpoint.targetDatasetId);
    const governedDataset = await service.queryGovernedDataset?.(10, {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      resourceId: outputCheckpoint.resourceId,
      resourceType: "dataset",
      targetDatasetId: outputCheckpoint.targetDatasetId,
      staleAfterSeconds: 90 * 24 * 60 * 60
    });

    assert.equal(result.status, "completed");
    assert.equal(result.transactionCount, 1);
    assert.equal((calls[0] as { dryRun?: boolean } | undefined)?.dryRun, false);
    assert.equal((calls[0] as { transactionType?: string } | undefined)?.transactionType, "snapshot");
    assert.equal((calls[0] as { sourceCursor?: string } | undefined)?.sourceCursor, undefined);
    assert.equal((calls[0] as { checkpointBefore?: string } | undefined)?.checkpointBefore, undefined);
    assert.deepEqual((calls[0] as { objectRefs?: string[] } | undefined)?.objectRefs, ["entityset:ProdMgmt/Parts"]);
    assert.equal(ready?.summary.ready, 1);
    assert.equal(ready?.summary.replayRequired, 0);
    assert.equal(ready?.items[0]?.lastSuccessfulRunId, "windchill-run-live-shape");
    assert.equal(ready?.items[0]?.replayFromCheckpoint, undefined);
    assert.equal(ready?.items[0]?.nextRunAt, "2026-06-22T00:07:00.000Z");
    assert.equal(governedDataset?.storage.kernelRead?.status, "ready");
  });
});

function drainResponse(summary: {
  completed: number;
  drained: number;
  blocked?: number;
  skipped?: number;
}): DataConnectionSourceMirrorCheckpointDrainResponse {
  return {
    ok: summary.blocked || summary.skipped ? false : true,
    kind: "data_connection_source_mirror_checkpoint_drain",
    generatedAt: "2026-06-22T00:00:00.000Z",
    checkpoints: [],
    runs: [],
    results: Array.from({ length: summary.drained }, (_, index) => ({
      checkpointId: `checkpoint-${index}`,
      mirrorId: `mirror-${index}`,
      sourceId: "source-one",
      syncId: "sync-one",
      status: index < summary.completed ? "completed" : "blocked",
      ...(index < summary.completed ? { runId: `run-${index}` } : {}),
      diagnostics: []
    })),
    summary: {
      due: summary.drained,
      drained: summary.drained,
      completed: summary.completed,
      blocked: summary.blocked ?? 0,
      skipped: summary.skipped ?? 0,
      rows: 0
    }
  };
}

function sourceMirrorCheckpointRecord(
  overrides: Partial<DataConnectionSourceMirrorCheckpointRecord> = {}
): DataConnectionSourceMirrorCheckpointRecord {
  return {
    checkpointId: "checkpoint-one",
    mirrorId: "mirror-one",
    sourceId: "source-one",
    sourceName: "Source one",
    sourceInstanceId: "source-one:instance",
    mode: "incremental",
    status: "ready",
    targetDatasetId: "dataset-one",
    checkpoint: "cursor-one",
    createdAt: "2026-06-20T00:00:00.000Z",
    updatedAt: "2026-06-20T00:00:00.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror_checkpoint",
      registryVersion: "test",
      sourceSystem: "test"
    },
    ...overrides
  };
}

function sourceMirrorRegistry(options: {
  syncs?: DataConnectionRegistryResponse["syncs"];
} = {}): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-22T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 0,
      syncs: 1,
      agents: 0,
      webhooks: 0,
      ready: 1,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [],
    sourceInstances: [],
    syncs: options.syncs ?? [{
      id: "sync-source-one",
      sourceId: "source-one",
      name: "Sync source one",
      mode: "incremental",
      status: "ready",
      target: "dataset-one",
      description: "Sync source one",
      schedule: "manual",
      tools: [],
      blockers: [],
      objectRefs: ["dataset-one"]
    }],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: []
      }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "test",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

function syncRunResponse(options: {
  syncId?: string;
  syncName?: string;
} = {}): DataConnectionSyncRunResponse {
  const syncId = options.syncId ?? "sync-source-one";
  const syncName = options.syncName ?? "Sync source one";
  return {
    ok: true,
    kind: "data_connection_sync_run",
    generatedAt: "2026-06-22T00:01:00.000Z",
    root: "test",
    runs: [{
      runId: "run-source-one",
      syncId,
      syncName,
      sourceId: "source-one",
      sourceName: "Source one",
      status: "completed",
      mode: "incremental",
      target: "dataset-one",
      dryRun: false,
      rows: 1,
      startedAt: "2026-06-22T00:01:00.000Z",
      finishedAt: "2026-06-22T00:01:01.000Z",
      detail: "completed",
      blockers: [],
      toolNames: []
    }],
    summary: {
      requested: 1,
      completed: 1,
      blocked: 0,
      queued: 0,
      rows: 1
    }
  };
}

function fixedClock(...isoValues: string[]) {
  let index = 0;
  return {
    now: () => new Date(isoValues[Math.min(index++, isoValues.length - 1)] ?? isoValues[0] ?? "2026-06-22T00:00:00.000Z")
  };
}

function emptyAlertSweep() {
  return {
    generatedAt: "2026-06-22T00:00:00.000Z",
    checkedSources: 0,
    transitionedAlerts: 0,
    deliveredNotifications: 0
  };
}
