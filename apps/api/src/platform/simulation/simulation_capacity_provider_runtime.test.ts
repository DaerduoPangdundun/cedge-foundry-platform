import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GovernedExternalTaskRunRecord } from "#shared";
import type { SimulationCapacityProviderTaskClient } from "./simulation_capacity_provider_task_client.js";
import { runSimulationCapacityProviderCycle } from "./simulation_capacity_provider_runtime.js";

describe("Simulation capacity provider runtime", () => {
  it("registers one-task capability, renews the lease, and completes only after observation converges", async () => {
    const calls: string[] = [];
    let slots = 2;
    const run = capacityRun();
    const client = {
      heartbeatWorker: async () => {
        calls.push("worker-heartbeat");
        return { ok: true, kind: "governed_external_task_worker_heartbeat", generatedAt: now(), worker: worker() };
      },
      claim: async () => {
        calls.push("claim");
        return { ok: true, kind: "governed_external_task_claim", generatedAt: now(), claimed: true, run };
      },
      heartbeat: async () => {
        calls.push("run-heartbeat");
        return { ok: true, kind: "governed_external_task_run", generatedAt: now(), run };
      },
      complete: async (_runId, request) => {
        calls.push(`complete:${request.status}`);
        assert.equal(request.result?.phase, "reconciled");
        return { ok: true, kind: "governed_external_task_run", generatedAt: now(), run: { ...run, status: "succeeded" } };
      }
    } as SimulationCapacityProviderTaskClient;
    const result = await runSimulationCapacityProviderCycle({
      adapter: {
        name: "test-provider",
        observe: async () => ({ observedSlots: slots, readySlots: slots, observedAt: now(), revision: `revision-${slots}` }),
        applyDesiredCapacity: async () => ({ acceptedAt: now(), operationId: "operation-one" })
      },
      client,
      workerId: "capacity-worker-one",
      workerVersion: "test/1",
      workerStartedAt: now(),
      leaseMs: 120_000,
      offlineAfterMs: 60_000,
      delay: async () => { slots = 4; },
      now
    });
    assert.equal(result.status, "processed");
    assert.deepEqual(calls, ["worker-heartbeat", "claim", "run-heartbeat", "worker-heartbeat", "complete:succeeded"]);
  });
});

function capacityRun(): GovernedExternalTaskRunRecord {
  return {
    kind: "governed_external_task_run",
    runId: "run-one",
    taskId: "platform.simulation-worker-fleet-capacity-change/v1",
    idempotencyKey: "intent-one",
    approvalId: "proposal-one",
    approvalSource: "write_proposal",
    status: "running",
    requestedBy: "requester",
    approvedBy: "approver",
    parameters: {
      kind: "simulation_worker_fleet_capacity_intent",
      schemaVersion: "platform.simulation-worker-fleet-capacity-handoff/v1",
      proposalId: "proposal-one",
      projectId: "project-one",
      intentId: "intent-one",
      currentSlots: 2,
      desiredSlots: 4,
      evidenceDigest: `sha256:${"b".repeat(64)}`,
      policyDigest: `sha256:${"c".repeat(64)}`,
      validUntil: "2026-07-23T03:03:00.000Z"
    },
    requestDigest: `sha256:${"a".repeat(64)}`,
    attempt: 1,
    maxAttempts: 3,
    createdAt: now(),
    updatedAt: now(),
    queuedAt: now(),
    startedAt: now(),
    workerId: "capacity-worker-one",
    leaseToken: "lease-one",
    leaseUntil: "2026-07-23T03:02:00.000Z"
  };
}

function worker() {
  return {
    kind: "governed_external_task_worker" as const,
    workerId: "capacity-worker-one",
    principalId: "principal-one",
    status: "online" as const,
    desiredState: "active" as const,
    supportedTaskIds: ["platform.simulation-worker-fleet-capacity-change/v1"],
    startedAt: now(),
    lastHeartbeatAt: now(),
    offlineAfterMs: 60_000,
    capacity: 1,
    activeRunCount: 1,
    availableCapacity: 0
  };
}

function now() { return "2026-07-23T03:00:00.000Z"; }
