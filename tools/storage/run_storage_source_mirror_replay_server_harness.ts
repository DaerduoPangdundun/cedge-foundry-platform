import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { DataConnectionConnectorRequest } from "#shared/data-connection";

import type { PlatformProjectionScheduler } from "../../apps/api/src/core/persistence/platform_projection_scheduler.js";
import { createPlatformProjectionScheduler } from "../../apps/api/src/core/persistence/platform_projection_scheduler.js";
import { createPlatformProjectionWorkerService } from "../../apps/api/src/core/persistence/platform_projection_workers.js";
import { createMemoryPlatformPersistence } from "../../apps/api/src/core/persistence/platform_persistence_memory.test_support.js";
import { composePlatformRuntime } from "../../apps/api/src/core/runtime/platform_runtime_composition.js";
import type { PlatformRuntime } from "../../apps/api/src/core/runtime/platform_runtime_core.js";
import type { PlatformRuntimeServices } from "../../apps/api/src/core/runtime/platform_runtime_services.js";
import {
  startPlatformRuntimeSchedulersIfEnabled,
  stopPlatformRuntimeSchedulers
} from "../../apps/api/src/core/runtime/platform_runtime_scheduler_lifecycle.js";
import { createDataConnectionServiceFromConnectors } from "../../apps/api/src/data_connection/connectors/service.js";
import {
  serviceOptions,
  sourceMirrorRunRecord,
  windchillArtifactAdapter
} from "../../apps/api/src/data_connection/connectors/service.test_support.js";
import { createDataConnectionSourceMirrorProjectionWorker } from "../../apps/api/src/data_connection/sync/source_mirror_worker.js";
import { createPlatformApiRouter } from "../../apps/api/src/http/api_router.js";
import { createApp } from "../../apps/api/src/http/app.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../../apps/api/src/platform/identity/platform_auth.js";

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
const SCHEDULER_INTERVAL_MS = 1000;
const DEFAULT_OUTPUT_DIR = "artifacts/storage-source-mirror-replay-server";

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const calls: DataConnectionConnectorRequest[] = [];
  const dataConnection = createDataConnectionServiceFromConnectors({
    ...serviceOptions(),
    persistence: createMemoryPlatformPersistence(),
    adapters: [windchillArtifactAdapter(calls)]
  });
  const mirrorId = sourceMirrorId();

  await dataConnection.upsertSyncSchedule?.({
    syncId: SYNC_ID,
    intervalMs: 60_000,
    nextRunAt: "2026-06-22T00:05:00.000Z",
    dryRun: false,
    requestedBy: "source-mirror-replay-server-harness"
  }, SCOPE);
  await recordFailedMirrorRun(dataConnection, {
    runId: "windchill-server-harness-replay-failed-initial",
    checkpointBefore: "cursor-server-harness-replay-initial",
    finishedAt: "2026-06-22T00:05:00.000Z"
  });

  const projections = createPlatformProjectionWorkerService([
    createDataConnectionSourceMirrorProjectionWorker({
      workerId: WORKER_ID,
      dataConnection,
      limit: 1,
      scope: SCOPE,
      clock: incrementalClock("2026-06-22T00:06:00.000Z")
    })
  ]);
  const scheduler = createPlatformProjectionScheduler({
    workers: projections,
    intervalMs: SCHEDULER_INTERVAL_MS,
    maxBatchesPerWorker: 1
  });
  const services = {
    projections,
    projectionScheduler: scheduler
  } as unknown as PlatformRuntimeServices;
  const app = await createApp({
    handleApi: createPlatformApiRouter({
      appRoot: process.cwd(),
      runtime: runtimeStub(services),
      presets: [],
      plugins: [],
      pluginDescriptors: [],
      pluginRegistry: { plugins: [], diagnostics: [] } as never,
      auth: authService(authUser("source-mirror-server-harness-admin", [PLATFORM_PERMISSION_PLATFORM_ADMIN]))
    }),
    rateLimit: { maxRequests: 1000, windowMs: 60000 },
    serveStatic: serveNotFound,
    serveMicroportStatic: serveNotFound,
    serveWeichaiStatic: serveNotFound,
  });

  try {
    await app.listen({ port: 0, host: "127.0.0.1" });
    const baseUrl = `http://127.0.0.1:${addressPort(app.server.address() as AddressInfo | string | null)}`;
    const lifecycle = startPlatformRuntimeSchedulersIfEnabled({ services }, {
      projectionConfig: { enabled: true, intervalMs: SCHEDULER_INTERVAL_MS, maxBatchesPerWorker: 1 },
      materializationWorkerConfig: { enabled: false, intervalMs: 1000 },
      agentJobConfig: { enabled: false, intervalMs: 1000, leaseMs: 1000, maxJobsPerTick: 1, maxConcurrency: 1 },
      simulationPendingRecoveryConfig: { enabled: false, intervalMs: 1000 },
      logger: noopLogger()
    });
    assert.equal(lifecycle.projectionStarted, true);
    const liveStartedAt = new Date().toISOString();

    const schedulerAfterStart = await fetchScheduler(baseUrl);
    assert.equal((schedulerAfterStart.body.scheduler as JsonObject).started, true);
    assert.equal((schedulerAfterStart.body.scheduler as JsonObject).ticks, 0);

    const firstReplayStatus = await waitForScheduler(baseUrl, scheduler, () => calls.length >= 1);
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

    assert.equal(calls.length, 1);
    assert.equal(connectorDryRun(calls[0]), false);
    assert.deepEqual(connectorObjectRefs(calls[0]), [TARGET_OBJECT_REF]);
    assert.equal(readyAfterReplay?.summary.ready, 1);
    assert.equal(readyAfterReplay?.summary.replayRequired, 0);
    assert.equal(readyAfterReplay?.checkpoints[0]?.replayFromCheckpoint, undefined);
    assert.equal(readyAfterReplay?.checkpoints[0]?.lastSuccessfulRunId, "windchill-run-live-shape");
    assert.equal(governedDataset?.storage.kernelRead?.status, "ready");
    assert.equal(mirroredRows?.summary.active, 1);

    const firstIdleStatus = await waitForScheduler(baseUrl, scheduler, () => scheduler.status().ticks >= 2);
    assert.equal(calls.length, 1);
    assert.equal(scheduler.status().failures, 0);

    const secondIdleStatus = await waitForScheduler(baseUrl, scheduler, () => scheduler.status().ticks >= 3);
    assert.equal(calls.length, 1);

    const finalIdleStatus = await waitForScheduler(
      baseUrl,
      scheduler,
      () =>
        scheduler.status().ticks >= options.requiredTicks &&
        Date.now() - Date.parse(liveStartedAt) >= options.minLiveDurationMs,
      Math.max(7000, options.minLiveDurationMs + options.requiredTicks * SCHEDULER_INTERVAL_MS + 3000)
    );
    const liveFinishedAt = new Date().toISOString();
    assert.equal(calls.length, 1);
    assert.equal(scheduler.status().failures, 0);

    stopPlatformRuntimeSchedulers({ services });
    assert.equal(scheduler.status().started, false);

    const reportBase = {
      ok: true,
      kind: "storage_source_mirror_replay_server_harness",
      server: {
        route: "/api/v1/runtime/projections/scheduler",
        baseUrl,
        fastifyApp: true,
        routeRegistry: true,
        authenticatedAdminSchedulerStatus: true
      },
      lifecycle,
      liveWindow: {
        startedAt: liveStartedAt,
        finishedAt: liveFinishedAt,
        durationMs: Math.max(0, Date.parse(liveFinishedAt) - Date.parse(liveStartedAt)),
        requiredTicks: options.requiredTicks,
        minLiveDurationMs: options.minLiveDurationMs
      },
      schedulerAfterStart: {
        scheduler: schedulerAfterStart.body.scheduler
      },
      firstReplayTick: {
        scheduler: firstReplayStatus.body.scheduler,
        calls: 1,
        checkpointReady: readyAfterReplay?.summary.ready,
        replayRequired: readyAfterReplay?.summary.replayRequired,
        nextRunAt: readyAfterReplay?.checkpoints[0]?.nextRunAt,
        governedDatasetKernelReadStatus: governedDataset?.storage.kernelRead?.status,
        mirroredRowsActive: mirroredRows?.summary.active
      },
      firstIdleTick: {
        scheduler: firstIdleStatus.body.scheduler,
        calls: 1
      },
      secondIdleTick: {
        scheduler: secondIdleStatus.body.scheduler,
        calls: 1,
        nextRunAt: readyAfterReplay?.checkpoints[0]?.nextRunAt
      },
      finalIdleTick: {
        scheduler: finalIdleStatus.body.scheduler,
        calls: 1,
        nextRunAt: readyAfterReplay?.checkpoints[0]?.nextRunAt
      },
      connector: {
        calls: calls.length,
        dryRun: connectorDryRun(calls[0]),
        objectRefs: connectorObjectRefs(calls[0])
      },
      scheduler: {
        ticks: scheduler.status().ticks,
        failures: scheduler.status().failures,
        startedAfterStop: scheduler.status().started
      }
    };
    const artifacts = await writeHarnessArtifacts(options.outputDir, reportBase);
    console.log(JSON.stringify({
      ...reportBase,
      artifacts
    }, null, 2));
  } finally {
    stopPlatformRuntimeSchedulers({ services });
    await app.close();
  }
}

