import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import type { PlatformMaterializationJobRecord } from "../../apps/api/src/core/persistence/platform_materialization_persistence.js";
import {
  PLATFORM_PERSISTENCE_MODE_ENV,
  createPlatformCoreRuntimeServices
} from "../../apps/api/src/presets/core/platform_core_runtime_services.js";
import {
  startPlatformRuntimeSchedulersIfEnabled,
  stopPlatformRuntimeSchedulers
} from "../../apps/api/src/core/runtime/platform_runtime_scheduler_lifecycle.js";

const NAMESPACE = "foundry-platform";

async function main() {
  const originalPersistenceMode = process.env[PLATFORM_PERSISTENCE_MODE_ENV];
  const appRoot = await mkdtemp(join(tmpdir(), "foundry-storage-materialization-scheduler-"));
  try {
    process.env[PLATFORM_PERSISTENCE_MODE_ENV] = "memory";
    const services = createPlatformCoreRuntimeServices(appRoot, {
      runtimeId: NAMESPACE,
      sourceConnector: "none",
      sourceSystem: "local-platform",
      presetEnvHint: "PLATFORM_PERSISTENCE_MODE=memory",
      logicVersion: "storage-materialization-scheduler-harness-logic-v1",
      enableFoundryCoreServices: true
    });
    const scheduler = services.materializationWorkerScheduler;
    assert.ok(scheduler, "core runtime services should expose materializationWorkerScheduler");
    assert.equal(scheduler.status().started, false);

    const disabled = startPlatformRuntimeSchedulersIfEnabled({ services }, {
      projectionConfig: { enabled: false, intervalMs: 1000, maxBatchesPerWorker: 1 },
      materializationWorkerConfig: { enabled: false, intervalMs: 1000 },
      agentJobConfig: { enabled: false, intervalMs: 1000, leaseMs: 1000, maxJobsPerTick: 1, maxConcurrency: 1 },
      simulationPendingRecoveryConfig: { enabled: false, intervalMs: 1000 },
      logger: noopLogger()
    });
    assert.equal(disabled.materializationWorkerStarted, false);
    assert.equal(scheduler.status().started, false);

    const job = materializationJob();
    await services.persistence?.materializations?.upsertMaterializationJob(NAMESPACE, job);

    const enabled = startPlatformRuntimeSchedulersIfEnabled({ services }, {
      projectionConfig: { enabled: false, intervalMs: 1000, maxBatchesPerWorker: 1 },
      materializationWorkerConfig: { enabled: true, intervalMs: 1000 },
      agentJobConfig: { enabled: false, intervalMs: 1000, leaseMs: 1000, maxJobsPerTick: 1, maxConcurrency: 1 },
      simulationPendingRecoveryConfig: { enabled: false, intervalMs: 1000 },
      logger: noopLogger()
    });
    assert.equal(enabled.materializationWorkerStarted, true);
    assert.equal(scheduler.status().started, true);
    const summaryAfterStart = await services.system.summary() as {
      schedulerStatus?: {
        materializationWorker?: {
          started?: boolean;
          ticks?: number;
          completedTicks?: number;
          emptyTicks?: number;
        };
      };
    };
    assert.equal(summaryAfterStart.schedulerStatus?.materializationWorker?.started, true);

    const run = await scheduler.runOnce();
    assert.equal(run.ok, true);
    assert.equal(run.status, "completed");
    assert.equal(run.worker.status, "completed");
    assert.equal(run.worker.job?.kind, "project_resource_blob_cleanup");
    assert.equal(run.worker.job?.status, "succeeded");
    assert.equal(scheduler.status().ticks, 1);
    assert.equal(scheduler.status().completedTicks, 1);
    assert.equal(scheduler.status().lastWorkerStatus, "completed");

    const jobs = await services.persistence?.materializations?.listMaterializationJobs(NAMESPACE, {
      kind: "project_resource_blob_cleanup"
    });
    assert.equal(jobs?.[0]?.status, "succeeded");
    for (const diagnostic of [
      "scannedBlobs=0",
      "activeManifestBlobRefs=0",
      "orphanCandidates=0",
      "deletedBlobs=0",
      "remainingBlobs=0"
    ]) {
      assert.equal(jobs?.[0]?.diagnostics?.includes(diagnostic), true);
    }

    const secondRun = await scheduler.runOnce();
    assert.equal(secondRun.status, "empty");
    assert.equal(scheduler.status().emptyTicks, 1);
    const summaryAfterTicks = await services.system.summary() as typeof summaryAfterStart;
    assert.equal(summaryAfterTicks.schedulerStatus?.materializationWorker?.ticks, 2);
    assert.equal(summaryAfterTicks.schedulerStatus?.materializationWorker?.completedTicks, 1);
    assert.equal(summaryAfterTicks.schedulerStatus?.materializationWorker?.emptyTicks, 1);

    stopPlatformRuntimeSchedulers({ services });
    assert.equal(scheduler.status().started, false);

    console.log(JSON.stringify({
      ok: true,
      kind: "storage_materialization_scheduler_lifecycle_harness",
      runtime: {
        namespace: NAMESPACE,
        persistenceBackend: services.persistence?.status().backend,
        schedulerFromCoreServices: true
      },
      disabled,
      enabled,
      summaryAfterStart: {
        materializationWorker: summaryAfterStart.schedulerStatus?.materializationWorker
      },
      firstTick: {
        status: run.status,
        workerStatus: run.worker.status,
        jobKind: run.worker.job?.kind,
        jobStatus: run.worker.job?.status,
        diagnostics: jobs?.[0]?.diagnostics
      },
      secondTick: {
        status: secondRun.status
      },
      summaryAfterTicks: {
        materializationWorker: summaryAfterTicks.schedulerStatus?.materializationWorker
      },
      scheduler: {
        ticks: scheduler.status().ticks,
        completedTicks: scheduler.status().completedTicks,
        emptyTicks: scheduler.status().emptyTicks,
        lastWorkerStatus: scheduler.status().lastWorkerStatus,
        startedAfterStop: scheduler.status().started
      }
    }, null, 2));
  } finally {
    restoreEnv(PLATFORM_PERSISTENCE_MODE_ENV, originalPersistenceMode);
    await rm(appRoot, { recursive: true, force: true });
  }
}

function materializationJob(): PlatformMaterializationJobRecord {
  const now = "2026-06-27T02:00:00.000Z";
  return {
    jobId: "storage-materialization-scheduler-project-resource-blob-cleanup",
    materializationId: "project-resource-files:project:project-materialization-scheduler-harness:resource:resource-materialization-scheduler-harness:blob-cleanup",
    kind: "project_resource_blob_cleanup",
    status: "queued",
    target: {
      kind: "project_resource",
      stream: "project-resource-files",
      projectId: "project-materialization-scheduler-harness",
      resourceId: "resource-materialization-scheduler-harness"
    },
    trigger: "scheduled",
    requestedAt: now,
    queuedAt: now,
    updatedAt: now,
    priority: 0,
    createdBy: "storage-materialization-scheduler-harness",
    output: {
      kind: "project_resource",
      projectId: "project-materialization-scheduler-harness",
      resourceId: "resource-materialization-scheduler-harness"
    },
    progress: {
      phase: "queued"
    },
    diagnostics: []
  };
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

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
