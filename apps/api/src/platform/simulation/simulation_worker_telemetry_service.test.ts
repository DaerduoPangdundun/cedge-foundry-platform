import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationWorkerOperationsResponse } from "#shared/simulation";
import { SIMULATION_WORKER_FLEET_TELEMETRY_RETENTION_SCHEMA_VERSION } from "#shared/simulation";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { createSimulationWorkerTelemetryService } from "./simulation_worker_telemetry_service.js";

const scope = { projectId: "project-one" };

describe("simulation worker telemetry service", () => {
  it("keeps current metrics read-only and records explicit durable observations and transitions", async () => {
    const stores = createMemorySimulationWorkerStores();
    let source = snapshot("2026-07-23T02:00:00.000Z");
    const service = createSimulationWorkerTelemetryService({
      operations: { operations: async () => source },
      telemetry: stores.telemetry,
      now: () => source.generatedAt
    });

    assert.equal((await service.metrics({ scope })).alerts.length, 0);
    assert.equal((await service.observationHistory({ scope })).items.length, 0);

    const healthy = await service.record({ idempotencyKey: "sample-1", scope });
    assert.equal(healthy.replayed, false);
    assert.equal(healthy.transitions.length, 0);

    source = snapshot("2026-07-23T02:01:00.000Z", {
      capacity: { declaredSlots: 0, activeLeases: 0, availableSlots: 0, pools: 1, saturatedWorkers: 0, orphanedActiveLeases: 0 },
      jobs: { queued: 12, leased: 0, retry_wait: 0, succeeded: 0, failed: 0, cancelled: 0, expired: 0, conflict: 0, claimable: 12, activeLeases: 0, staleLeases: 0 }
    });
    const opened = await service.record({ idempotencyKey: "sample-2", scope });
    assert.deepEqual(opened.transitions.map((event) => [event.alertKind, event.action]), [
      ["claimable_backlog", "opened"],
      ["queue_without_capacity", "opened"]
    ]);

    source = snapshot("2026-07-23T02:02:00.000Z");
    const resolved = await service.record({ idempotencyKey: "sample-3", scope });
    assert.deepEqual(resolved.transitions.map((event) => [event.alertKind, event.action]), [
      ["claimable_backlog", "resolved"],
      ["queue_without_capacity", "resolved"]
    ]);

    const observations = await service.observationHistory({ limit: 2, scope });
    assert.deepEqual(observations.items.map((item) => item.observationId), [
      resolved.observation.observationId,
      opened.observation.observationId
    ]);
    assert.deepEqual(observations.page.nextCursor, {
      observedAt: "2026-07-23T02:01:00.000Z",
      observationId: opened.observation.observationId
    });
    const events = await service.alertTransitionHistory({ scope });
    assert.equal(events.items.length, 4);
    assert.deepEqual(events.items.map((event) => event.action), ["resolved", "resolved", "opened", "opened"]);
  });

  it("replays an idempotent sample without duplicating observations or transitions", async () => {
    const stores = createMemorySimulationWorkerStores();
    let source = snapshot("2026-07-23T03:00:00.000Z", {
      capacity: { declaredSlots: 0, activeLeases: 0, availableSlots: 0, pools: 1, saturatedWorkers: 0, orphanedActiveLeases: 0 },
      jobs: { queued: 12, leased: 0, retry_wait: 0, succeeded: 0, failed: 0, cancelled: 0, expired: 0, conflict: 0, claimable: 12, activeLeases: 0, staleLeases: 0 }
    });
    const service = createSimulationWorkerTelemetryService({
      operations: { operations: async () => source },
      telemetry: stores.telemetry,
      now: () => source.generatedAt
    });

    const first = await service.record({ idempotencyKey: "sampler-window-180", scope });
    source = snapshot("2026-07-23T03:01:00.000Z");
    const replay = await service.record({ idempotencyKey: "sampler-window-180", scope });

    assert.equal(first.replayed, false);
    assert.equal(replay.replayed, true);
    assert.equal(replay.observation.observationId, first.observation.observationId);
    assert.equal(replay.generatedAt, first.generatedAt);
    assert.deepEqual(replay.transitions, first.transitions);
    assert.equal((await service.observationHistory({ scope })).items.length, 1);
    assert.equal((await service.alertTransitionHistory({ scope })).items.length, 2);

    source = snapshot("2026-07-23T02:59:59.000Z");
    await assert.rejects(
      () => service.record({ idempotencyKey: "older-sampler-window", scope }),
      /observation time must advance/
    );
  });

  it("enforces per-project row caps and rejects partial cursors", async () => {
    const stores = createMemorySimulationWorkerStores();
    let source = snapshot("2026-07-23T02:00:00.000Z");
    const service = createSimulationWorkerTelemetryService({
      operations: { operations: async () => source },
      telemetry: stores.telemetry,
      retention: {
        schemaVersion: SIMULATION_WORKER_FLEET_TELEMETRY_RETENTION_SCHEMA_VERSION,
        observationRetentionDays: 1,
        alertEventRetentionDays: 1,
        maxObservationsPerProject: 2,
        maxAlertEventsPerProject: 2
      },
      now: () => source.generatedAt
    });
    const first = await service.record({ idempotencyKey: "cap-1", scope });
    source = snapshot("2026-07-23T02:01:00.000Z");
    const second = await service.record({ idempotencyKey: "cap-2", scope });
    source = snapshot("2026-07-23T02:02:00.000Z");
    const third = await service.record({ idempotencyKey: "cap-3", scope });
    assert.deepEqual((await service.observationHistory({ scope })).items.map((item) => item.observationId), [
      third.observation.observationId,
      second.observation.observationId
    ]);
    assert.equal((await service.record({ idempotencyKey: "cap-3", scope })).replayed, true);
    assert.notEqual(first.observation.observationId, second.observation.observationId);
    await assert.rejects(
      () => service.observationHistory({ beforeObservedAt: source.generatedAt, scope }),
      /cursor requires timestamp and id/
    );
  });
});

function snapshot(
  generatedAt: string,
  overrides: Partial<SimulationWorkerOperationsResponse["summary"]> = {}
): SimulationWorkerOperationsResponse {
  return {
    ok: true,
    kind: "simulation_worker_operations",
    generatedAt,
    projectId: "project-one",
    items: [],
    page: { limit: 1, nextCursor: null },
    summary: {
      registrations: overrides.registrations ?? { total: 1, ready: 1, draining: 0, blocked: 0, expired: 0 },
      capacity: overrides.capacity ?? { declaredSlots: 2, activeLeases: 0, availableSlots: 2, pools: 1, saturatedWorkers: 0, orphanedActiveLeases: 0 },
      jobs: overrides.jobs ?? { queued: 0, leased: 0, retry_wait: 0, succeeded: 0, failed: 0, cancelled: 0, expired: 0, conflict: 0, claimable: 0, activeLeases: 0, staleLeases: 0 }
    }
  };
}
