import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { PlatformAuthSessionResponse } from "../../apps/api/src/platform/identity/platform_auth.js";
import type { PlatformMaterializationJobRecord } from "../../apps/api/src/core/persistence/platform_materialization_persistence.js";
import type { PlatformRuntime } from "../../apps/api/src/core/runtime/platform_runtime_core.js";
import type { PlatformRuntimeServices } from "../../apps/api/src/core/runtime/platform_runtime_services.js";
import { composePlatformRuntime } from "../../apps/api/src/core/runtime/platform_runtime_composition.js";
import {
  PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS_ENV_FLAG
} from "../../apps/api/src/core/runtime/runtime_env.js";
import {
  startPlatformRuntimeSchedulersIfEnabled,
  stopPlatformRuntimeSchedulers
} from "../../apps/api/src/core/runtime/platform_runtime_scheduler_lifecycle.js";
import type { PlatformAuthService } from "../../apps/api/src/platform/identity/platform_auth.js";
import { createPlatformApiRouter } from "../../apps/api/src/http/api_router.js";
import { createApp } from "../../apps/api/src/http/app.js";
import {
  PLATFORM_PERSISTENCE_MODE_ENV,
  createPlatformCoreRuntimeServices
} from "../../apps/api/src/presets/core/platform_core_runtime_services.js";

