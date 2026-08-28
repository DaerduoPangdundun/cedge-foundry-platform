import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NormalizedSimulationWorkerResultEnvelope } from "./simulation_worker_contract.js";
import type {
  SimulationWorkerCoordinatorDecision,
  SimulationWorkerReadyToCommitDecision
} from "./simulation_worker_coordinator.js";
import type { SimulationWorkerJobRecord } from "./simulation_worker_job_lifecycle.js";
import {
  SIMULATION_WORKER_FLEET_OBSERVATION_SCHEMA_VERSION,
  SIMULATION_WORKER_FLEET_TELEMETRY_RETENTION_SCHEMA_VERSION,
  SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
  type SimulationWorkerFleetAlert,
  type SimulationWorkerFleetObservation
} from "#shared/simulation";
import {
  createSimulationWorkerResultRecord,
  type SimulationWorkerResultRecord,
  type SimulationWorkerStores
} from "./simulation_worker_store.js";

interface SimulationWorkerStoreContractSuiteOptions {
  createStores: () => Promise<SimulationWorkerStores> | SimulationWorkerStores;
  name: string;
  resetStores?: () => Promise<void>;
  skip?: boolean | string;
}

export function runSimulationWorkerStoreContractSuite(
  options: SimulationWorkerStoreContractSuiteOptions
): void {
  describe(`${options.name} worker store contract`, { skip: options.skip }, () => {
    async function freshStores(): Promise<SimulationWorkerStores> {
      await options.resetStores?.();
      return await options.createStores();
    }

    it("creates and leases jobs by explicit job id", async () => {
      const stores = await freshStores();

      await stores.jobs.createJob(jobFixture());
      const leased = await stores.jobs.leaseJob("job-one", leaseRequest());

      assert.equal(leased.status, "leased");
      assert.equal(leased.attempt, 1);
      assert.equal(leased.leaseOwner, "worker-one");

      assert.deepEqual(
        (await stores.jobs.listJobs({ status: "leased" }, 10)).map((job) => job.jobId),
        ["job-one"]
      );
      assert.deepEqual(
        (await stores.jobs.listJobs({ status: ["queued", "leased"] }, 10)).map((job) => job.jobId),
        ["job-one"]
      );

      await assert.rejects(
        () => stores.jobs.leaseJob("missing-job", leaseRequest()),
        /simulation worker job not found/
      );
    });

    it("claims the oldest available queued or retry_wait job through the normal lease transition", async () => {
      const stores = await freshStores();
      await stores.jobs.createJob(jobFixture({
        createdAt: T1,
        jobId: "job-later"
      }));
      await stores.jobs.createJob(jobFixture({
        createdAt: T0,
        jobId: "job-oldest"
      }));
      await stores.jobs.createJob(jobFixture({
        attempt: 2,
        jobId: "job-exhausted",
        maxAttempts: 2
      }));
      await stores.jobs.createJob(jobFixture({
        jobId: "job-leased",
        status: "leased"
      }));

      const claimed = await stores.jobs.claimNextJob({}, leaseRequest());
      const second = await stores.jobs.claimNextJob({}, leaseRequest({
        leaseOwner: "worker-two",
        leaseToken: "lease-token-two"
      }));

      assert.equal(claimed?.jobId, "job-oldest");
      assert.equal(claimed?.status, "leased");
      assert.equal(claimed?.attempt, 1);
      assert.equal(claimed?.leaseOwner, "worker-one");
      assert.equal(second?.jobId, "job-later");
      assert.equal((await stores.jobs.getJob("job-exhausted"))?.status, "queued");
      assert.equal((await stores.jobs.getJob("job-leased"))?.status, "leased");
    });

    it("enforces registration-declared worker concurrency at claim time", async () => {
      const stores = await freshStores();
      await stores.jobs.createJob(jobFixture({ jobId: "job-one" }));
      await stores.jobs.createJob(jobFixture({ jobId: "job-two", createdAt: T1 }));
      const first = await stores.jobs.claimNextJob({}, leaseRequest({ maxConcurrency: 1 }));
      const saturated = await stores.jobs.claimNextJob({}, leaseRequest({
        leaseOwner: "worker-one",
        leaseToken: "lease-token-two",
        maxConcurrency: 1
      }));
      const afterExpiry = await stores.jobs.claimNextJob({}, leaseRequest({
        leaseOwner: "worker-one",
        leaseToken: "lease-token-three",
        now: T3,
        maxConcurrency: 1
      }));

      assert.equal(first?.jobId, "job-one");
      assert.equal(saturated, null);
      assert.equal(afterExpiry?.jobId, "job-two");
    });

    it("atomically releases only the matching undelivered lease", async () => {
      const stores = await freshStores();
      await stores.jobs.createJob(jobFixture());
      await stores.jobs.claimNextJob({}, leaseRequest());

      await assert.rejects(
        () => stores.jobs.releaseJobLease("job-one", {
          lastError: "context failed",
          leaseToken: "wrong-token",
          now: T2
        }),
        /lease token mismatch/
      );
      const released = await stores.jobs.releaseJobLease("job-one", {
        lastError: "context failed",
        leaseToken: "lease-token-one",
        now: T2
      });

      assert.equal(released.status, "queued");
      assert.equal(released.attempt, 0);
      assert.equal(released.leaseToken, undefined);
      assert.equal((await stores.jobs.getJob("job-one"))?.status, "queued");
    });

    it("persists project-scoped worker registrations with optimistic concurrency and health totals", async () => {
      const stores = await freshStores();
      const scope = { organizationId: "org-a", spaceId: "space-a", projectId: "project-a" };
      const registration = registrationFixture();
      await stores.registrations.putRegistration(registration, undefined, scope);
      await assert.rejects(
        () => stores.registrations.putRegistration({ ...registration, updatedAt: T2 }, T0, scope),
        /changed concurrently/
      );
      await stores.registrations.putRegistration({ ...registration, status: "draining", updatedAt: T2 }, T1, scope);

      assert.deepEqual((await stores.registrations.listRegistrationPage({ limit: 10 }, scope)).map((item) => item.workerId), ["worker-one"]);
      assert.deepEqual(await stores.registrations.summarizeRegistrations(T2, scope), {
        total: 1, ready: 0, draining: 1, blocked: 0, expired: 0
      });
      assert.equal(await stores.registrations.getRegistration("worker-one", { ...scope, projectId: "other-project" }), null);
    });

    it("reports exact project-scoped fleet capacity, queue pressure, and orphaned leases", async () => {
      const stores = await freshStores();
      const scope = { organizationId: "org-a", spaceId: "space-a", projectId: "project-a" };
      await stores.registrations.putRegistration({
        ...registrationFixture(),
        maxConcurrency: 2
      }, undefined, scope);
      await stores.registrations.putRegistration({
        ...registrationFixture(),
        workerId: "worker-expired",
        lease: { ...registrationFixture().lease, leaseId: "expired-lease", expiresAt: T1 }
      }, undefined, scope);
      await stores.jobs.createJob(jobFixture({ jobId: "job-active", projectId: "project-a" }), scope);
      await stores.jobs.leaseJob("job-active", leaseRequest({ leaseExpiresAt: T4 }), scope);
      await stores.jobs.createJob(jobFixture({ jobId: "job-orphan", projectId: "project-a" }), scope);
      await stores.jobs.leaseJob("job-orphan", leaseRequest({
        leaseExpiresAt: T4,
        leaseOwner: "worker-missing",
        leaseToken: "orphan-token"
      }), scope);
      await stores.jobs.createJob(jobFixture({ jobId: "job-queued", projectId: "project-a" }), scope);
      await stores.jobs.createJob(jobFixture({ jobId: "job-other-project", projectId: "project-b" }), {
        ...scope,
        projectId: "project-b"
      });

      const snapshot = await stores.operations.snapshot({ limit: 10, now: T2 }, scope);

      assert.equal(snapshot.projectId, "project-a");
      assert.deepEqual(snapshot.summary.registrations, {
        total: 2, ready: 1, draining: 0, blocked: 0, expired: 1
      });
      assert.deepEqual(snapshot.summary.capacity, {
        declaredSlots: 2,
        activeLeases: 2,
        availableSlots: 1,
        pools: 1,
        saturatedWorkers: 0,
        orphanedActiveLeases: 1
      });
      assert.equal(snapshot.summary.jobs.queued, 1);
      assert.equal(snapshot.summary.jobs.leased, 2);
      assert.equal(snapshot.summary.jobs.claimable, 1);
      assert.equal(snapshot.summary.jobs.activeLeases, 2);
      assert.equal(snapshot.summary.jobs.staleLeases, 0);
      assert.equal(snapshot.items.find((worker) => worker.workerId === "worker-one")?.utilizationPercent, 50);
      assert.equal(snapshot.items.find((worker) => worker.workerId === "worker-expired")?.availableSlots, 0);
      assert.deepEqual(
        (await stores.jobs.listJobs({}, 20, scope)).map((job) => job.jobId),
        ["job-active", "job-orphan", "job-queued"]
      );
    });

    it("claims jobs by run scenario and tick filters without touching unrelated jobs", async () => {
      const stores = await freshStores();
      await stores.jobs.createJob(jobFixture({
        jobId: "job-other-run",
        runId: "run-two"
      }));
      await stores.jobs.createJob(jobFixture({
        jobId: "job-other-scenario",
        scenarioId: "scenario-two"
      }));
      await stores.jobs.createJob(jobFixture({
        jobId: "job-other-tick",
        tickIndex: 2
      }));
      await stores.jobs.createJob(jobFixture({
        jobId: "job-match"
      }));

      const claimed = await stores.jobs.claimNextJob({
        runId: "run-one",
        scenarioId: "scenario-one",
        tickIndex: 1
      }, leaseRequest());
      const missing = await stores.jobs.claimNextJob({ runId: "missing-run" }, leaseRequest());

      assert.equal(claimed?.jobId, "job-match");
      assert.equal(missing, null);
      assert.equal((await stores.jobs.getJob("job-other-run"))?.status, "queued");
      assert.equal((await stores.jobs.getJob("job-other-scenario"))?.status, "queued");
      assert.equal((await stores.jobs.getJob("job-other-tick"))?.status, "queued");
    });

    it("skips incompatible Profile-bound jobs without starving a compatible job", async () => {
      const stores = await freshStores();
      await stores.jobs.createJob(jobFixture({
        createdAt: T0,
        jobId: "job-incompatible-oldest",
        requiredCapabilityKeys: ["capability-alpha"]
      }));
      await stores.jobs.createJob(jobFixture({
        createdAt: T1,
        jobId: "job-compatible-later",
        requiredCapabilityKeys: ["capability-beta"]
      }));

      const claimed = await stores.jobs.claimNextJob({
        capabilityKeys: ["capability-beta"]
      }, leaseRequest());
      const noLegacyClaim = await stores.jobs.claimNextJob({}, leaseRequest({
        leaseOwner: "legacy-worker",
        leaseToken: "legacy-token"
      }));

      assert.equal(claimed?.jobId, "job-compatible-later");
      assert.equal(noLegacyClaim, null);
      assert.equal((await stores.jobs.getJob("job-incompatible-oldest"))?.status, "queued");
    });

    it("never claims a worker job outside the authorized project scope", async () => {
      const stores = await freshStores();
      await stores.jobs.createJob(jobFixture({
        createdAt: T0,
        jobId: "job-project-b-oldest",
        projectId: "project-b"
      }));
      await stores.jobs.createJob(jobFixture({
        createdAt: T1,
        jobId: "job-project-a",
        projectId: "project-a"
      }));

      const claimed = await stores.jobs.claimNextJob({}, leaseRequest(), { projectId: "project-a" });

      assert.equal(claimed?.jobId, "job-project-a");
      assert.equal((await stores.jobs.getJob("job-project-b-oldest"))?.status, "queued");
      assert.equal(await stores.jobs.getJob("job-project-b-oldest", { projectId: "project-a" }), null);
      await assert.rejects(
        () => stores.jobs.leaseJob("job-project-b-oldest", leaseRequest(), { projectId: "project-a" }),
        /job not found/
      );
    });

    it("keeps job ids unique and returns defensive copies", async () => {
      const stores = await freshStores();
      const created = await stores.jobs.createJob(jobFixture());

      created.status = "failed";
      assert.equal((await stores.jobs.getJob("job-one"))?.status, "queued");

      await assert.rejects(
        () => stores.jobs.createJob(jobFixture()),
        /simulation worker job already exists/
      );
    });

    it("isolates identical job and result ids by tenant scope", async () => {
      const stores = await freshStores();
      const tenantA = { organizationId: "org-a", spaceId: "space-a" };
      const tenantB = { organizationId: "org-b", spaceId: "space-b" };

      await stores.jobs.createJob(jobFixture({ runId: "run-a" }), tenantA);
      await stores.jobs.createJob(jobFixture({ runId: "run-b" }), tenantB);

      assert.equal((await stores.jobs.getJob("job-one", tenantA))?.runId, "run-a");
      assert.equal((await stores.jobs.getJob("job-one", tenantB))?.runId, "run-b");

      await stores.results.createResult(resultRecord({
        result: normalizedResult({ runId: "run-a" })
      }), tenantA);
      await stores.results.createResult(resultRecord({
        result: normalizedResult({ runId: "run-b" })
      }), tenantB);

      assert.equal((await stores.results.getResult("result-one", tenantA))?.runId, "run-a");
      assert.equal((await stores.results.getResult("result-one", tenantB))?.runId, "run-b");
      assert.equal((await stores.results.listPendingCommit(10, tenantA)).length, 1);
      assert.equal((await stores.results.listPendingCommit(10, tenantB)).length, 1);

      await stores.results.markResultCommitted("result-one", T3, tenantA);
      assert.equal((await stores.results.getResult("result-one", tenantA))?.status, "committed");
      assert.equal((await stores.results.getResult("result-one", tenantB))?.status, "pending_commit");
    });

    it("applies coordinator decisions through the job lifecycle helper", async () => {
      const stores = await freshStores();
      await stores.jobs.createJob(jobFixture());
      await stores.jobs.leaseJob("job-one", leaseRequest());

      const updated = await stores.jobs.applyDecisionToJob("job-one", readyDecision(), T2);

      assert.equal(updated.status, "succeeded");
      assert.equal(updated.outputHash, "sha256:one");
      assert.equal(updated.completedAt, T2);

      await assert.rejects(
        () => stores.jobs.applyDecisionToJob("job-one", readyDecision(), T2),
        /simulation worker job is not leased/
      );
    });

    it("creates result records from coordinator decisions without full ledger output", () => {
      const record = createSimulationWorkerResultRecord({
        createdAt: T2,
        decision: readyDecision(),
        result: normalizedResult({
          events: [{ eventType: "city.zone.updated", payload: { population: 42 } }],
          metrics: [{ metricKey: "city.population", metricValue: 42 }],
          statePatches: [{ objectTypeId: "city_zone", objectId: "zone-one", state: { population: 42 } }]
        }),
        resultId: "result-one"
      }) as SimulationWorkerResultRecord & Record<string, unknown>;

      assert.equal(record.status, "pending_commit");
      assert.equal(record.decisionKind, "ready_to_commit");
      assert.equal(record.outputHash, "sha256:one");
      assert.equal(Object.hasOwn(record, "events"), false);
      assert.equal(Object.hasOwn(record, "metrics"), false);
      assert.equal(Object.hasOwn(record, "statePatches"), false);
    });

    it("rejects result records when the decision does not match the worker result", () => {
      assert.throws(
        () => createSimulationWorkerResultRecord({
          createdAt: T2,
          decision: {
            ...readyDecision(),
            tickIndex: 2
          },
          result: normalizedResult(),
          resultId: "result-one"
        }),
        /simulation worker result decision mismatch/
      );
    });

    it("stores worker results idempotently by run tick and output hash", async () => {
      const stores = await freshStores();
      const record = resultRecord();

      const created = await stores.results.createResult(record);
      const duplicate = await stores.results.createResult({
        ...record,
        createdAt: T3,
        resultId: "result-duplicate"
      });
      const byHash = await stores.results.getResultByOutputHash("run-one", 1, "sha256:one");

      assert.equal(created.resultId, "result-one");
      assert.equal(duplicate.resultId, "result-one");
      assert.equal(byHash?.resultId, "result-one");
    });

    it("rejects reused result ids with different output evidence", async () => {
      const stores = await freshStores();
      await stores.results.createResult(resultRecord());

      await assert.rejects(
        () => stores.results.createResult({
          ...resultRecord(),
          outputHash: "sha256:two"
        }),
        /simulation worker result id conflict/
      );
    });

    it("marks only pending commit results as committed", async () => {
      const stores = await freshStores();
      await stores.results.createResult(resultRecord());

      const committed = await stores.results.markResultCommitted("result-one", T3);
      const secondCommit = await stores.results.markResultCommitted("result-one", T4);

      assert.equal(committed.status, "committed");
      assert.equal(committed.committedAt, T3);
      assert.equal(secondCommit.committedAt, T3);

      await stores.results.createResult(resultRecord({
        decision: failedDecision(),
        result: normalizedResult({ outputHash: "sha256:failed", status: "failed" }),
        resultId: "result-failed"
      }));

      await assert.rejects(
        () => stores.results.markResultCommitted("result-failed", T4),
        /simulation worker result cannot be marked committed/
      );
    });

    it("lists pending commit results without claiming or committing them", async () => {
      const stores = await freshStores();
      await stores.results.createResult(resultRecord({
        resultId: "result-two",
        result: normalizedResult({ jobId: "job-two", outputHash: "sha256:two" })
      }));
      await stores.results.createResult(resultRecord());
      await stores.results.createResult(resultRecord({
        decision: failedDecision(),
        result: normalizedResult({ outputHash: "sha256:failed", status: "failed" }),
        resultId: "result-failed"
      }));

      const firstPage = await stores.results.listPendingCommit(1);
      const pending = await stores.results.listPendingCommit(10);

      firstPage[0]!.status = "failed";
      assert.deepEqual(firstPage.map((result) => result.resultId), ["result-one"]);
      assert.deepEqual(pending.map((result) => result.resultId), ["result-one", "result-two"]);
      assert.equal((await stores.results.getResult("result-one"))?.status, "pending_commit");

      await stores.results.markResultCommitted("result-one", T4);

      assert.deepEqual(
        (await stores.results.listPendingCommit(10)).map((result) => result.resultId),
        ["result-two"]
      );
    });

    it("filters result lists and returns defensive copies", async () => {
      const stores = await freshStores();
      const created = await stores.results.createResult(resultRecord());
      await stores.results.createResult(resultRecord({
        result: normalizedResult({ jobId: "job-two", outputHash: "sha256:two" }),
        resultId: "result-two"
      }));

      created.status = "failed";
      assert.equal((await stores.results.getResult("result-one"))?.status, "pending_commit");
      assert.deepEqual(
        (await stores.results.listResultsForJob("job-one", 10)).map((result) => result.resultId),
        ["result-one"]
      );
      assert.deepEqual(
        (await stores.results.listResultsForTick("run-one", 1, 1)).map((result) => result.resultId),
        ["result-one"]
      );
    });

    it("persists bounded fleet observations and exact alert lifecycle transitions by project", async () => {
      const stores = await freshStores();
      const retention = {
        schemaVersion: SIMULATION_WORKER_FLEET_TELEMETRY_RETENTION_SCHEMA_VERSION,
        observationRetentionDays: 7,
        alertEventRetentionDays: 30,
        maxObservationsPerProject: 3,
        maxAlertEventsPerProject: 10
      } as const;
      const projectA = { projectId: "project-a" };
      assert.equal((await stores.telemetry.recordObservation(observationFixture("observation-1", T1), retention, projectA)).transitions.length, 0);
      const alerts: SimulationWorkerFleetAlert[] = [{
        kind: "queue_without_capacity",
        severity: "critical",
        message: "No capacity.",
        observed: 2,
        threshold: 1
      }];
      const opened = await stores.telemetry.recordObservation(observationFixture("observation-2", T2, alerts), retention, projectA);
      assert.equal(opened.replayed, false);
      assert.deepEqual(opened.transitions.map((event) => event.action), ["opened"]);
      const replayed = await stores.telemetry.recordObservation(observationFixture("observation-2", T2, alerts), retention, projectA);
      assert.equal(replayed.replayed, true);
      assert.deepEqual(replayed.transitions, opened.transitions);
      assert.equal((await stores.telemetry.recordObservation(observationFixture("observation-3", T3, alerts), retention, projectA)).transitions.length, 0);
      const resolved = await stores.telemetry.recordObservation(observationFixture("observation-4", T4), retention, projectA);
      assert.deepEqual(resolved.transitions.map((event) => event.action), ["resolved"]);

      const history = await stores.telemetry.listObservations({ limit: 2 }, projectA);
      assert.deepEqual(history.observations.map((item) => item.observationId), ["observation-4", "observation-3"]);
      assert.deepEqual(history.nextCursor, { observedAt: T3, observationId: "observation-3" });
      assert.deepEqual(
        (await stores.telemetry.listAlertTransitions({ limit: 10 }, projectA)).events.map((event) => event.action),
        ["resolved", "opened"]
      );
      assert.equal((await stores.telemetry.listObservations({ limit: 10 }, { projectId: "project-b" })).observations.length, 0);
      await assert.rejects(
        () => stores.telemetry.recordObservation(observationFixture("observation-out-of-order", T3), retention, projectA),
        /observation time must advance/
      );
    });
  });
}

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:01:00.000Z";
const T2 = "2026-06-25T00:02:00.000Z";
const T3 = "2026-06-25T00:03:00.000Z";
const T4 = "2026-06-25T00:04:00.000Z";

