import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  startPlatformRuntimeSchedulersIfEnabled,
  stopPlatformRuntimeSchedulers,
  type PlatformRuntimeSchedulerLifecycleOptions,
  type PlatformRuntimeSchedulerLifecycleRuntime
} from "./platform_runtime_scheduler_lifecycle.js";

describe("platform runtime scheduler lifecycle", () => {
  it("does not start schedulers when runtime configs are disabled", () => {
    const projection = scheduler({
      intervalMs: 5000,
      maxBatchesPerWorker: 10
    });
    const agentJob = scheduler({
      intervalMs: 5000,
      leaseMs: 30000,
      maxJobsPerTick: 5,
      maxConcurrency: 1
    });

    const result = startPlatformRuntimeSchedulersIfEnabled(runtime(projection, agentJob), {
      projectionConfig: {
        enabled: false,
        intervalMs: 5000,
        maxBatchesPerWorker: 10
      },
      agentJobConfig: {
        enabled: false,
        intervalMs: 5000,
        leaseMs: 30000,
        maxJobsPerTick: 5,
        maxConcurrency: 1
      }
    });

    assert.deepEqual(result, {
      projectionStarted: false,
      materializationWorkerStarted: false,
      agentJobStarted: false,
      agentSessionCleanupStarted: false,
      simulationPendingRecoveryStarted: false
    });
    assert.equal(projection.startCalls, 0);
    assert.equal(agentJob.startCalls, 0);
  });

  it("starts enabled projection and agent job schedulers through the runtime lifecycle", () => {
    const logs: string[] = [];
    const projection = scheduler({
      intervalMs: 15000,
      maxBatchesPerWorker: 4
    });
    const agentJob = scheduler({
      intervalMs: 12000,
      leaseMs: 45000,
      maxJobsPerTick: 6,
      maxConcurrency: 3
    });
    const materializationWorker = scheduler({
      intervalMs: 11000,
      ticks: 0,
      completedTicks: 0,
      emptyTicks: 0,
      failedTicks: 0
    });

    const result = startPlatformRuntimeSchedulersIfEnabled(runtime(projection, agentJob, undefined, materializationWorker), {
      projectionConfig: {
        enabled: true,
        intervalMs: 15000,
        maxBatchesPerWorker: 4
      },
      materializationWorkerConfig: {
        enabled: true,
        intervalMs: 11000
      },
      agentJobConfig: {
        enabled: true,
        intervalMs: 12000,
        leaseMs: 45000,
        maxJobsPerTick: 6,
        maxConcurrency: 3
      },
      logger: {
        log: (message) => logs.push(String(message)),
        warn: (message) => logs.push(`warn:${String(message)}`)
      }
    });

    assert.deepEqual(result, {
      projectionStarted: true,
      materializationWorkerStarted: true,
      agentJobStarted: true,
      agentSessionCleanupStarted: false,
      simulationPendingRecoveryStarted: false
    });
    assert.equal(projection.startCalls, 1);
    assert.equal(materializationWorker.startCalls, 1);
    assert.equal(agentJob.startCalls, 1);
    assert.match(logs[0] ?? "", /Projection scheduler started: interval=15000ms/);
    assert.match(logs[1] ?? "", /Materialization worker scheduler started: interval=11000ms/);
    assert.match(logs[2] ?? "", /Agent job scheduler started: interval=12000ms lease=45000ms/);
  });

  it("warns when an enabled scheduler service is missing", () => {
    const warnings: string[] = [];

    const result = startPlatformRuntimeSchedulersIfEnabled({ services: {} }, {
      projectionConfig: {
        enabled: true,
        intervalMs: 5000,
        maxBatchesPerWorker: 10
      },
      materializationWorkerConfig: {
        enabled: true,
        intervalMs: 5000
      },
      agentJobConfig: {
        enabled: true,
        intervalMs: 5000,
        leaseMs: 30000,
        maxJobsPerTick: 5,
        maxConcurrency: 1
      },
      logger: {
        log: () => undefined,
        warn: (message) => warnings.push(String(message))
      }
    });

    assert.deepEqual(result, {
      projectionStarted: false,
      materializationWorkerStarted: false,
      agentJobStarted: false,
      agentSessionCleanupStarted: false,
      simulationPendingRecoveryStarted: false
    });
    assert.equal(warnings.some((message) => message.includes("Projection scheduler was enabled")), true);
    assert.equal(warnings.some((message) => message.includes("Materialization worker scheduler was enabled")), true);
    assert.equal(warnings.some((message) => message.includes("Agent job scheduler was enabled")), true);
  });

  it("starts the agent session cleanup scheduler only when explicitly enabled", () => {
    const logs: string[] = [];
    const agentSessionCleanup = scheduler({
      intervalMs: 60000,
      limit: 100,
      ticks: 0,
      completedTicks: 0,
      emptyTicks: 0,
      failedTicks: 0
    });

    const disabledResult = startPlatformRuntimeSchedulersIfEnabled(
      runtime(undefined, undefined, undefined, undefined, agentSessionCleanup),
      {
        projectionConfig: {
          enabled: false,
          intervalMs: 5000,
          maxBatchesPerWorker: 10
        },
        materializationWorkerConfig: {
          enabled: false,
          intervalMs: 5000
        },
        agentJobConfig: {
          enabled: false,
          intervalMs: 5000,
          leaseMs: 30000,
          maxJobsPerTick: 5,
          maxConcurrency: 1
        },
        agentSessionCleanupConfig: {
          enabled: false,
          intervalMs: 60000,
          limit: 100
        }
      }
    );

    assert.deepEqual(disabledResult, {
      projectionStarted: false,
      materializationWorkerStarted: false,
      agentJobStarted: false,
      agentSessionCleanupStarted: false,
      simulationPendingRecoveryStarted: false
    });
    assert.equal(agentSessionCleanup.startCalls, 0);

    const enabledResult = startPlatformRuntimeSchedulersIfEnabled(
      runtime(undefined, undefined, undefined, undefined, agentSessionCleanup),
      {
        projectionConfig: {
          enabled: false,
          intervalMs: 5000,
          maxBatchesPerWorker: 10
        },
        materializationWorkerConfig: {
          enabled: false,
          intervalMs: 5000
        },
        agentJobConfig: {
          enabled: false,
          intervalMs: 5000,
          leaseMs: 30000,
          maxJobsPerTick: 5,
          maxConcurrency: 1
        },
        agentSessionCleanupConfig: {
          enabled: true,
          intervalMs: 60000,
          limit: 100
        },
        logger: {
          log: (message) => logs.push(String(message)),
          warn: (message) => logs.push(`warn:${String(message)}`)
        }
      }
    );

    assert.deepEqual(enabledResult, {
      projectionStarted: false,
      materializationWorkerStarted: false,
      agentJobStarted: false,
      agentSessionCleanupStarted: true,
      simulationPendingRecoveryStarted: false
    });
    assert.equal(agentSessionCleanup.startCalls, 1);
    assert.match(logs[0] ?? "", /Agent session cleanup scheduler started: interval=60000ms limit=100/);
  });

  it("starts the simulation pending recovery scheduler only when explicitly enabled", () => {
    const logs: string[] = [];
    const simulationPendingRecovery = scheduler({
      enabled: true,
      intervalMs: 60000,
      state: "started"
    });

    const disabledResult = startPlatformRuntimeSchedulersIfEnabled(
      runtime(undefined, undefined, simulationPendingRecovery),
      {
        projectionConfig: {
          enabled: false,
          intervalMs: 5000,
          maxBatchesPerWorker: 10
        },
        materializationWorkerConfig: {
          enabled: false,
          intervalMs: 5000
        },
        agentJobConfig: {
          enabled: false,
          intervalMs: 5000,
          leaseMs: 30000,
          maxJobsPerTick: 5,
          maxConcurrency: 1
        },
        simulationPendingRecoveryConfig: {
          enabled: false,
          intervalMs: 60000
        }
      }
    );

    assert.deepEqual(disabledResult, {
      projectionStarted: false,
      materializationWorkerStarted: false,
      agentJobStarted: false,
      agentSessionCleanupStarted: false,
      simulationPendingRecoveryStarted: false
    });
    assert.equal(simulationPendingRecovery.startCalls, 0);

    const enabledResult = startPlatformRuntimeSchedulersIfEnabled(
      runtime(undefined, undefined, simulationPendingRecovery),
      {
        projectionConfig: {
          enabled: false,
          intervalMs: 5000,
          maxBatchesPerWorker: 10
        },
        materializationWorkerConfig: {
          enabled: false,
          intervalMs: 5000
        },
        agentJobConfig: {
          enabled: false,
          intervalMs: 5000,
          leaseMs: 30000,
          maxJobsPerTick: 5,
          maxConcurrency: 1
        },
        simulationPendingRecoveryConfig: {
          enabled: true,
          intervalMs: 60000
        },
        logger: {
          log: (message) => logs.push(String(message)),
          warn: (message) => logs.push(`warn:${String(message)}`)
        }
      }
    );

    assert.deepEqual(enabledResult, {
      projectionStarted: false,
      materializationWorkerStarted: false,
      agentJobStarted: false,
      agentSessionCleanupStarted: false,
      simulationPendingRecoveryStarted: true
    });
    assert.equal(simulationPendingRecovery.startCalls, 1);
    assert.match(logs[0] ?? "", /Simulation pending recovery scheduler started: interval=60000ms/);
  });

  it("uses the composed simulation recovery service as the canonical environment gate", () => {
    const enabled = scheduler({ enabled: true, intervalMs: 45_000, state: "started" });
    const disabled = scheduler({ enabled: false, intervalMs: 45_000, state: "disabled" });

    const enabledResult = startPlatformRuntimeSchedulersIfEnabled(
      runtime(undefined, undefined, enabled),
      disabledSchedulerOptions()
    );
    const disabledResult = startPlatformRuntimeSchedulersIfEnabled(
      runtime(undefined, undefined, disabled),
      disabledSchedulerOptions()
    );

    assert.equal(enabledResult.simulationPendingRecoveryStarted, true);
    assert.equal(enabled.startCalls, 1);
    assert.equal(disabledResult.simulationPendingRecoveryStarted, false);
    assert.equal(disabled.startCalls, 0);
  });

  it("warns when simulation pending recovery scheduler is enabled without a service", () => {
    const warnings: string[] = [];

    const result = startPlatformRuntimeSchedulersIfEnabled({ services: {} }, {
      projectionConfig: {
        enabled: false,
        intervalMs: 5000,
        maxBatchesPerWorker: 10
      },
      materializationWorkerConfig: {
        enabled: false,
        intervalMs: 5000
      },
      agentJobConfig: {
        enabled: false,
        intervalMs: 5000,
        leaseMs: 30000,
        maxJobsPerTick: 5,
        maxConcurrency: 1
      },
      simulationPendingRecoveryConfig: {
        enabled: true,
        intervalMs: 60000
      },
      logger: {
        log: () => undefined,
        warn: (message) => warnings.push(String(message))
      }
    });

    assert.deepEqual(result, {
      projectionStarted: false,
      materializationWorkerStarted: false,
      agentJobStarted: false,
      agentSessionCleanupStarted: false,
      simulationPendingRecoveryStarted: false
    });
    assert.equal(warnings.some((message) => message.includes("Simulation pending recovery scheduler")), true);
  });

  it("warns when agent session cleanup scheduler is enabled without a service", () => {
    const warnings: string[] = [];

    const result = startPlatformRuntimeSchedulersIfEnabled({ services: {} }, {
      projectionConfig: {
        enabled: false,
        intervalMs: 5000,
        maxBatchesPerWorker: 10
      },
      materializationWorkerConfig: {
        enabled: false,
        intervalMs: 5000
      },
      agentJobConfig: {
        enabled: false,
        intervalMs: 5000,
        leaseMs: 30000,
        maxJobsPerTick: 5,
        maxConcurrency: 1
      },
      agentSessionCleanupConfig: {
        enabled: true,
        intervalMs: 60000,
        limit: 100
      },
      logger: {
        log: () => undefined,
        warn: (message) => warnings.push(String(message))
      }
    });

    assert.deepEqual(result, {
      projectionStarted: false,
      materializationWorkerStarted: false,
      agentJobStarted: false,
      agentSessionCleanupStarted: false,
      simulationPendingRecoveryStarted: false
    });
    assert.equal(warnings.some((message) => message.includes("Agent session cleanup scheduler")), true);
  });

  it("starts the pipeline event replay governance scheduler when enabled", () => {
    const governance = scheduler({ intervalMs: 60000 });
    const result = startPlatformRuntimeSchedulersIfEnabled(
      runtime(undefined, undefined, undefined, undefined, undefined, governance),
      {
        projectionConfig: { enabled: false, intervalMs: 5000, maxBatchesPerWorker: 10 },
        materializationWorkerConfig: { enabled: false, intervalMs: 5000 },
        agentJobConfig: { enabled: false, intervalMs: 5000, leaseMs: 30000, maxJobsPerTick: 5, maxConcurrency: 1 },
        agentSessionCleanupConfig: { enabled: false, intervalMs: 60000, limit: 100 },
        pipelineEventReplayGovernanceConfig: { enabled: true, intervalMs: 60000 }
      }
    );
    assert.equal(governance.startCalls, 1);
    assert.equal(result.pipelineEventReplayGovernanceStarted, true);
  });

  it("starts and stops the Data Connection sync schedule scheduler when enabled", () => {
    const logs: string[] = [];
    const dataConnectionSyncSchedule = scheduler({
      intervalMs: 60_000,
      limit: 10,
      ticks: 0,
      completedTicks: 0,
      emptyTicks: 0,
      failedTicks: 0
    });
    const lifecycleRuntime: PlatformRuntimeSchedulerLifecycleRuntime = {
      services: { dataConnectionSyncScheduleScheduler: dataConnectionSyncSchedule }
    };

    const result = startPlatformRuntimeSchedulersIfEnabled(lifecycleRuntime, {
      projectionConfig: { enabled: false, intervalMs: 5_000, maxBatchesPerWorker: 10 },
      materializationWorkerConfig: { enabled: false, intervalMs: 5_000 },
      dataConnectionSyncScheduleConfig: { enabled: true, intervalMs: 60_000, limit: 10 },
      agentJobConfig: { enabled: false, intervalMs: 5_000, leaseMs: 30_000, maxJobsPerTick: 5, maxConcurrency: 1 },
      agentSessionCleanupConfig: { enabled: false, intervalMs: 60_000, limit: 100 },
      pipelineEventReplayGovernanceConfig: { enabled: false, intervalMs: 60_000 },
      logger: {
        log: (message) => logs.push(String(message)),
        warn: (message) => logs.push(`warn:${String(message)}`)
      }
    });

    assert.equal(result.dataConnectionSyncScheduleStarted, true);
    assert.equal(dataConnectionSyncSchedule.startCalls, 1);
    assert.match(logs[0] ?? "", /Data Connection sync schedule scheduler started: interval=60000ms limit=10/);

    stopPlatformRuntimeSchedulers(lifecycleRuntime);
    assert.equal(dataConnectionSyncSchedule.stopCalls, 1);
  });

  it("stops runtime-owned schedulers during shutdown", () => {
    const projection = scheduler({
      intervalMs: 5000,
      maxBatchesPerWorker: 10
    });
    const agentJob = scheduler({
      intervalMs: 5000,
      leaseMs: 30000,
      maxJobsPerTick: 5,
      maxConcurrency: 1
    });
    const simulationPendingRecovery = scheduler({
      enabled: true,
      intervalMs: 60000,
      state: "started"
    });
    const materializationWorker = scheduler({
      intervalMs: 5000,
      ticks: 0,
      completedTicks: 0,
      emptyTicks: 0,
      failedTicks: 0
    });
    const agentSessionCleanup = scheduler({
      intervalMs: 60000,
      limit: 100,
      ticks: 0,
      completedTicks: 0,
      emptyTicks: 0,
      failedTicks: 0
    });
    const governance = scheduler({ intervalMs: 60000 });

    stopPlatformRuntimeSchedulers(runtime(
      projection,
      agentJob,
      simulationPendingRecovery,
      materializationWorker,
      agentSessionCleanup,
      governance
    ));

    assert.equal(projection.stopCalls, 1);
    assert.equal(materializationWorker.stopCalls, 1);
    assert.equal(agentJob.stopCalls, 1);
    assert.equal(agentSessionCleanup.stopCalls, 1);
    assert.equal(simulationPendingRecovery.stopCalls, 1);
    assert.equal(governance.stopCalls, 1);
  });

  it("starts and stops the Action attachment cleanup scheduler", () => {
    const attachmentCleanup = scheduler({
      intervalMs: 300_000,
      limit: 50,
      ticks: 0,
      completedTicks: 0,
      emptyTicks: 0,
      failedTicks: 0
    });
    const lifecycleRuntime: PlatformRuntimeSchedulerLifecycleRuntime = {
      services: { actionAttachmentCleanupScheduler: attachmentCleanup }
    };
    const result = startPlatformRuntimeSchedulersIfEnabled(lifecycleRuntime, {
      ...disabledSchedulerOptions(),
      actionAttachmentCleanupConfig: {
        enabled: true,
        intervalMs: 300_000,
        limit: 50
      }
    });

    assert.equal(result.actionAttachmentCleanupStarted, true);
    assert.equal(attachmentCleanup.startCalls, 1);
    stopPlatformRuntimeSchedulers(lifecycleRuntime);
    assert.equal(attachmentCleanup.stopCalls, 1);
  });
});

