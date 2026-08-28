import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo, Server } from "node:net";
import { describe, it } from "node:test";
import type { DataConnectionConnectorRequest } from "#shared/data-connection";
import { OFFICIAL_DEMO_PROJECT_ID } from "#shared/projects";
import { createPlatformProjectionWorkerService } from "../core/persistence/platform_projection_workers.js";
import {
  createPlatformProjectionScheduler,
  type PlatformProjectionSchedulerTimer
} from "../core/persistence/platform_projection_scheduler.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import { withMemoryDataConnectionMirrorGenerations } from "../data_connection/storage/data_connection_mirror_generation_memory.test_support.js";
import { routeErrorBody, routeErrorStatus } from "../http/route_helpers.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import { createDataConnectionServiceFromConnectors } from "../data_connection/connectors/service.js";
import { serviceOptions, sourceMirrorRunRecord, windchillArtifactAdapter, windchillPartArtifact } from "../data_connection/connectors/service.test_support.js";
import {
  createDataConnectionSourceMirrorProjectionWorker
} from "../data_connection/sync/source_mirror_worker.js";
import { handleProjectionRoutes } from "./projections.js";
import { dataConnectionMirrorOutputResourceId } from "../data_connection/sync/materialization_identity.js";
import { ontologyProjectDatasetDataSourceId } from "../ontology/registry/platform_ontology_dataset_sources.js";

type JsonObject = Record<string, unknown>;

describe("projection runtime evidence routes", () => {
  it("drains the source mirror replay worker through the runtime projection route", async () => {
    const { calls, dataConnection, projections } = await sourceMirrorReplayRuntime("route");

    await withProjectionApi(projections, async ({ request }) => {
      const response = await request("/api/runtime/projections/drain", {
        method: "POST",
        body: { maxBatchesPerWorker: 1 }
      });
      const summary = response.body.summary as JsonObject;
      const workers = response.body.workers as JsonObject[];
      const ready = await dataConnection.listSourceMirrorCheckpoints?.(10, {
        projectId: OFFICIAL_DEMO_PROJECT_ID,
        resourceId: "windchill-source",
        resourceType: "data-connection-source"
      });
      const governedDataset = await replayedGovernedDataset(dataConnection);

      assert.equal(response.status, 200);
      assert.equal(response.body.ok, true);
      assert.deepEqual([
        summary.workers,
        summary.completed,
        summary.transactions
      ], [1, 1, 1]);
      assert.equal(workers[0]?.workerId, "runtime:data-connection-source-mirror-checkpoints");
      assert.equal(workers[0]?.status, "completed");
      assert.equal((calls[0] as { dryRun?: boolean } | undefined)?.dryRun, false);
      assert.deepEqual((calls[0] as { objectRefs?: string[] } | undefined)?.objectRefs, ["entityset:ProdMgmt/Parts"]);
      assert.equal(ready?.summary.ready, 1);
      assert.equal(ready?.summary.replayRequired, 0);
      assert.equal(ready?.items[0]?.lastSuccessfulRunId, "windchill-run-live-shape");
      assert.equal(governedDataset?.storage.kernelRead?.status, "ready");
    });
  });

  it("runs the source mirror replay worker through the runtime projection scheduler route", async () => {
    const { calls, dataConnection, projections } = await sourceMirrorReplayRuntime("scheduler");
    const scheduler = createPlatformProjectionScheduler({
      workers: projections,
      maxBatchesPerWorker: 1
    });

    await withProjectionApi(projections, async ({ request }) => {
      const response = await request("/api/runtime/projections/scheduler/run", {
        method: "POST",
        body: {}
      });
      const result = response.body.result as JsonObject;
      const drain = result.drain as JsonObject;
      const summary = drain.summary as JsonObject;
      const ready = await dataConnection.listSourceMirrorCheckpoints?.(10, {
        projectId: OFFICIAL_DEMO_PROJECT_ID,
        resourceId: "windchill-source",
        resourceType: "data-connection-source"
      });
      const governedDataset = await replayedGovernedDataset(dataConnection);

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_projection_scheduler_run");
      assert.equal(result.status, "completed");
      assert.deepEqual([
        summary.workers,
        summary.completed,
        summary.transactions
      ], [1, 1, 1]);
      assert.equal((calls[0] as { dryRun?: boolean } | undefined)?.dryRun, false);
      assert.equal(ready?.summary.ready, 1);
      assert.equal(ready?.summary.replayRequired, 0);
      assert.equal(ready?.items[0]?.lastSuccessfulRunId, "windchill-run-live-shape");
      assert.equal(governedDataset?.storage.kernelRead?.status, "ready");
    }, scheduler);
  });

  it("replays source mirror checkpoints from a started projection scheduler timer tick", async () => {
    const timers: FakeTimer[] = [];
    const { calls, dataConnection, projections } = await sourceMirrorReplayRuntime("timer");
    const scheduler = createPlatformProjectionScheduler({
      workers: projections,
      intervalMs: 2500,
      maxBatchesPerWorker: 1,
      setTimer: (callback, ms) => {
        const timer: FakeTimer = { callback, ms, unrefCalls: 0 };
        timers.push(timer);
        return timer;
      }
    });

    scheduler.start();
    assert.equal(timers.length, 1);
    timers[0]?.callback();
    await waitForReplayReady(dataConnection);
    const ready = await dataConnection.listSourceMirrorCheckpoints?.(10, {
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      resourceId: "windchill-source",
      resourceType: "data-connection-source"
    });
    const governedDataset = await replayedGovernedDataset(dataConnection);

    assert.equal(scheduler.status().ticks, 1);
    assert.equal(scheduler.status().failures, 0);
    assert.equal(timers.length, 2);
    assert.equal((calls[0] as { dryRun?: boolean } | undefined)?.dryRun, false);
    assert.equal(ready?.summary.ready, 1);
    assert.equal(ready?.summary.replayRequired, 0);
    assert.equal(ready?.items[0]?.lastSuccessfulRunId, "windchill-run-live-shape");
    assert.equal(governedDataset?.storage.kernelRead?.status, "ready");

    timers[1]?.callback();
    await waitForSchedulerTick(scheduler, 2);
    await waitForTimerCount(timers, 3);
    const steady = await dataConnection.listSourceMirrorCheckpoints?.(10, {
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      resourceId: "windchill-source",
      resourceType: "data-connection-source"
    });

    assert.equal(scheduler.status().ticks, 2);
    assert.equal(scheduler.status().failures, 0);
    assert.equal(timers.length, 3);
    assert.equal(calls.length, 1);
    assert.equal(steady?.summary.ready, 1);
    assert.equal(steady?.summary.replayRequired, 0);
    assert.equal(steady?.items[0]?.nextRunAt, "2026-06-22T00:07:00.000Z");
    scheduler.stop();
  });
});