function observationFixture(
  observationId: string,
  observedAt: string,
  alerts: SimulationWorkerFleetAlert[] = []
): SimulationWorkerFleetObservation {
  return {
    schemaVersion: SIMULATION_WORKER_FLEET_OBSERVATION_SCHEMA_VERSION,
    observationId,
    observedAt,
    projectId: "project-a",
    policy: {
      schemaVersion: "platform.simulation-worker-alert-policy/v1",
      thresholds: { claimableJobsWarning: 10, utilizationWarningPercent: 90 }
    },
    summary: {
      registrations: { total: 1, ready: 1, draining: 0, blocked: 0, expired: 0 },
      capacity: { declaredSlots: 1, activeLeases: 0, availableSlots: 1, pools: 1, saturatedWorkers: 0, orphanedActiveLeases: 0 },
      jobs: { queued: 0, leased: 0, retry_wait: 0, succeeded: 0, failed: 0, cancelled: 0, expired: 0, conflict: 0, claimable: 0, activeLeases: 0, staleLeases: 0 }
    },
    alerts
  };
}

function registrationFixture() {
  return {
    schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
    workerId: "worker-one",
    workerVersion: "1",
    principalId: "svc-worker",
    projectId: "project-a",
    status: "ready" as const,
    capabilities: [],
    capabilityKeys: [],
    lease: { leaseId: "registration-lease", expiresAt: T4, heartbeatIntervalSeconds: 30 },
    labels: {},
    pool: { poolId: "default", ownerPrincipalId: "svc-worker" },
    maxConcurrency: 1,
    registeredAt: T1,
    updatedAt: T1,
    lastHeartbeatAt: T1
  };
}

