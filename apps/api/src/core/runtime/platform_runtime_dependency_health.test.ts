import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformRuntimeServices } from "./platform_runtime_services.js";
import {
  PlatformRuntimeDependencyHealthService,
  platformRuntimeDependencyTimeoutMs
} from "./platform_runtime_dependency_health.js";

function runtimeServices(overrides: Partial<PlatformRuntimeServices>): PlatformRuntimeServices {
  return { system: {} as PlatformRuntimeServices["system"], ...overrides };
}

function readyPersistence(): NonNullable<PlatformRuntimeServices["persistence"]> {
  return {
    ping: async () => ({
      ok: true,
      status: { enabled: true, backend: "postgres", state: "ready", database: "foundry" }
    })
  } as NonNullable<PlatformRuntimeServices["persistence"]>;
}

describe("PlatformRuntimeDependencyHealthService", () => {
  it("aggregates ready infrastructure and disabled optional services", async () => {
    const service = new PlatformRuntimeDependencyHealthService(runtimeServices({
      persistence: readyPersistence(),
      redis: {
        status: async () => ({ configured: true, ok: true, database: "0" })
      } as NonNullable<PlatformRuntimeServices["redis"]>,
      vectorStore: {
        status: async () => ({
          ok: true,
          kind: "vector_store_status",
          generatedAt: "2026-07-15T14:00:00.000Z",
          store: { kind: "milvus", mode: "standalone", address: "milvus:19530", configured: true, ready: true },
          defaultIndexes: []
        })
      } as unknown as NonNullable<PlatformRuntimeServices["vectorStore"]>,
      projectionScheduler: {
        status: () => ({ started: true, running: false, intervalMs: 5_000, maxBatchesPerWorker: 10, ticks: 4, skippedTicks: 0, failures: 0 })
      } as NonNullable<PlatformRuntimeServices["projectionScheduler"]>,
      dataConnectionSyncScheduleScheduler: {
        status: () => ({ started: true, running: false, intervalMs: 60_000, limit: 10, ticks: 1, skippedTicks: 0, completedTicks: 0, emptyTicks: 1, failedTicks: 0, drainedSchedules: 0, completedSchedules: 0, blockedSchedules: 0 })
      } as NonNullable<PlatformRuntimeServices["dataConnectionSyncScheduleScheduler"]>
    }), {
      timeoutMs: 100,
      schedulerEnabled: {
        "projection-scheduler": true,
        "materialization-scheduler": false,
        "data-connection-sync-scheduler": true,
        "pipeline-build-scheduler": false,
        "logic-function-monitor-scheduler": false,
        "agent-job-scheduler": false,
        "agent-session-cleanup-scheduler": false,
        "action-attachment-cleanup-scheduler": false,
        "marketplace-reconciliation-scheduler": false,
        "notepad-ai-job-scheduler": false,
        "pipeline-event-replay-governance-scheduler": false,
        "simulation-pending-recovery-scheduler": false
      }
    });
    const response = await service.inspect();
    assert.equal(response.status, "healthy");
    assert.equal(response.dependencies.find((item) => item.id === "postgresql")?.status, "ready");
    assert.equal(response.dependencies.find((item) => item.id === "redis")?.status, "ready");
    assert.equal(response.dependencies.find((item) => item.id === "milvus")?.status, "ready");
    assert.equal(response.dependencies.find((item) => item.id === "data-connection-sync-scheduler")?.metadata?.emptyTicks, 1);
    assert.equal(response.summary.disabled, 10);
  });

  it("marks a started scheduler degraded when its heartbeat is stale", async () => {
    const response = await new PlatformRuntimeDependencyHealthService(runtimeServices({
      persistence: readyPersistence(),
      dataConnectionSyncScheduleScheduler: {
        status: () => ({
          started: true,
          running: false,
          intervalMs: 60_000,
          limit: 10,
          ticks: 4,
          skippedTicks: 0,
          completedTicks: 0,
          emptyTicks: 4,
          failedTicks: 0,
          drainedSchedules: 0,
          completedSchedules: 0,
          blockedSchedules: 0,
          startedAt: "2026-07-23T00:00:00.000Z",
          lastStartedAt: "2026-07-23T00:04:00.000Z",
          lastFinishedAt: "2026-07-23T00:04:01.000Z"
        })
      } as NonNullable<PlatformRuntimeServices["dataConnectionSyncScheduleScheduler"]>
    }), {
      timeoutMs: 100,
      now: () => new Date("2026-07-23T00:08:00.000Z"),
      schedulerEnabled: {
        "projection-scheduler": false,
        "materialization-scheduler": false,
        "data-connection-sync-scheduler": true,
        "pipeline-build-scheduler": false,
        "logic-function-monitor-scheduler": false,
        "agent-job-scheduler": false,
        "agent-session-cleanup-scheduler": false,
        "action-attachment-cleanup-scheduler": false,
        "marketplace-reconciliation-scheduler": false,
        "notepad-ai-job-scheduler": false,
        "pipeline-event-replay-governance-scheduler": false,
        "simulation-pending-recovery-scheduler": false
      }
    }).inspect();

    const scheduler = response.dependencies.find((item) => item.id === "data-connection-sync-scheduler");
    assert.equal(response.status, "degraded");
    assert.equal(scheduler?.status, "degraded");
    assert.equal(scheduler?.reason, "scheduler_stale");
    assert.equal(scheduler?.metadata?.heartbeatAgeMs, 239_000);
    assert.equal(scheduler?.metadata?.staleAfterMs, 180_000);
  });

  it("treats a scheduler disabled by policy as disabled instead of degraded", async () => {
    const response = await new PlatformRuntimeDependencyHealthService(runtimeServices({
      persistence: readyPersistence(),
      projectionScheduler: {
        status: () => ({ started: false, running: false, intervalMs: 5_000, maxBatchesPerWorker: 10, ticks: 0, skippedTicks: 0, failures: 0 })
      } as NonNullable<PlatformRuntimeServices["projectionScheduler"]>
    }), {
      timeoutMs: 100,
      schedulerEnabled: {
        "projection-scheduler": false,
        "materialization-scheduler": false,
        "data-connection-sync-scheduler": false,
        "pipeline-build-scheduler": false,
        "logic-function-monitor-scheduler": false,
        "agent-job-scheduler": false,
        "agent-session-cleanup-scheduler": false,
        "action-attachment-cleanup-scheduler": false,
        "marketplace-reconciliation-scheduler": false,
        "notepad-ai-job-scheduler": false,
        "pipeline-event-replay-governance-scheduler": false,
        "simulation-pending-recovery-scheduler": false
      }
    }).inspect();
    assert.equal(response.status, "healthy");
    assert.equal(response.dependencies.find((item) => item.id === "projection-scheduler")?.status, "disabled");
    assert.equal(response.dependencies.find((item) => item.id === "projection-scheduler")?.reason, "scheduler_disabled");
  });

  it("reports the enabled Simulation pending recovery scheduler through dependency health", async () => {
    const response = await new PlatformRuntimeDependencyHealthService(runtimeServices({
      persistence: readyPersistence(),
      simulationPendingRecoveryScheduler: {
        start: () => ({ enabled: true, intervalMs: 60_000, state: "started" }),
        stop: () => ({ enabled: true, intervalMs: 60_000, state: "stopped" }),
        status: () => ({
          enabled: true,
          intervalMs: 60_000,
          state: "started",
          timer: {
            inFlight: false,
            intervalMs: 60_000,
            startedAt: "2026-07-23T00:00:00.000Z",
            lastTickStartedAt: "2026-07-23T00:01:00.000Z",
            lastTickCompletedAt: "2026-07-23T00:01:01.000Z"
          }
        })
      }
    }), {
      timeoutMs: 100,
      now: () => new Date("2026-07-23T00:02:00.000Z"),
      schedulerEnabled: {
        "projection-scheduler": false,
        "materialization-scheduler": false,
        "data-connection-sync-scheduler": false,
        "pipeline-build-scheduler": false,
        "logic-function-monitor-scheduler": false,
        "agent-job-scheduler": false,
        "agent-session-cleanup-scheduler": false,
        "action-attachment-cleanup-scheduler": false,
        "marketplace-reconciliation-scheduler": false,
        "notepad-ai-job-scheduler": false,
        "pipeline-event-replay-governance-scheduler": false,
        "simulation-pending-recovery-scheduler": true
      }
    }).inspect();

    const scheduler = response.dependencies.find((item) => item.id === "simulation-pending-recovery-scheduler");
    assert.equal(scheduler?.status, "ready");
    assert.equal(scheduler?.metadata?.intervalMs, 60_000);
  });

  it("reports failures from newly governed runtime schedulers", async () => {
    const response = await new PlatformRuntimeDependencyHealthService(runtimeServices({
      persistence: readyPersistence(),
      notepadAiJobScheduler: {
        status: () => ({
          started: true,
          running: false,
          intervalMs: 5_000,
          leaseMs: 60_000,
          ticks: 2,
          completedTicks: 1,
          emptyTicks: 0,
          failedTicks: 1,
          lastError: "proposal generation failed"
        })
      } as NonNullable<PlatformRuntimeServices["notepadAiJobScheduler"]>,
      actionAttachmentCleanupScheduler: {
        status: () => ({
          started: true,
          running: false,
          intervalMs: 60_000,
          limit: 100,
          ticks: 1,
          completedTicks: 0,
          emptyTicks: 0,
          failedTicks: 1,
          lastError: "reconciliation failed"
        })
      } as NonNullable<PlatformRuntimeServices["actionAttachmentCleanupScheduler"]>
    }), {
      timeoutMs: 100,
      schedulerEnabled: {
        "projection-scheduler": false,
        "materialization-scheduler": false,
        "data-connection-sync-scheduler": false,
        "pipeline-build-scheduler": false,
        "logic-function-monitor-scheduler": false,
        "agent-job-scheduler": false,
        "agent-session-cleanup-scheduler": false,
        "action-attachment-cleanup-scheduler": true,
        "marketplace-reconciliation-scheduler": false,
        "notepad-ai-job-scheduler": true,
        "pipeline-event-replay-governance-scheduler": false,
        "simulation-pending-recovery-scheduler": false
      }
    }).inspect();

    assert.equal(response.dependencies.find((item) => item.id === "notepad-ai-job-scheduler")?.status, "degraded");
    assert.equal(response.dependencies.find((item) => item.id === "notepad-ai-job-scheduler")?.message, "proposal generation failed");
    assert.equal(response.dependencies.find((item) => item.id === "action-attachment-cleanup-scheduler")?.status, "degraded");
    assert.equal(response.dependencies.find((item) => item.id === "action-attachment-cleanup-scheduler")?.metadata?.failures, 1);
  });

  it("marks a missing required persistence dependency unavailable", async () => {
    const response = await new PlatformRuntimeDependencyHealthService(runtimeServices({}), { timeoutMs: 100 }).inspect();
    assert.equal(response.status, "unavailable");
    assert.equal(response.dependencies.find((item) => item.id === "postgresql")?.required, true);
    assert.equal(response.dependencies.find((item) => item.id === "postgresql")?.status, "unavailable");
  });

  it("includes an optional configuration-driven tile service probe without making platform readiness unavailable", async () => {
    const response = await new PlatformRuntimeDependencyHealthService(
      runtimeServices({ persistence: readyPersistence() }),
      {
        timeoutMs: 100,
        additionalProbes: [{
          id: "map-tile-service",
          kind: "tile_service",
          required: false,
          run: async () => ({
            status: "unavailable",
            reason: "probe_failed",
            message: "catalog unavailable",
            metadata: { configuredTileSources: 5 }
          })
        }]
      }
    ).inspect();
    const map = response.dependencies.find((item) => item.id === "map-tile-service");
    assert.equal(response.status, "degraded");
    assert.equal(map?.kind, "tile_service");
    assert.equal(map?.required, false);
    assert.equal(map?.status, "unavailable");
    assert.equal(map?.metadata?.configuredTileSources, 5);
  });

  it("bounds probes by timeout and redacts credential-bearing errors", async () => {
    const persistence = readyPersistence();
    const redis = {
      status: async () => await new Promise<never>(() => undefined)
    } as unknown as NonNullable<PlatformRuntimeServices["redis"]>;
    const vectorStore = {
      status: async () => { throw new Error("failed redis://user:secret@example.internal:6379/0"); }
    } as unknown as NonNullable<PlatformRuntimeServices["vectorStore"]>;
    const response = await new PlatformRuntimeDependencyHealthService(
      runtimeServices({ persistence, redis, vectorStore }),
      { timeoutMs: 10 }
    ).inspect();
    assert.equal(response.status, "degraded");
    assert.match(response.dependencies.find((item) => item.id === "redis")?.message ?? "", /timed out/);
    assert.equal(response.dependencies.find((item) => item.id === "redis")?.reason, "probe_timed_out");
    const vectorMessage = response.dependencies.find((item) => item.id === "milvus")?.message ?? "";
    assert.doesNotMatch(vectorMessage, /user:secret/);
    assert.match(vectorMessage, /redis:\/\/\*\*\*\*@example\.internal/);
  });

  it("bounds additional probe fanout while preserving registration order", async () => {
    let active = 0;
    let maximumActive = 0;
    const additionalProbes = Array.from({ length: 24 }, (_, index) => ({
      id: `additional-${index}`,
      kind: "tile_service" as const,
      required: false,
      run: async () => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        await new Promise((resolve) => setTimeout(resolve, index % 3));
        active -= 1;
        return { status: "ready" as const };
      }
    }));
    const response = await new PlatformRuntimeDependencyHealthService(
      runtimeServices({ persistence: readyPersistence() }),
      { timeoutMs: 100, additionalProbes }
    ).inspect();

    assert.ok(maximumActive > 1);
    assert.ok(maximumActive <= 8);
    assert.deepEqual(
      response.dependencies.slice(-additionalProbes.length).map((probe) => probe.id),
      additionalProbes.map((probe) => probe.id)
    );
  });

  it("rejects oversized or colliding additional probe registration", () => {
    const probe = (id: string) => ({
      id,
      kind: "tile_service" as const,
      required: false,
      run: () => ({ status: "ready" as const })
    });
    assert.throws(
      () => new PlatformRuntimeDependencyHealthService(runtimeServices({}), {
        additionalProbes: Array.from({ length: 33 }, (_, index) => probe(`additional-${index}`))
      }),
      /at most 32 additional probes/
    );
    assert.throws(
      () => new PlatformRuntimeDependencyHealthService(runtimeServices({}), {
        additionalProbes: [probe("postgresql")]
      }),
      /probe id postgresql is duplicated/
    );
    assert.throws(
      () => new PlatformRuntimeDependencyHealthService(runtimeServices({}), {
        additionalProbes: [probe("same"), probe("same")]
      }),
      /probe id same is duplicated/
    );
  });

  it("validates the probe timeout environment contract", () => {
    assert.equal(platformRuntimeDependencyTimeoutMs(undefined), 2_500);
    assert.equal(platformRuntimeDependencyTimeoutMs("5000"), 5_000);
    assert.throws(() => platformRuntimeDependencyTimeoutMs("50"), /must be an integer/);
  });
});
