import assert from "node:assert/strict";
import { it } from "node:test";
import {
  startPlatformRuntimeSchedulersIfEnabled,
  stopPlatformRuntimeSchedulers,
  type PlatformRuntimeSchedulerLifecycleRuntime
} from "./platform_runtime_scheduler_lifecycle.js";

it("starts and stops the Pipeline build scheduler through the canonical lifecycle", () => {
  let starts = 0;
  let stops = 0;
  const runtime: PlatformRuntimeSchedulerLifecycleRuntime = {
    services: {
      pipelineBuildScheduleScheduler: {
        start: () => { starts += 1; },
        stop: () => { stops += 1; },
        status: () => ({
          intervalMs: 60_000,
          limit: 20,
          ticks: 0,
          completedTicks: 0,
          emptyTicks: 0,
          failedTicks: 0
        })
      }
    }
  };
  const logs: string[] = [];

  const result = startPlatformRuntimeSchedulersIfEnabled(runtime, {
    pipelineBuildScheduleConfig: { enabled: true, intervalMs: 60_000, limit: 20 },
    projectionConfig: { enabled: false, intervalMs: 5_000, maxBatchesPerWorker: 10 },
    materializationWorkerConfig: { enabled: false, intervalMs: 5_000 },
    dataConnectionSyncScheduleConfig: { enabled: false, intervalMs: 60_000, limit: 10 },
    logicMonitorConfig: { enabled: false, intervalMs: 60_000, limit: 100 },
    agentJobConfig: {
      enabled: false,
      intervalMs: 5_000,
      leaseMs: 30_000,
      maxJobsPerTick: 5,
      maxConcurrency: 1
    },
    agentSessionCleanupConfig: { enabled: false, intervalMs: 60_000, limit: 100 },
    pipelineEventReplayGovernanceConfig: { enabled: false, intervalMs: 60_000 },
    logger: {
      log: (message) => logs.push(String(message)),
      warn: (message) => logs.push(`warn:${String(message)}`)
    }
  });

  assert.equal(result.pipelineBuildScheduleStarted, true);
  assert.equal(starts, 1);
  assert.match(logs[0] ?? "", /Pipeline build scheduler started: interval=60000ms limit=20/);

  stopPlatformRuntimeSchedulers(runtime);
  assert.equal(stops, 1);
});