interface FakeTimer extends PlatformProjectionSchedulerTimer {
  callback: () => void;
  ms: number;
  unrefCalls: number;
}

async function sourceMirrorReplayRuntime(label: string) {
  const calls: DataConnectionConnectorRequest[] = [];
  const dataConnection = createDataConnectionServiceFromConnectors({
    ...serviceOptions(),
    persistence: withMemoryDataConnectionMirrorGenerations(createMemoryPlatformPersistence()),
    adapters: [windchillArtifactAdapter(calls, [{
      ...windchillPartArtifact(),
      rowCount: 1,
      truncated: false
    }], {
      policyId: "policy:windchill-engineering",
      markings: ["windchill:source-acl-parity-reviewed"],
      read: { actors: [], groups: ["windchill-engineers"] }
    })]
  });
  const mirrorId = [
    "source-mirror",
    OFFICIAL_DEMO_PROJECT_ID,
    "data-connection-source",
    "windchill-source",
    "source-windchill-wrs-core",
    "sync-windchill-parts-bom"
  ].join(":");
  await dataConnection.upsertSyncSchedule?.({
    syncId: "sync-windchill-parts-bom",
    intervalMs: 60_000,
    nextRunAt: "2026-06-22T00:05:00.000Z",
    dryRun: false,
    requestedBy: "source-mirror-replay-fixture"
  }, {
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId: "windchill-source",
    resourceType: "data-connection-source"
  });
  await dataConnection.recordSourceMirrorRun?.(sourceMirrorRunRecord({
    runId: `windchill-${label}-replay-failed`,
    mirrorId,
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId: "windchill-source",
    resourceType: "data-connection-source",
    sourceId: "source-windchill-wrs-core",
    sourceName: "Windchill WRS/OData",
    sourceInstanceId: "source-windchill-wrs-core:instance",
    mode: "snapshot",
    status: "failed",
    targetDatasetId: "ontology/windchill",
    targetObjectTypeId: "entityset:ProdMgmt/Parts",
    checkpointBefore: `cursor-${label}-replay`,
    checkpointAfter: undefined,
    errorCode: "windchill.timeout",
    errorMessage: `Windchill ${label} replay source timed out.`,
    diagnostics: [`Windchill ${label} replay source timed out.`],
    finishedAt: "2026-06-22T00:05:00.000Z",
    provenance: {
      provider: "source_mirror",
      registryVersion: "test",
      sourceSystem: "windchill"
    }
  }), {
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId: "windchill-source",
    resourceType: "data-connection-source"
  });
  const projections = createPlatformProjectionWorkerService([
    createDataConnectionSourceMirrorProjectionWorker({
      workerId: "runtime:data-connection-source-mirror-checkpoints",
      dataConnection,
      limit: 1,
      scope: {
        projectId: OFFICIAL_DEMO_PROJECT_ID,
        resourceId: "windchill-source",
        resourceType: "data-connection-source"
      },
      clock: fixedClock("2026-06-22T00:06:00.000Z", "2026-06-22T00:06:01.000Z")
    })
  ]);
  return { calls, dataConnection, projections };
}

