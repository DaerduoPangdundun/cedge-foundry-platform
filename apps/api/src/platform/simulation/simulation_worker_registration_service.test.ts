import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION,
  SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
  SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
  type SimulationWorkerProfileCapability
} from "#shared/simulation";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { createSimulationWorkerRegistrationService } from "./simulation_worker_registration_service.js";

const SCOPE = { organizationId: "org", spaceId: "space", projectId: "project" };
const T0 = "2026-07-23T00:00:00.000Z";

describe("simulation worker registration service", () => {
  it("binds a worker identity to its authenticated principal and rotates its lease", async () => {
    const stores = createMemorySimulationWorkerStores();
    const service = createSimulationWorkerRegistrationService({ registrations: stores.registrations, now: () => T0, leaseId: () => "registration-lease" });
    const registered = await service.register({ actor: "svc-worker", request: registrationRequest("worker-a"), scope: SCOPE });

    assert.equal(registered.registration.principalId, "svc-worker");
    assert.deepEqual(registered.registration.pool, {
      poolId: "resilience",
      ownerPrincipalId: "svc-worker"
    });
    assert.equal(registered.registration.lease.leaseId, "registration-lease");
    assert.equal(registered.registration.projectId, "project");
    await assert.rejects(
      () => service.register({ actor: "other-principal", request: registrationRequest("worker-a"), scope: SCOPE }),
      /different principal/
    );
  });

  it("accepts only owner heartbeats with the frozen capability set", async () => {
    const stores = createMemorySimulationWorkerStores();
    let clock = T0;
    const service = createSimulationWorkerRegistrationService({ registrations: stores.registrations, now: () => clock, leaseId: () => "registration-lease" });
    const registered = await service.register({ actor: "svc-worker", request: registrationRequest("worker-a"), scope: SCOPE });
    clock = "2026-07-23T00:00:30.000Z";
    const heartbeat = () => service.heartbeat({ actor: "svc-worker", workerId: "worker-a", scope: SCOPE, request: {
      schemaVersion: SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION,
      leaseId: registered.registration.lease.leaseId,
      status: "ready",
      capabilityKeys: registered.registration.capabilityKeys
    } });

    assert.equal((await heartbeat()).accepted, true);
    await assert.rejects(() => service.heartbeat({ actor: "other", workerId: "worker-a", scope: SCOPE, request: {
      schemaVersion: SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION,
      leaseId: "registration-lease",
      status: "ready",
      capabilityKeys: registered.registration.capabilityKeys
    } }), /different principal/);
  });

  it("keeps API-key rotation on the stable service principal while fencing the superseded lease", async () => {
    const stores = createMemorySimulationWorkerStores();
    let clock = T0;
    let sequence = 0;
    const service = createSimulationWorkerRegistrationService({
      registrations: stores.registrations,
      now: () => clock,
      leaseId: () => `registration-lease-${++sequence}`
    });
    const beforeRotation = await service.register({
      actor: "svc-worker",
      request: registrationRequest("worker-a"),
      scope: SCOPE
    });
    clock = "2026-07-23T00:00:05.000Z";
    const afterRotation = await service.register({
      actor: "svc-worker",
      request: registrationRequest("worker-a"),
      scope: SCOPE
    });

    assert.equal(afterRotation.registration.principalId, beforeRotation.registration.principalId);
    assert.notEqual(afterRotation.registration.lease.leaseId, beforeRotation.registration.lease.leaseId);
    await assert.rejects(() => service.heartbeat({
      actor: "svc-worker",
      workerId: "worker-a",
      scope: SCOPE,
      request: {
        schemaVersion: SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION,
        leaseId: beforeRotation.registration.lease.leaseId,
        status: "ready",
        capabilityKeys: beforeRotation.registration.capabilityKeys
      }
    }), /registration lease does not match/);
    assert.equal((await service.heartbeat({
      actor: "svc-worker",
      workerId: "worker-a",
      scope: SCOPE,
      request: {
        schemaVersion: SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION,
        leaseId: afterRotation.registration.lease.leaseId,
        status: "ready",
        capabilityKeys: afterRotation.registration.capabilityKeys
      }
    })).accepted, true);
  });

  it("publishes a keyset page and global health summary", async () => {
    const stores = createMemorySimulationWorkerStores();
    let clock = T0;
    let sequence = 0;
    const service = createSimulationWorkerRegistrationService({ registrations: stores.registrations, now: () => clock, leaseId: () => `lease-${++sequence}` });
    for (const workerId of ["worker-a", "worker-b", "worker-c"]) await service.register({ actor: `svc-${workerId}`, request: registrationRequest(workerId), scope: SCOPE });
    clock = "2026-07-23T00:02:00.000Z";
    const first = await service.list({ limit: 2, scope: SCOPE });
    const second = await service.list({ afterWorkerId: first.page.nextCursor?.workerId, limit: 2, scope: SCOPE });

    assert.deepEqual(first.items.map((item) => item.workerId), ["worker-a", "worker-b"]);
    assert.equal(first.page.nextCursor?.workerId, "worker-b");
    assert.deepEqual(second.items.map((item) => item.workerId), ["worker-c"]);
    assert.deepEqual(first.summary, { total: 3, ready: 0, draining: 0, blocked: 0, expired: 3 });
  });
});

function registrationRequest(workerId: string) {
  return {
    schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
    workerId,
    workerVersion: "1.0.0",
    capabilities: [capability()],
    maxConcurrency: 2,
    poolId: "resilience"
  };
}

function capability(): SimulationWorkerProfileCapability {
  return {
    schemaVersion: SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
    profileId: "profile/v1",
    profileVersion: "1",
    manifestDigest: "sha256:manifest",
    executionInputSchemaVersion: "execution/v1",
    exchangeInputSchemaVersion: "exchange/v1",
    projectionSchemaVersion: "projection/v1",
    rulePack: { id: "rule-pack", version: "1" }
  };
}