const NAMESPACE = "foundry-platform";
const SCHEDULER_INTERVAL_MS = 1000;
const DEFAULT_MIN_LIVE_WINDOW_MS = SCHEDULER_INTERVAL_MS * 3;
const DEFAULT_REQUIRED_TICKS = 4;

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const originalPersistenceMode = process.env[PLATFORM_PERSISTENCE_MODE_ENV];
  const originalMaterializationSchedulerInterval =
    process.env[PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS_ENV_FLAG];
  const appRoot = await mkdtemp(join(tmpdir(), "foundry-storage-materialization-server-"));
  let app: Awaited<ReturnType<typeof createApp>> | undefined;
  let services: PlatformRuntimeServices | undefined;

  try {
    process.env[PLATFORM_PERSISTENCE_MODE_ENV] = "memory";
    process.env[PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS_ENV_FLAG] = String(SCHEDULER_INTERVAL_MS);

    services = createPlatformCoreRuntimeServices(appRoot, {
      runtimeId: NAMESPACE,
      sourceConnector: "none",
      sourceSystem: "local-platform",
      presetEnvHint: "PLATFORM_PERSISTENCE_MODE=memory",
      logicVersion: "storage-materialization-scheduler-server-harness-logic-v1",
      enableFoundryCoreServices: true
    });
    const scheduler = services.materializationWorkerScheduler;
    assert.ok(scheduler, "core runtime services should expose materializationWorkerScheduler");
    assert.equal(scheduler.status().intervalMs, SCHEDULER_INTERVAL_MS);

    const runtime = runtimeStub(services);
    const handleApi = createPlatformApiRouter({
      appRoot,
      runtime,
      presets: [],
      plugins: [],
      pluginDescriptors: [],
      pluginRegistry: { plugins: [], diagnostics: [] } as never,
      auth: authService("storage-server-harness-admin")
    });
    app = await createApp({
      handleApi,
      rateLimit: { maxRequests: 1000, windowMs: 60000 },
      serveStatic: serveNotFound,
      serveMicroportStatic: serveNotFound,
      serveWeichaiStatic: serveNotFound,
      });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const baseUrl = `http://127.0.0.1:${addressPort(app.server.address())}`;

    const initialJob = materializationJob("initial");
    await services.persistence?.materializations?.upsertMaterializationJob(NAMESPACE, initialJob);
    const liveStartedAtMs = Date.now();
    const liveStartedAt = new Date(liveStartedAtMs).toISOString();
    const lifecycle = startPlatformRuntimeSchedulersIfEnabled({ services }, {
      projectionConfig: { enabled: false, intervalMs: 1000, maxBatchesPerWorker: 1 },
      materializationWorkerConfig: { enabled: true, intervalMs: SCHEDULER_INTERVAL_MS },
      agentJobConfig: { enabled: false, intervalMs: 1000, leaseMs: 1000, maxJobsPerTick: 1, maxConcurrency: 1 },
      simulationPendingRecoveryConfig: { enabled: false, intervalMs: 1000 },
      logger: noopLogger()
    });
    assert.equal(lifecycle.materializationWorkerStarted, true);

    const summaryAfterStart = await fetchSummary(baseUrl);
    assert.equal(summaryAfterStart.schedulerStatus?.materializationWorker?.started, true);
    assert.equal(summaryAfterStart.schedulerStatus?.materializationWorker?.intervalMs, SCHEDULER_INTERVAL_MS);

    const summaryAfterCompletedTick = await waitForSummary(baseUrl, (summary) =>
      (summary.schedulerStatus?.materializationWorker?.completedTicks ?? 0) >= 1
    );
    assert.equal(summaryAfterCompletedTick.schedulerStatus?.materializationWorker?.failedTicks, 0);

    const jobsAfterFirstTick = await services.persistence?.materializations?.listMaterializationJobs(NAMESPACE, {
      kind: "project_resource_blob_cleanup"
    });
    const completedInitialJob = jobsAfterFirstTick?.find((job) => job.jobId === initialJob.jobId);
    assert.equal(completedInitialJob?.status, "succeeded");
    assert.equal(completedInitialJob?.diagnostics?.includes("deletedBlobs=0"), true);

    const summaryAfterEmptyTick = await waitForSummary(baseUrl, (summary) =>
      (summary.schedulerStatus?.materializationWorker?.emptyTicks ?? 0) >= 1
    );
    assert.equal(summaryAfterEmptyTick.schedulerStatus?.materializationWorker?.failedTicks, 0);
    assert.equal(summaryAfterEmptyTick.schedulerStatus?.materializationWorker?.lastWorkerStatus, "empty");

    const runtimeRequeuedCompletedTicks = [];
    for (let index = 0; index < options.runtimeRequeueCount; index += 1) {
      const runtimeQueuedJob = materializationJob(`runtime-requeued-${index + 1}`);
      await services.persistence?.materializations?.upsertMaterializationJob(NAMESPACE, runtimeQueuedJob);
      const expectedCompletedTicks = 2 + index;
      const summaryAfterRuntimeCompletedTick = await waitForSummary(baseUrl, (summary) =>
        (summary.schedulerStatus?.materializationWorker?.completedTicks ?? 0) >= expectedCompletedTicks
      );
      assert.equal(summaryAfterRuntimeCompletedTick.schedulerStatus?.materializationWorker?.failedTicks, 0);
      assert.equal(summaryAfterRuntimeCompletedTick.schedulerStatus?.materializationWorker?.lastWorkerStatus, "completed");
      const jobsAfterRuntimeTick = await services.persistence?.materializations?.listMaterializationJobs(NAMESPACE, {
        kind: "project_resource_blob_cleanup"
      });
      const completedRuntimeQueuedJob = jobsAfterRuntimeTick?.find((job) => job.jobId === runtimeQueuedJob.jobId);
      assert.equal(completedRuntimeQueuedJob?.status, "succeeded");
      assert.equal(completedRuntimeQueuedJob?.diagnostics?.includes("remainingBlobs=0"), true);
      runtimeRequeuedCompletedTicks.push({
        materializationWorker: summaryAfterRuntimeCompletedTick.schedulerStatus?.materializationWorker,
        jobId: runtimeQueuedJob.jobId,
        jobStatus: completedRuntimeQueuedJob?.status,
        diagnostics: completedRuntimeQueuedJob?.diagnostics
      });
    }

    const finalWaitTimeoutMs = Math.max(
      options.minLiveDurationMs + SCHEDULER_INTERVAL_MS * 3,
      options.requiredTicks * SCHEDULER_INTERVAL_MS + 3000
    );
    const summaryAfterFinalIdleTick = await waitForSummary(baseUrl, (summary) =>
      (summary.schedulerStatus?.materializationWorker?.emptyTicks ?? 0) >= 2 &&
      (summary.schedulerStatus?.materializationWorker?.completedTicks ?? 0) >= options.runtimeRequeueCount + 1 &&
      (summary.schedulerStatus?.materializationWorker?.ticks ?? 0) >= options.requiredTicks &&
      Date.now() - liveStartedAtMs >= options.minLiveDurationMs,
    finalWaitTimeoutMs);
    assert.equal(summaryAfterFinalIdleTick.schedulerStatus?.materializationWorker?.failedTicks, 0);
    assert.equal(summaryAfterFinalIdleTick.schedulerStatus?.materializationWorker?.lastWorkerStatus, "empty");
    const liveFinishedAtMs = Date.now();
    const liveFinishedAt = new Date(liveFinishedAtMs).toISOString();
    const liveDurationMs = liveFinishedAtMs - liveStartedAtMs;
    assert.ok(
      liveDurationMs >= options.minLiveDurationMs,
      `expected live scheduler window >= ${options.minLiveDurationMs}ms, received ${liveDurationMs}ms`
    );
    assert.ok((summaryAfterFinalIdleTick.schedulerStatus?.materializationWorker?.ticks ?? 0) >= options.requiredTicks);

    stopPlatformRuntimeSchedulers({ services });
    assert.equal(scheduler.status().started, false);

    const report = {
      ok: true,
      kind: "storage_materialization_scheduler_server_harness",
      server: {
        route: "/api/v1/summary",
        baseUrl,
        fastifyApp: true,
        routeRegistry: true,
        authenticatedSummary: true
      },
      lifecycle,
      runtime: {
        namespace: NAMESPACE,
        persistenceBackend: services.persistence?.status().backend,
        schedulerFromCoreServices: true
      },
      liveWindow: {
        startedAt: liveStartedAt,
        finishedAt: liveFinishedAt,
        durationMs: liveDurationMs,
        minDurationMs: options.minLiveDurationMs,
        intervalMs: SCHEDULER_INTERVAL_MS,
        requiredTicks: options.requiredTicks,
        runtimeRequeueCount: options.runtimeRequeueCount
      },
      summaryAfterStart: {
        materializationWorker: summaryAfterStart.schedulerStatus?.materializationWorker
      },
      completedTick: {
        materializationWorker: summaryAfterCompletedTick.schedulerStatus?.materializationWorker,
        jobId: initialJob.jobId,
        jobStatus: completedInitialJob?.status,
        diagnostics: completedInitialJob?.diagnostics
      },
      emptyTick: {
        materializationWorker: summaryAfterEmptyTick.schedulerStatus?.materializationWorker
      },
      runtimeRequeuedCompletedTick: runtimeRequeuedCompletedTicks[0],
      runtimeRequeuedCompletedTicks,
      finalIdleTick: {
        materializationWorker: summaryAfterFinalIdleTick.schedulerStatus?.materializationWorker
      },
      scheduler: {
        ticks: scheduler.status().ticks,
        skippedTicks: scheduler.status().skippedTicks,
        completedTicks: scheduler.status().completedTicks,
        emptyTicks: scheduler.status().emptyTicks,
        failedTicks: scheduler.status().failedTicks,
        lastWorkerStatus: scheduler.status().lastWorkerStatus,
        startedAfterStop: scheduler.status().started
      }
    };
    const artifacts = options.outputDir
      ? await writeHarnessArtifacts(options.outputDir, report)
      : undefined;
    console.log(JSON.stringify({
      ...report,
      ...(artifacts ? { artifacts } : {})
    }, null, 2));
  } finally {
    if (services) {
      stopPlatformRuntimeSchedulers({ services });
    }
    if (app) {
      await app.close();
    }
    restoreEnv(PLATFORM_PERSISTENCE_MODE_ENV, originalPersistenceMode);
    restoreEnv(PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS_ENV_FLAG, originalMaterializationSchedulerInterval);
    await rm(appRoot, { recursive: true, force: true });
  }
}

