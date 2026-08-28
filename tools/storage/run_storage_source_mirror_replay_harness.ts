import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo, Server } from "node:net";
import type { DataConnectionConnectorRequest } from "#shared/data-connection";
import { createDataConnectionServiceFromConnectors } from "../../apps/api/src/data_connection/connectors/service.js";
import {
  serviceOptions,
  sourceMirrorRunRecord,
  windchillArtifactAdapter
} from "../../apps/api/src/data_connection/connectors/service.test_support.js";
import {
  createDataConnectionSourceMirrorProjectionWorker
} from "../../apps/api/src/data_connection/sync/source_mirror_worker.js";
import {
  createPlatformProjectionScheduler
} from "../../apps/api/src/core/persistence/platform_projection_scheduler.js";
import { createPlatformProjectionWorkerService } from "../../apps/api/src/core/persistence/platform_projection_workers.js";
import { createMemoryPlatformPersistence } from "../../apps/api/src/core/persistence/platform_persistence_memory.test_support.js";
import { routeErrorBody, routeErrorStatus } from "../../apps/api/src/http/route_helpers.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../../apps/api/src/platform/identity/platform_auth.js";
import { handleProjectionRoutes } from "../../apps/api/src/routes/projections.js";

type JsonObject = Record<string, unknown>;

const SCOPE = {
  projectId: "demo-manufacturing-ops",
  resourceId: "windchill-source",
  resourceType: "data-connection-source"
};
const TARGET_DATASET_ID = "ontology/windchill";
const TARGET_OBJECT_REF = "entityset:ProdMgmt/Parts";
const SYNC_ID = "sync-windchill-parts-bom";
const SOURCE_ID = "source-windchill-wrs-core";
const WORKER_ID = "runtime:data-connection-source-mirror-checkpoints";

