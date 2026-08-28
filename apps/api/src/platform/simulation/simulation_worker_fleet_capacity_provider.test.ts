import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GovernedExternalTaskRunRecord } from "#shared";
import {
  reconcileSimulationWorkerFleetCapacity,
  SimulationCapacityProviderError,
  validateSimulationWorkerFleetCapacityCompletion,
  type SimulationCapacityProviderAdapter
} from "./simulation_worker_fleet_capacity_provider.js";

const NOW = "2026-07-23T03:00:00.000Z";

describe("Simulation Worker Fleet capacity provider reconciler", () => {
  it("applies once with CAS and the immutable client token, then reconciles observed state", async () => {
    let slots = 2;
    let applies = 0;
    const adapter = provider({
      observe: async () => state(slots),
      apply: async (input) => {
        applies += 1;
        assert.equal(input.clientToken, "intent-one");
        assert.equal(input.expectedObservedSlots, 2);
        assert.equal(input.expectedRevision, "revision-2");
        return { acceptedAt: NOW, operationId: "operation-one", providerRequestId: "request-one" };
      }
    });
    const first = await reconcileSimulationWorkerFleetCapacity({ adapter, run: capacityRun(), now: () => NOW });
    assert.equal(first.status, "pending");
    assert.equal(first.result.phase, "apply_accepted");
    slots = 4;
    const second = await reconcileSimulationWorkerFleetCapacity({ adapter, run: capacityRun(), priorReceipt: first.result, now: () => NOW });
    assert.equal(second.status, "succeeded");
    assert.equal(second.result.phase, "reconciled");
    assert.equal(applies, 1);
  });

  it("treats already-observed desired capacity as idempotent success", async () => {
    let applies = 0;
    const result = await reconcileSimulationWorkerFleetCapacity({
      adapter: provider({ observe: async () => state(4), apply: async () => { applies += 1; throw new Error("not expected"); } }),
      run: capacityRun(),
      now: () => NOW
    });
    assert.equal(result.status, "succeeded");
    assert.equal(result.result.phase, "already_reconciled");
    assert.equal(applies, 0);
  });

  it("fails without mutation when expected and observed capacity differ", async () => {
    let applies = 0;
    const result = await reconcileSimulationWorkerFleetCapacity({
      adapter: provider({ observe: async () => state(3), apply: async () => { applies += 1; throw new Error("not expected"); } }),
      run: capacityRun(),
      now: () => NOW
    });
    assert.equal(result.status, "failed");
    if (result.status === "failed") assert.equal(result.retryable, false);
    assert.equal(result.result.phase, "precondition_failed");
    assert.equal(applies, 0);
  });

  it("never calls the provider for an expired intent", async () => {
    let observes = 0;
    const run = capacityRun();
    run.parameters.validUntil = NOW;
    const result = await reconcileSimulationWorkerFleetCapacity({
      adapter: provider({ observe: async () => { observes += 1; return state(2); } }),
      run,
      now: () => NOW
    });
    assert.equal(result.status, "failed");
    assert.equal(result.result.phase, "expired");
    assert.equal(observes, 0);
  });

  it("preserves provider retryability classification", async () => {
    const result = await reconcileSimulationWorkerFleetCapacity({
      adapter: provider({ observe: async () => { throw new SimulationCapacityProviderError("provider throttled", true); } }),
      run: capacityRun(),
      now: () => NOW
    });
    assert.equal(result.status, "failed");
    if (result.status === "failed") assert.equal(result.retryable, true);
    assert.equal(result.result.phase, "provider_failed");
  });

  it("accepts only an observed, digest-bound success receipt", async () => {
    const run = capacityRun();
    const reconciled = await reconcileSimulationWorkerFleetCapacity({
      adapter: provider({ observe: async () => state(4) }),
      run,
      now: () => NOW
    });
    assert.equal(reconciled.status, "succeeded");
    validateSimulationWorkerFleetCapacityCompletion(run, {
      workerId: "worker-one",
      leaseToken: "lease-one",
      status: "succeeded",
      result: { ...reconciled.result }
    });
    assert.throws(() => validateSimulationWorkerFleetCapacityCompletion(run, {
      workerId: "worker-one",
      leaseToken: "lease-one",
      status: "succeeded",
      result: { ...reconciled.result, requestDigest: `sha256:${"f".repeat(64)}` }
    }), /immutable approved intent/);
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
    createdAt: NOW,
    updatedAt: NOW,
    queuedAt: NOW,
    startedAt: NOW,
    workerId: "worker-one",
    leaseToken: "lease-one",
    leaseUntil: "2026-07-23T03:02:00.000Z"
  };
}

function state(slots: number) {
  return { observedSlots: slots, readySlots: slots, observedAt: NOW, revision: `revision-${slots}` };
}

function provider(overrides: {
  observe?: SimulationCapacityProviderAdapter["observe"];
  apply?: SimulationCapacityProviderAdapter["applyDesiredCapacity"];
}): SimulationCapacityProviderAdapter {
  return {
    name: "test-provider",
    observe: overrides.observe ?? (async () => state(2)),
    applyDesiredCapacity: overrides.apply ?? (async () => ({ acceptedAt: NOW, operationId: "operation-one" }))
  };
}