function jobFixture(patch: Partial<SimulationWorkerJobRecord> = {}): SimulationWorkerJobRecord {
  return {
    attempt: 0,
    createdAt: T0,
    inputHash: "sha256:input",
    jobId: "job-one",
    maxAttempts: 2,
    runId: "run-one",
    scenarioId: "scenario-one",
    status: "queued",
    tickIndex: 1,
    updatedAt: T0,
    ...patch
  };
}

function leaseRequest(patch: Partial<{
  leaseExpiresAt: string;
  leaseOwner: string;
  leaseToken: string;
  maxConcurrency: number;
  now: string;
}> = {}) {
  return {
    leaseExpiresAt: patch.leaseExpiresAt ?? T2,
    leaseOwner: patch.leaseOwner ?? "worker-one",
    leaseToken: patch.leaseToken ?? "lease-token-one",
    ...(patch.maxConcurrency === undefined ? {} : { maxConcurrency: patch.maxConcurrency }),
    now: patch.now ?? T1
  };
}

function resultRecord(patch: Partial<{
  decision: SimulationWorkerCoordinatorDecision;
  result: NormalizedSimulationWorkerResultEnvelope;
  resultId: string;
}> = {}): SimulationWorkerResultRecord {
  const result = patch.result ?? normalizedResult();
  return createSimulationWorkerResultRecord({
    createdAt: T2,
    decision: patch.decision ?? readyDecision({
      outputHash: result.outputHash,
      runId: result.runId,
      tickIndex: result.tickIndex
    }),
    result,
    resultId: patch.resultId ?? "result-one"
  });
}