async function replayedGovernedDataset(
  dataConnection: ReturnType<typeof createDataConnectionServiceFromConnectors>
) {
  const resourceId = dataConnectionMirrorOutputResourceId({
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    sourceId: "source-windchill-wrs-core",
    syncId: "sync-windchill-parts-bom"
  });
  assert.ok(resourceId);
  return dataConnection.queryGovernedDataset?.(10, {
    projectId: OFFICIAL_DEMO_PROJECT_ID,
    resourceId,
    resourceType: "dataset",
    targetDatasetId: ontologyProjectDatasetDataSourceId(OFFICIAL_DEMO_PROJECT_ID, resourceId),
    staleAfterSeconds: 90 * 24 * 60 * 60
  });
}

async function waitForReplayReady(
  dataConnection: ReturnType<typeof createDataConnectionServiceFromConnectors>
): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const checkpoints = await dataConnection.listSourceMirrorCheckpoints?.(10, {
      projectId: OFFICIAL_DEMO_PROJECT_ID,
      resourceId: "windchill-source",
      resourceType: "data-connection-source"
    });
    if (checkpoints?.items[0]?.status === "ready") return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("source mirror replay did not become ready");
}

async function withProjectionApi(
  projections: Parameters<typeof handleProjectionRoutes>[3]["projections"],
  run: (context: {
    request: (path: string, options?: { method?: string; body?: unknown }) => Promise<{ status: number; body: JsonObject }>;
  }) => Promise<void>,
  scheduler?: Parameters<typeof handleProjectionRoutes>[3]["scheduler"]
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleProjectionRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"), {
        projections,
        ...(scheduler ? { scheduler } : {}),
        auth: authService(authUser("admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]))
      });
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(routeErrorStatus(error), { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(routeErrorBody(error)));
    });
  });
  await listen(server);
  try {
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
          body: options.body === undefined ? undefined : JSON.stringify(options.body)
        });
        return { status: response.status, body: await response.json() as JsonObject };
      }
    });
  } finally {
    await close(server);
  }
}

function authUser(userId: string, permissions: string[] = []): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: userId,
    status: "active",
    roles: [],
    groups: [],
    permissions,
    createdAt: "2026-06-06T00:00:00.000Z",
    updatedAt: "2026-06-06T00:00:00.000Z"
  };
}

function authService(user?: PlatformAuthUser): PlatformAuthService {
  return {
    currentSession: async () => ({
      ok: true,
      authenticated: Boolean(user),
      user,
      session: user ? {
        organizationId: user.organizationId ?? "platform",
        spaceId: user.defaultSpaceId ?? "platform-default",
        assurance: "multi_factor"
      } : undefined,
      principal: user ? {
        id: user.userId,
        displayName: user.displayName,
        roles: user.roles,
        groups: user.groups,
        permissions: user.permissions,
        source: "verified_session"
      } : undefined
    })
  } as unknown as PlatformAuthService;
}

function fixedClock(...isoValues: string[]) {
  let index = 0;
  return {
    now: () => new Date(isoValues[Math.min(index++, isoValues.length - 1)] ?? isoValues[0] ?? "2026-06-22T00:00:00.000Z")
  };
}

function nextTick(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

async function waitForSchedulerTick(
  scheduler: ReturnType<typeof createPlatformProjectionScheduler>,
  expectedTicks: number
): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (scheduler.status().ticks >= expectedTicks) return;
    await nextTick();
  }
  throw new Error(`projection scheduler did not reach tick ${expectedTicks}`);
}

async function waitForTimerCount(timers: FakeTimer[], expected: number): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (timers.length >= expected) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`projection scheduler did not schedule timer ${expected}`);
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
