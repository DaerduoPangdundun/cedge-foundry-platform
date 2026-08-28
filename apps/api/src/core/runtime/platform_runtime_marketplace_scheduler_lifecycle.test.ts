import assert from "node:assert/strict";
import test from "node:test";
import {
  startPlatformRuntimeSchedulersIfEnabled,
  stopPlatformRuntimeSchedulers
} from "./platform_runtime_scheduler_lifecycle.js";

test("starts and stops the Marketplace reconciliation scheduler through runtime lifecycle", () => {
  let starts = 0;
  let stops = 0;
  const scheduler = {
    start() {
      starts += 1;
    },
    stop() {
      stops += 1;
    },
    status() {
      return {
        intervalMs: 30_000,
        limit: 50,
        ticks: 0,
        completedTicks: 0,
        emptyTicks: 0,
        failedTicks: 0
      };
    }
  };
  const runtime = {
    services: {
      marketplaceInstallationReconciliationScheduler: scheduler
    }
  };
  const logs: string[] = [];

  const started = startPlatformRuntimeSchedulersIfEnabled(runtime, {
    projectionConfig: { enabled: false, intervalMs: 1, maxBatchesPerWorker: 1 },
    materializationWorkerConfig: { enabled: false, intervalMs: 1 },
    dataConnectionSyncScheduleConfig: { enabled: false, intervalMs: 1, limit: 1 },
    logicMonitorConfig: { enabled: false, intervalMs: 1, limit: 1 },
    actionAttachmentCleanupConfig: { enabled: false, intervalMs: 1, limit: 1 },
    marketplaceReconciliationConfig: { enabled: true, intervalMs: 30_000, limit: 50 },
    notepadAiJobConfig: { enabled: false, intervalMs: 1, leaseMs: 1 },
    agentJobConfig: {
      enabled: false,
      intervalMs: 1,
      maxJobsPerTick: 1,
      leaseMs: 1,
      maxConcurrency: 1
    },
    agentSessionCleanupConfig: { enabled: false, intervalMs: 1, limit: 1 },
    simulationPendingRecoveryConfig: { enabled: false, intervalMs: 1 },
    pipelineEventReplayGovernanceConfig: { enabled: false, intervalMs: 1 },
    logger: {
      log: (message) => logs.push(String(message)),
      warn: (message) => logs.push(String(message))
    }
  });

  assert.equal(started.marketplaceReconciliationStarted, true);
  assert.equal(starts, 1);
  assert.match(logs[0] ?? "", /Marketplace installation reconciliation scheduler started/);

  stopPlatformRuntimeSchedulers(runtime);
  assert.equal(stops, 1);
});