function normalizedResult(
  patch: Partial<NormalizedSimulationWorkerResultEnvelope> = {}
): NormalizedSimulationWorkerResultEnvelope {
  return {
    diagnostics: [],
    events: [],
    jobId: "job-one",
    metrics: [],
    outputHash: "sha256:one",
    runId: "run-one",
    statePatches: [],
    status: "completed",
    tickIndex: 1,
    workerVersion: "worker-test",
    ...patch
  };
}

function readyDecision(
  patch: Partial<Pick<SimulationWorkerReadyToCommitDecision, "outputHash" | "runId" | "tickIndex">> = {}
): SimulationWorkerReadyToCommitDecision {
  return {
    kind: "ready_to_commit",
    outputHash: patch.outputHash ?? "sha256:one",
    runId: patch.runId ?? "run-one",
    runnerOutput: {
      diagnostics: [],
      events: [],
      metrics: [],
      statePatches: []
    },
    tickIndex: patch.tickIndex ?? 1
  };
}

function failedDecision(): SimulationWorkerCoordinatorDecision {
  return {
    kind: "failed_result",
    outputHash: "sha256:failed",
    runId: "run-one",
    runnerOutput: {
      diagnostics: [],
      events: [],
      metrics: [],
      statePatches: []
    },
    tickIndex: 1
  };
}
