import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION } from "#shared/simulation";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { createSimulationWorkerOperationsService } from "./simulation_worker_operations_service.js";

describe("simulation worker operations service", () => {
  it("returns a generated, paginated, read-only fleet snapshot", async () => {
    const stores = createMemorySimulationWorkerStores();
    const scope = { projectId: "project-one" };
    for (const workerId of ["worker-a", "worker-b"]) {
      await stores.registrations.putRegistration({
        schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
        workerId,
        workerVersion: "1",
        principalId: "service-worker",
        projectId: "project-one",
        status: "ready",
        capabilities: [],
        capabilityKeys: [],
        lease: { leaseId: `${workerId}-lease`, expiresAt: "2026-07-23T00:05:00.000Z", heartbeatIntervalSeconds: 30 },
        labels: { pool: "resilience" },
        pool: { poolId: "resilience", ownerPrincipalId: "service-worker" },
        maxConcurrency: 2,
        registeredAt: "2026-07-23T00:00:00.000Z",
        updatedAt: "2026-07-23T00:00:00.000Z"
      }, undefined, scope);
    }
    const service = createSimulationWorkerOperationsService({
      operations: stores.operations,
      now: () => "2026-07-23T00:01:00.000Z"
    });

    const first = await service.operations({ limit: 1, scope });
    const second = await service.operations({ afterWorkerId: first.page.nextCursor?.workerId, limit: 1, scope });

    assert.equal(first.kind, "simulation_worker_operations");
    assert.equal(first.generatedAt, "2026-07-23T00:01:00.000Z");
    assert.equal(first.projectId, "project-one");
    assert.deepEqual(first.items.map((worker) => worker.workerId), ["worker-a"]);
    assert.equal(first.page.nextCursor?.workerId, "worker-a");
    assert.deepEqual(second.items.map((worker) => worker.workerId), ["worker-b"]);
    assert.equal(first.summary.capacity.declaredSlots, 4);
    assert.equal(first.summary.capacity.availableSlots, 4);
  });

  it("rejects unbounded page requests", async () => {
    const stores = createMemorySimulationWorkerStores();
    const service = createSimulationWorkerOperationsService({ operations: stores.operations });

    await assert.rejects(
      () => service.operations({ limit: 201, scope: { projectId: "project-one" } }),
      /limit must be between 1 and 200/
    );
  });
});