function parseArgs(args: string[]): { minLiveDurationMs: number; outputDir: string; requiredTicks: number } {
  return {
    minLiveDurationMs: nonNegativeIntegerArg(args, "--min-live-duration-ms", 0),
    requiredTicks: positiveIntegerArg(args, "--required-ticks", 4),
    outputDir: stringArg(args, "--output-dir") ?? process.env.PLATFORM_STORAGE_SOURCE_MIRROR_REPLAY_SERVER_OUTPUT_DIR ?? DEFAULT_OUTPUT_DIR
  };
}

function stringArg(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1]?.trim();
  if (!value) {
    throw new Error(`${name} requires a value`);
  }
  return value;
}

function positiveIntegerArg(args: string[], name: string, fallback: number): number {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

function nonNegativeIntegerArg(args: string[], name: string, fallback: number): number {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return value;
}

async function writeHarnessArtifacts(outputDir: string, reportBase: JsonObject): Promise<JsonObject> {
  await mkdir(outputDir, { recursive: true });
  const generatedAt = new Date().toISOString();
  const reportPath = join(outputDir, `storage-source-mirror-replay-server-${safeTimestamp(generatedAt)}.json`);
  const latestPath = join(outputDir, "server-latest.json");
  const indexPath = join(outputDir, "server-index.jsonl");
  const artifacts = {
    outputDir,
    reportPath,
    latestPath,
    indexPath
  };
  const report = {
    ...reportBase,
    generatedAt,
    artifacts
  };
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(latestPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(indexPath, `${JSON.stringify(indexRow(report))}\n`, { encoding: "utf8", flag: "a" });
  return artifacts;
}

function indexRow(report: JsonObject): JsonObject {
  const scheduler = report.scheduler as JsonObject | undefined;
  const connector = report.connector as JsonObject | undefined;
  const firstReplayTick = report.firstReplayTick as JsonObject | undefined;
  const firstReplayScheduler = firstReplayTick?.scheduler as JsonObject | undefined;
  const artifacts = report.artifacts as JsonObject | undefined;
  const liveWindow = report.liveWindow as JsonObject | undefined;
  return {
    kind: "storage_source_mirror_replay_server_index",
    generatedAt: report.generatedAt,
    reportPath: artifacts?.reportPath,
    ok: report.ok === true,
    durationMs: liveWindow?.durationMs,
    connectorCalls: connector?.calls,
    firstReplayCheckpointReady: firstReplayTick?.checkpointReady,
    firstReplayReplayRequired: firstReplayTick?.replayRequired,
    firstReplaySchedulerTicks: firstReplayScheduler?.ticks,
    schedulerTicks: scheduler?.ticks,
    schedulerFailures: scheduler?.failures
  };
}

function connectorDryRun(request: DataConnectionConnectorRequest | undefined): boolean | undefined {
  return connectorField(request, "dryRun") as boolean | undefined;
}

function connectorObjectRefs(request: DataConnectionConnectorRequest | undefined): unknown {
  return connectorField(request, "objectRefs");
}

function connectorField(request: DataConnectionConnectorRequest | undefined, field: string): unknown {
  if (!request || typeof request !== "object" || !(field in request)) return undefined;
  return (request as Record<string, unknown>)[field];
}

function safeTimestamp(value: string): string {
  return value.replace(/[:.]/g, "-");
}

function runtimeStub(services: PlatformRuntimeServices): PlatformRuntime {
  const composition = composePlatformRuntime({ services });
  return {
    id: "foundry-platform-source-mirror-server-harness",
    title: "Foundry Platform Source Mirror Server Harness",
    services,
    capabilities: composition.capabilities,
    metadata: async () => ({
      ok: true,
      kind: "platform_runtime",
      generatedAt: new Date().toISOString(),
      id: "foundry-platform-source-mirror-server-harness",
      title: { default: "Foundry Platform Source Mirror Server Harness" },
      capabilities: composition.capabilities.list(),
      capabilityDescriptors: composition.capabilityDescriptors,
      businessCapabilities: [],
      preset: {
        id: "foundry-platform-source-mirror-server-harness",
        title: { default: "Foundry Platform Source Mirror Server Harness" }
      },
      shell: {
        workspaceName: { default: "Source mirror harness" },
        searchPlaceholder: { default: "Search" },
        assistName: { default: "Assist" }
      },
      sections: [],
      applications: [],
      homeActions: [],
      scenarioAssets: [],
      assetPacks: []
    }),
    rebuildIndexes: async () => undefined
  } as unknown as PlatformRuntime;
}

async function recordFailedMirrorRun(
  dataConnection: ReturnType<typeof createDataConnectionServiceFromConnectors>,
  options: { runId: string; checkpointBefore: string; finishedAt: string }
): Promise<void> {
  await dataConnection.recordSourceMirrorRun?.(sourceMirrorRunRecord({
    runId: options.runId,
    mirrorId: sourceMirrorId(),
    ...SCOPE,
    sourceId: SOURCE_ID,
    sourceName: "Windchill WRS/OData",
    sourceInstanceId: `${SOURCE_ID}:instance`,
    status: "failed",
    targetDatasetId: TARGET_DATASET_ID,
    targetObjectTypeId: TARGET_OBJECT_REF,
    checkpointBefore: options.checkpointBefore,
    checkpointAfter: undefined,
    errorCode: "windchill.timeout",
    errorMessage: "Windchill server harness replay source timed out.",
    diagnostics: ["Windchill server harness replay source timed out."],
    finishedAt: options.finishedAt,
    provenance: {
      provider: "source_mirror",
      registryVersion: "harness",
      sourceSystem: "windchill"
    }
  }), SCOPE);
}

function sourceMirrorId(): string {
  return [
    "source-mirror",
    SCOPE.projectId,
    SCOPE.resourceType,
    SCOPE.resourceId,
    SOURCE_ID,
    SYNC_ID
  ].join(":");
}

async function fetchScheduler(baseUrl: string): Promise<{ status: number; body: JsonObject }> {
  const response = await fetch(`${baseUrl}/api/v1/runtime/projections/scheduler`, {
    headers: apiHeaders()
  });
  assert.equal(response.status, 200);
  return {
    status: response.status,
    body: await response.json() as JsonObject
  };
}

async function waitForScheduler(
  baseUrl: string,
  scheduler: PlatformProjectionScheduler,
  predicate: () => boolean,
  timeoutMs = 7000
): Promise<{ status: number; body: JsonObject }> {
  const timeoutAt = Date.now() + timeoutMs;
  let lastStatus: { status: number; body: JsonObject } | undefined;
  while (Date.now() < timeoutAt) {
    lastStatus = await fetchScheduler(baseUrl);
    if (predicate()) {
      return lastStatus;
    }
    await sleep(100);
  }
  throw new Error(`Timed out waiting for projection scheduler: ${JSON.stringify({
    lastStatus,
    scheduler: scheduler.status()
  })}`);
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

function authService(user: PlatformAuthUser): PlatformAuthService {
  return {
    authorizeRequest: async () => ({ allowed: true }),
    currentSession: async () => ({
      ok: true,
      authenticated: true,
      user,
      principal: {
        id: user.userId,
        displayName: user.displayName,
        roles: user.roles,
        groups: user.groups,
        permissions: user.permissions,
        source: "verified_session"
      },
      auth: { ok: true }
    })
  } as unknown as PlatformAuthService;
}

function incrementalClock(startIso: string) {
  let offsetSeconds = 0;
  const startMs = Date.parse(startIso);
  return {
    now: () => new Date(startMs + offsetSeconds++ * 1000)
  };
}

function apiHeaders(): Record<string, string> {
  return {
    "x-platform-api-key": "source-mirror-server-harness"
  };
}

function addressPort(address: AddressInfo | string | null): number {
  if (!address || typeof address === "string") {
    throw new Error(`Expected TCP server address, received ${String(address)}`);
  }
  return address.port;
}

async function serveNotFound(_pathname: string, response: ServerResponse): Promise<void> {
  response.statusCode = 404;
  response.end("not found");
}

function noopLogger(): Pick<Console, "log" | "warn"> {
  return {
    log: () => undefined,
    warn: () => undefined
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