function runtime(
  projectionScheduler?: FakeScheduler<{
    intervalMs: number;
    maxBatchesPerWorker: number;
  }>,
  agentJobScheduler?: FakeScheduler<{
    intervalMs: number;
    leaseMs: number;
    maxJobsPerTick: number;
    maxConcurrency: number;
  }>,
  simulationPendingRecoveryScheduler?: FakeScheduler<{
    enabled: boolean;
    intervalMs: number;
    state: string;
  }>,
  materializationWorkerScheduler?: FakeScheduler<{
    intervalMs: number;
    ticks: number;
    completedTicks: number;
    emptyTicks: number;
    failedTicks: number;
  }>,
  agentSessionCleanupScheduler?: FakeScheduler<{
    intervalMs: number;
    limit: number;
    ticks: number;
    completedTicks: number;
    emptyTicks: number;
    failedTicks: number;
  }>,
  pipelineEventReplayGovernanceScheduler?: FakeScheduler<{ intervalMs: number }>
): PlatformRuntimeSchedulerLifecycleRuntime {
  return {
    services: {
      ...(projectionScheduler ? { projectionScheduler } : {}),
      ...(materializationWorkerScheduler ? { materializationWorkerScheduler } : {}),
      ...(agentJobScheduler ? { agentJobScheduler } : {}),
      ...(agentSessionCleanupScheduler ? { agentSessionCleanupScheduler } : {}),
      ...(simulationPendingRecoveryScheduler ? { simulationPendingRecoveryScheduler } : {}),
      ...(pipelineEventReplayGovernanceScheduler ? { pipelineEventReplayGovernanceScheduler } : {})
    }
  };
}