function runtimeStub(services: PlatformRuntimeServices): PlatformRuntime {
  const composition = composePlatformRuntime({ services });
  return {
    id: NAMESPACE,
    title: "Foundry Platform Storage Server Harness",
    services,
    capabilities: composition.capabilities,
    metadata: async () => ({
      ok: true,
      kind: "platform_runtime",
      generatedAt: new Date().toISOString(),
      id: NAMESPACE,
      title: { default: "Foundry Platform Storage Server Harness" },
      capabilities: composition.capabilities.list(),
      capabilityDescriptors: composition.capabilityDescriptors,
      businessCapabilities: [],
      preset: { id: NAMESPACE, title: { default: "Foundry Platform Storage Server Harness" } },
      shell: {
        workspaceName: { default: "Storage harness" },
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

function authService(userId: string): PlatformAuthService {
  const session: PlatformAuthSessionResponse = {
    ok: true,
    authenticated: true,
    user: {
      userId,
      username: userId,
      displayName: userId,
      status: "active",
      roles: [],
      groups: [],
      permissions: [],
      createdAt: "2026-06-27T00:00:00.000Z",
      updatedAt: "2026-06-27T00:00:00.000Z"
    },
    principal: {
      id: userId,
      displayName: userId,
      roles: [],
      groups: [],
      permissions: [],
      source: "verified_session"
    },
    auth: { ok: true },
    session: {
      sessionId: "session-storage-server-harness",
      userId,
      status: "active",
      createdAt: "2026-06-27T00:00:00.000Z",
      expiresAt: "2026-06-28T00:00:00.000Z",
      organizationId: "platform",
      spaceId: "platform-default"
    }
  };
  return {
    authorizeRequest: async () => ({ allowed: true }),
    currentSession: async () => session
  } as unknown as PlatformAuthService;
}

function materializationJob(suffix: string): PlatformMaterializationJobRecord {
  const now = "2026-06-27T03:00:00.000Z";
  const projectId = `project-materialization-server-harness-${suffix}`;
  const resourceId = `resource-materialization-server-harness-${suffix}`;
  return {
    jobId: `storage-materialization-server-project-resource-blob-cleanup-${suffix}`,
    materializationId: `project-resource-files:project:${projectId}:resource:${resourceId}:blob-cleanup`,
    kind: "project_resource_blob_cleanup",
    status: "queued",
    target: {
      kind: "project_resource",
      stream: "project-resource-files",
      projectId,
      resourceId
    },
    trigger: "scheduled",
    requestedAt: now,
    queuedAt: now,
    updatedAt: now,
    priority: 0,
    createdBy: "storage-materialization-server-harness",
    output: {
      kind: "project_resource",
      projectId,
      resourceId
    },
    progress: {
      phase: "queued"
    },
    diagnostics: []
  };
}

async function fetchSummary(baseUrl: string): Promise<SummaryResponse> {
  const response = await fetch(`${baseUrl}/api/v1/summary`);
  assert.equal(response.status, 200);
  return await response.json() as SummaryResponse;
}

async function waitForSummary(
  baseUrl: string,
  predicate: (summary: SummaryResponse) => boolean,
  timeoutMs = 6000
): Promise<SummaryResponse> {
  const timeoutAt = Date.now() + timeoutMs;
  let lastSummary: SummaryResponse | undefined;
  while (Date.now() < timeoutAt) {
    lastSummary = await fetchSummary(baseUrl);
    if (predicate(lastSummary)) {
      return lastSummary;
    }
    await sleep(100);
  }
  throw new Error(`Timed out waiting for scheduler summary: ${JSON.stringify(lastSummary)}`);
}

function addressPort(address: string | null | { port: number }): number {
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

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseArgs(args: string[]): {
  minLiveDurationMs: number;
  outputDir?: string;
  requiredTicks: number;
  runtimeRequeueCount: number;
} {
  const runtimeRequeueCount = nonNegativeIntegerArg(
    args,
    "--runtime-requeue-count",
    nonNegativeIntegerEnv("PLATFORM_STORAGE_MATERIALIZATION_SCHEDULER_RUNTIME_REQUEUE_COUNT", 1)
  );
  const minLiveDurationMs = positiveIntegerArg(
    args,
    "--min-live-duration-ms",
    positiveIntegerEnv("PLATFORM_STORAGE_MATERIALIZATION_SCHEDULER_MIN_LIVE_DURATION_MS", DEFAULT_MIN_LIVE_WINDOW_MS)
  );
  const requiredTicks = positiveIntegerArg(
    args,
    "--required-ticks",
    positiveIntegerEnv("PLATFORM_STORAGE_MATERIALIZATION_SCHEDULER_REQUIRED_TICKS", DEFAULT_REQUIRED_TICKS)
  );
  return {
    minLiveDurationMs,
    outputDir: stringArg(args, "--output-dir", process.env.PLATFORM_STORAGE_MATERIALIZATION_SCHEDULER_OUTPUT_DIR),
    requiredTicks: Math.max(requiredTicks, runtimeRequeueCount + 3, 4),
    runtimeRequeueCount
  };
}

async function writeHarnessArtifacts(outputDir: string, report: Record<string, unknown>): Promise<Record<string, string>> {
  await mkdir(outputDir, { recursive: true });
  const startedAt = typeof report.liveWindow === "object" && report.liveWindow
    ? (report.liveWindow as { startedAt?: unknown }).startedAt
    : undefined;
  const timestamp = safeTimestamp(typeof startedAt === "string" ? startedAt : new Date().toISOString());
  const reportPath = join(outputDir, `storage-materialization-scheduler-server-${timestamp}.json`);
  const latestPath = join(outputDir, "server-latest.json");
  const indexPath = join(outputDir, "server-index.jsonl");
  const withArtifacts = {
    ...report,
    artifacts: {
      outputDir,
      reportPath,
      latestPath,
      indexPath
    }
  };
  await writeFile(reportPath, `${JSON.stringify(withArtifacts, null, 2)}\n`, "utf8");
  await writeFile(latestPath, `${JSON.stringify(withArtifacts, null, 2)}\n`, "utf8");
  await writeFile(indexPath, `${JSON.stringify(indexRow(withArtifacts, reportPath))}\n`, { encoding: "utf8", flag: "a" });
  return {
    outputDir,
    reportPath,
    latestPath,
    indexPath
  };
}

function indexRow(report: Record<string, unknown>, reportPath: string): Record<string, unknown> {
  const liveWindow = report.liveWindow as Record<string, unknown> | undefined;
  const scheduler = report.scheduler as Record<string, unknown> | undefined;
  return {
    ok: report.ok,
    kind: report.kind,
    startedAt: liveWindow?.startedAt,
    finishedAt: liveWindow?.finishedAt,
    durationMs: liveWindow?.durationMs,
    minDurationMs: liveWindow?.minDurationMs,
    requiredTicks: liveWindow?.requiredTicks,
    runtimeRequeueCount: liveWindow?.runtimeRequeueCount,
    ticks: scheduler?.ticks,
    skippedTicks: scheduler?.skippedTicks,
    completedTicks: scheduler?.completedTicks,
    emptyTicks: scheduler?.emptyTicks,
    failedTicks: scheduler?.failedTicks,
    reportPath
  };
}

function safeTimestamp(value: string): string {
  return value.replace(/[:.]/g, "-");
}

function stringArg(args: string[], name: string, fallback: string | undefined): string | undefined {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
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

function positiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

function nonNegativeIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return value;
}

interface SummaryResponse {
  schedulerStatus?: {
    materializationWorker?: {
      started?: boolean;
      intervalMs?: number;
      ticks?: number;
      skippedTicks?: number;
      completedTicks?: number;
      emptyTicks?: number;
      failedTicks?: number;
      lastWorkerStatus?: string;
    };
  };
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