async function main() {
  const calls: DataConnectionConnectorRequest[] = [];
  const dataConnection = createDataConnectionServiceFromConnectors({
    ...serviceOptions(),
    persistence: createMemoryPlatformPersistence(),
    adapters: [windchillArtifactAdapter(calls)]
  });
  const mirrorId = [
    "source-mirror",
    SCOPE.projectId,
    SCOPE.resourceType,
    SCOPE.resourceId,
    SOURCE_ID,
    SYNC_ID
  ].join(":");

  await dataConnection.upsertSyncSchedule?.({
    syncId: SYNC_ID,
    intervalMs: 60_000,
    nextRunAt: "2026-06-22T00:05:00.000Z",
    dryRun: false,
    requestedBy: "source-mirror-replay-harness"
  }, SCOPE);
  await dataConnection.recordSourceMirrorRun?.(sourceMirrorRunRecord({
    runId: "windchill-harness-replay-failed",
    mirrorId,
    ...SCOPE,
    sourceId: SOURCE_ID,
    sourceName: "Windchill WRS/OData",
    sourceInstanceId: `${SOURCE_ID}:instance`,
    status: "failed",
    targetDatasetId: TARGET_DATASET_ID,
    targetObjectTypeId: TARGET_OBJECT_REF,
    checkpointBefore: "cursor-harness-replay",
    checkpointAfter: undefined,
    errorCode: "windchill.timeout",
    errorMessage: "Windchill harness replay source timed out.",
    diagnostics: ["Windchill harness replay source timed out."],
    finishedAt: "2026-06-22T00:05:00.000Z",
    provenance: {
      provider: "source_mirror",
      registryVersion: "harness",
      sourceSystem: "windchill"
    }
  }), SCOPE);

  const projections = createPlatformProjectionWorkerService([
    createDataConnectionSourceMirrorProjectionWorker({
      workerId: WORKER_ID,
      dataConnection,
      limit: 1,
      scope: SCOPE,
      clock: fixedClock("2026-06-22T00:06:00.000Z", "2026-06-22T00:06:01.000Z")
    })
  ]);
  const scheduler = createPlatformProjectionScheduler({
    workers: projections,
    maxBatchesPerWorker: 1
  });

  await withProjectionRuntimeApi(projections, scheduler, async ({ request }) => {
    const firstRun = await request("/api/v1/runtime/projections/scheduler/run", { method: "POST", body: {} });
    const firstResult = firstRun.body.result as JsonObject;
    const firstDrain = firstResult.drain as JsonObject;
    const firstSummary = firstDrain.summary as JsonObject;
    const readyAfterReplay = await dataConnection.listSourceMirrorCheckpoints?.(10, SCOPE);
    const governedDataset = await dataConnection.queryGovernedDataset?.(10, {
      ...SCOPE,
      targetDatasetId: TARGET_DATASET_ID,
      staleAfterSeconds: 90 * 24 * 60 * 60
    });
    const mirroredRows = await dataConnection.listMirroredDatasetRows?.(10, {
      ...SCOPE,
      targetDatasetId: TARGET_DATASET_ID
    });

    assert.equal(firstRun.status, 200);
    assert.equal(firstRun.body.kind, "platform_projection_scheduler_run");
    assert.equal(firstResult.status, "completed");
    assert.deepEqual([
      firstSummary.workers,
      firstSummary.completed,
      firstSummary.transactions
    ], [1, 1, 1]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.dryRun, false);
    assert.deepEqual(calls[0]?.objectRefs, [TARGET_OBJECT_REF]);
    assert.equal(readyAfterReplay?.summary.ready, 1);
    assert.equal(readyAfterReplay?.summary.replayRequired, 0);
    assert.equal(readyAfterReplay?.checkpoints[0]?.replayFromCheckpoint, undefined);
    assert.equal(readyAfterReplay?.checkpoints[0]?.lastSuccessfulRunId, "windchill-run-live-shape");
    assert.equal(readyAfterReplay?.checkpoints[0]?.nextRunAt, "2026-06-22T00:07:00.000Z");
    assert.equal(governedDataset?.storage.kernelRead?.status, "ready");
    assert.equal(mirroredRows?.summary.active, 1);

    const secondRun = await request("/api/v1/runtime/projections/scheduler/run", { method: "POST", body: {} });
    const secondResult = secondRun.body.result as JsonObject;
    const secondDrain = secondResult.drain as JsonObject;
    const secondSummary = secondDrain.summary as JsonObject;
    const steady = await dataConnection.listSourceMirrorCheckpoints?.(10, SCOPE);

    assert.equal(secondRun.status, 200);
    assert.equal(secondResult.status, "completed");
    assert.deepEqual([
      secondSummary.workers,
      secondSummary.completed,
      secondSummary.empty,
      secondSummary.transactions
    ], [1, 0, 1, 0]);
    assert.equal(calls.length, 1);
    assert.equal(steady?.summary.ready, 1);
    assert.equal(steady?.summary.replayRequired, 0);
    assert.equal(steady?.checkpoints[0]?.nextRunAt, "2026-06-22T00:07:00.000Z");

    console.log(JSON.stringify({
      ok: true,
      kind: "storage_source_mirror_replay_harness",
      scope: SCOPE,
      scheduler: {
        firstRun: {
          status: firstRun.status,
          completed: firstSummary.completed,
          transactions: firstSummary.transactions
        },
        secondRun: {
          status: secondRun.status,
          completed: secondSummary.completed,
          empty: secondSummary.empty,
          transactions: secondSummary.transactions
        }
      },
      connector: {
        calls: calls.length,
        dryRun: calls[0]?.dryRun,
        objectRefs: calls[0]?.objectRefs
      },
      checkpoint: {
        ready: steady?.summary.ready,
        replayRequired: steady?.summary.replayRequired,
        lastSuccessfulRunId: steady?.checkpoints[0]?.lastSuccessfulRunId,
        nextRunAt: steady?.checkpoints[0]?.nextRunAt
      },
      readback: {
        governedDatasetKernelReadStatus: governedDataset?.storage.kernelRead?.status,
        governedDatasetRecommendedAction: governedDataset?.storage.kernelRead?.recommendedAction,
        mirroredRowsActive: mirroredRows?.summary.active
      }
    }, null, 2));
  });
}

async function withProjectionRuntimeApi(
  projections: Parameters<typeof handleProjectionRoutes>[3]["projections"],
  scheduler: Parameters<typeof handleProjectionRoutes>[3]["scheduler"],
  task: (context: {
    request: (path: string, options?: { method?: string; body?: unknown }) => Promise<{ status: number; body: JsonObject }>;
  }) => Promise<void>
): Promise<void> {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleProjectionRoutes(request, response, new URL(request.url ?? "/", "http://127.0.0.1"), {
        projections,
        scheduler,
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
    await task({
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

function authUser(userId: string, permissions: string[]): PlatformAuthUser {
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

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
