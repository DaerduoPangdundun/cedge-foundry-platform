import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationWorkerCoordinatorDecision } from "./simulation_worker_coordinator.js";
import { SimulationServiceError } from "./simulation_errors.js";
import {
  applySimulationWorkerDecisionToJob,
  cancelSimulationWorkerJob,
  expireSimulationWorkerJob,
  leaseSimulationWorkerJob,
  releaseSimulationWorkerJobLease,
  type SimulationWorkerJobRecord
} from "./simulation_worker_job_lifecycle.js";

describe("simulation worker job lifecycle helper", () => {
  it("leases queued jobs and increments attempt", () => {
    const leased = leaseSimulationWorkerJob(jobFixture(), leaseRequest());

    assert.equal(leased.status, "leased");
    assert.equal(leased.attempt, 1);
    assert.equal(leased.leaseOwner, "worker-one");
    assert.equal(leased.leaseToken, "lease-one");
  });

  it("leases retry_wait jobs and increments attempt", () => {
    const leased = leaseSimulationWorkerJob(jobFixture({
      attempt: 1,
      status: "retry_wait"
    }), leaseRequest());

    assert.equal(leased.status, "leased");
    assert.equal(leased.attempt, 2);
  });

  it("releases an undelivered lease without consuming an attempt", () => {
    const released = releaseSimulationWorkerJobLease(leasedJob(), {
      lastError: "execution context is incomplete",
      leaseToken: "lease-one",
      now: T1
    });

    assert.equal(released.status, "queued");
    assert.equal(released.attempt, 0);
    assert.equal(released.leaseOwner, undefined);
    assert.equal(released.leaseToken, undefined);
    assert.equal(released.leaseExpiresAt, undefined);
    assert.equal(released.lastError, "execution context is incomplete");
  });

  it("does not release a lease owned by another claim", () => {
    assertLifecycleError(
      () => releaseSimulationWorkerJobLease(leasedJob(), {
        lastError: "execution context is incomplete",
        leaseToken: "wrong-token",
        now: T1
      }),
      "simulation worker job lease token mismatch"
    );
  });

  it("rejects terminal jobs before leasing", () => {
    assertLifecycleError(
      () => leaseSimulationWorkerJob(jobFixture({ status: "succeeded" }), leaseRequest()),
      "simulation worker job is not leaseable"
    );
    assertLifecycleError(
      () => leaseSimulationWorkerJob(jobFixture({ status: "cancelled" }), leaseRequest()),
      "simulation worker job is not leaseable"
    );
  });

  it("maps ready and duplicate decisions to succeeded terminal jobs", () => {
    const ready = applySimulationWorkerDecisionToJob(leasedJob(), readyDecision(), T1);
    const duplicate = applySimulationWorkerDecisionToJob(leasedJob(), alreadyCommittedDecision(), T1);

    assert.equal(ready.status, "succeeded");
    assert.equal(ready.outputHash, "sha256:out");
    assert.equal(ready.completedAt, T1);
    assert.equal(ready.leaseToken, "lease-one");
    assert.equal(duplicate.status, "succeeded");
  });

  it("maps failed worker results to retry_wait while attempts remain", () => {
    const retried = applySimulationWorkerDecisionToJob(leasedJob({
      attempt: 1,
      maxAttempts: 2
    }), failedResultDecision(), T1);

    assert.equal(retried.status, "retry_wait");
    assert.equal(retried.outputHash, "sha256:out");
    assert.equal(retried.lastError, "worker result failed");
  });

  it("maps failed worker results to failed when attempts are exhausted", () => {
    const failed = applySimulationWorkerDecisionToJob(leasedJob({
      attempt: 2,
      maxAttempts: 2
    }), failedResultDecision(), T1);

    assert.equal(failed.status, "failed");
    assert.equal(failed.completedAt, T1);
    assert.equal(failed.lastError, "worker result failed");
  });

  it("maps conflicts to terminal conflict jobs", () => {
    const conflicted = applySimulationWorkerDecisionToJob(leasedJob(), conflictDecision(), T1);

    assert.equal(conflicted.status, "conflict");
    assert.equal(conflicted.outputHash, "sha256:out");
    assert.equal(conflicted.lastError, "hash_mismatch");
  });

  it("keeps not_ready decisions retryable", () => {
    const retry = applySimulationWorkerDecisionToJob(leasedJob({
      attempt: 1,
      maxAttempts: 3
    }), notReadyDecision(), T1);

    assert.equal(retry.status, "retry_wait");
    assert.equal(retry.lastError, "worker result is not ready");
  });

  it("does not let terminal jobs transition again", () => {
    assertLifecycleError(
      () => applySimulationWorkerDecisionToJob(jobFixture({ status: "succeeded" }), readyDecision(), T1),
      "simulation worker job is not leased"
    );
    assertLifecycleError(
      () => cancelSimulationWorkerJob(jobFixture({ status: "failed" }), T1),
      "terminal simulation worker job cannot transition"
    );
  });

  it("expires only active jobs", () => {
    const expired = expireSimulationWorkerJob(jobFixture({ status: "retry_wait" }), T1);

    assert.equal(expired.status, "expired");
    assertLifecycleError(
      () => expireSimulationWorkerJob(jobFixture({ status: "succeeded" }), T1),
      "terminal simulation worker job cannot expire"
    );
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:00:01.000Z";
const T2 = "2026-06-25T00:01:00.000Z";

function assertLifecycleError(run: () => unknown, message: string): void {
  assert.throws(
    run,
    (error: unknown) => {
      assert.ok(error instanceof SimulationServiceError);
      assert.equal(error.status, 409);
      assert.equal(error.message, message);
      return true;
    }
  );
}

function leaseRequest() {
  return {
    leaseExpiresAt: T2,
    leaseOwner: "worker-one",
    leaseToken: "lease-one",
    now: T1
  };
}

function jobFixture(patch: Partial<SimulationWorkerJobRecord> = {}): SimulationWorkerJobRecord {
  return {
    attempt: 0,
    createdAt: T0,
    jobId: "job-one",
    maxAttempts: 2,
    runId: "run-one",
    status: "queued",
    tickIndex: 1,
    updatedAt: T0,
    ...patch
  };
}

function leasedJob(patch: Partial<SimulationWorkerJobRecord> = {}): SimulationWorkerJobRecord {
  return {
    ...jobFixture({
      attempt: 1,
      leaseExpiresAt: T2,
      leaseOwner: "worker-one",
      leaseToken: "lease-one",
      status: "leased"
    }),
    ...patch
  };
}

function readyDecision(): SimulationWorkerCoordinatorDecision {
  return {
    kind: "ready_to_commit",
    outputHash: "sha256:out",
    runnerOutput: {
      diagnostics: [],
      events: [],
      metrics: [],
      statePatches: []
    },
    runId: "run-one",
    tickIndex: 1
  };
}

function alreadyCommittedDecision(): SimulationWorkerCoordinatorDecision {
  return {
    kind: "already_committed",
    outputHash: "sha256:out",
    runId: "run-one",
    tickIndex: 1
  };
}

function conflictDecision(): SimulationWorkerCoordinatorDecision {
  return {
    kind: "conflict",
    outputHash: "sha256:out",
    reason: "hash_mismatch",
    runId: "run-one",
    tickIndex: 1
  };
}

function failedResultDecision(): SimulationWorkerCoordinatorDecision {
  return {
    kind: "failed_result",
    outputHash: "sha256:out",
    runnerOutput: {
      diagnostics: ["worker failed"],
      events: [],
      metrics: [],
      statePatches: []
    },
    runId: "run-one",
    tickIndex: 1
  };
}

function notReadyDecision(): SimulationWorkerCoordinatorDecision {
  return {
    currentTick: 0,
    kind: "not_ready",
    outputHash: "sha256:out",
    reason: "future_tick",
    runId: "run-one",
    tickIndex: 1
  };
}