function disabledSchedulerOptions(): PlatformRuntimeSchedulerLifecycleOptions {
  return {
    projectionConfig: { enabled: false, intervalMs: 5_000, maxBatchesPerWorker: 10 },
    materializationWorkerConfig: { enabled: false, intervalMs: 5_000 },
    dataConnectionSyncScheduleConfig: { enabled: false, intervalMs: 60_000, limit: 10 },
    notepadAiJobConfig: { enabled: false, intervalMs: 5_000, leaseMs: 30_000 },
    agentJobConfig: { enabled: false, intervalMs: 5_000, leaseMs: 30_000, maxJobsPerTick: 5, maxConcurrency: 1 },
    agentSessionCleanupConfig: { enabled: false, intervalMs: 60_000, limit: 100 },
    pipelineEventReplayGovernanceConfig: { enabled: false, intervalMs: 300_000 }
  };
}

interface FakeScheduler<TStatus> {
  startCalls: number;
  stopCalls: number;
  start(): void;
  stop(stoppedAt?: string): void;
  status(): TStatus;
}

function scheduler<TStatus extends Record<string, boolean | number | string>>(status: TStatus): FakeScheduler<TStatus> {
  return {
    startCalls: 0,
    stopCalls: 0,
    start() {
      this.startCalls += 1;
    },
    stop() {
      this.stopCalls += 1;
    },
    status() {
      return status;
    }
  };
}
