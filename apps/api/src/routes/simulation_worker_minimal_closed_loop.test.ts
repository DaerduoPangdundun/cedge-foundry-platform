import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
  SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
  SIMULATION_WORKER_OWNER_HEADER,
  SIMULATION_WORKER_TOKEN_HEADER
} from "#shared/simulation";
import { PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE } from "../platform/identity/platform_auth.js";
import {
  authService,
  closedLoopRuntimeFixture,
  createScenarioAndRun,
  type ApiRequestOptions,
  type ApiResponse,
  type JsonObject,
  projectService,
  withSimulationApi,
  workerResultEnvelope
} from "./simulation_worker_closed_loop_test_helpers.js";

describe("simulation worker minimal closed loop", () => {
  it("runs create, enqueue, claim, callback, and readback through the route/runtime boundary", async () => {
    const runtime = closedLoopRuntimeFixture();

    await withSimulationApi(async ({ request }) => {
      const scenario = await request("/api/simulations/scenarios?projectId=project-one", {
        method: "POST",
        body: {
          name: "Minimal closed loop",
          profile: "throughput",
          scenarioId: "scenario-one"
        }
      });
      assert.equal(scenario.status, 200);
      assert.equal((scenario.body.scenario as JsonObject).scenarioId, "scenario-one");

      const run = await request("/api/simulations/scenarios/scenario-one/runs?projectId=project-one", {
        method: "POST",
        body: {
          clockMode: "manual",
          runId: "run-one"
        }
      });
      assert.equal(run.status, 200);
      assert.equal((run.body.run as JsonObject).currentTick, 0);

      const enqueue = await request("/api/simulation-runs/run-one/worker-jobs/enqueue?projectId=project-one", {
        method: "POST",
        body: {
          inputHash: "sha256:input",
          jobId: "job-one",
          rulePackId: "rule-pack-one"
        }
      });
      assert.equal(enqueue.status, 200);
      assert.equal((enqueue.body.job as JsonObject).status, "queued");

      const registration = await registerWorker(request, "worker-one");

      const claim = await request("/api/simulation-workers/jobs/claim?projectId=project-one", {
        method: "POST",
        body: {
          leaseMs: 60000,
          registrationLeaseId: registration.leaseId,
          runId: "run-one",
          tickIndex: 1,
          workerId: "worker-one"
        }
      });
      assert.equal(claim.status, 200);
      assert.equal(claim.body.claimed, true);
      assert.equal((claim.body.job as JsonObject).status, "leased");
      assert.equal(claim.body.leaseToken, "lease-token");

      const callback = await request(
        "/api/simulation-runs/run-one/worker-jobs/job-one/ticks/1/result?projectId=project-one",
        {
          method: "POST",
          headers: {
            [SIMULATION_WORKER_OWNER_HEADER]: "worker-one",
            [SIMULATION_WORKER_TOKEN_HEADER]: "lease-token"
          },
          body: workerResultEnvelope()
        }
      );
      assert.equal(callback.status, 200);
      assert.equal(callback.body.kind, "committed");
      assert.equal((callback.body.result as JsonObject).status, "committed");

      const jobQuery = await request(
        "/api/simulation-runs/run-one/worker-jobs?projectId=project-one&status=succeeded&tickIndex=1"
      );
      assert.equal(jobQuery.status, 200);
      const jobs = jobQuery.body.jobs as JsonObject[];
      assert.equal(jobs.length, 1);
      assert.equal(jobs[0]?.jobId, "job-one");
      assert.equal(jobs[0]?.outputHash, (callback.body.result as JsonObject).outputHash);

      const resultQuery = await request(
        `/api/simulation-runs/run-one/worker-results/${String((callback.body.result as JsonObject).resultId)}?projectId=project-one`
      );
      assert.equal(resultQuery.status, 200);
      assert.equal((resultQuery.body.result as JsonObject).jobId, "job-one");
      assert.equal((resultQuery.body.result as JsonObject).status, "committed");

      const replayQuery = await request(
        `/api/simulation-runs/run-one/worker-results/${String((callback.body.result as JsonObject).resultId)}/output-replay?projectId=project-one`
      );
      assert.equal(replayQuery.status, 200);
      assert.equal(replayQuery.body.kind, "simulation_worker_output_replay");
      assert.equal(replayQuery.body.resultId, (callback.body.result as JsonObject).resultId);
      assert.equal((replayQuery.body.outcome as JsonObject).kind, "skipped");

      const runReadback = await request("/api/simulation-runs/run-one?projectId=project-one");
      assert.equal(runReadback.status, 200);
      assert.equal((runReadback.body.run as JsonObject).currentTick, 1);
      assert.equal(((runReadback.body.run as JsonObject).ledger as JsonObject).authority, "backend_ledger");
      assert.equal(((runReadback.body.run as JsonObject).ledger as JsonObject).committedTicks, 1);
      assert.equal(((runReadback.body.run as JsonObject).ledger as JsonObject).lastCommittedTick, 1);

      const events = await request(
        "/api/simulation-runs/run-one/events?projectId=project-one&eventType=closed.loop.event"
      );
      assert.equal(events.status, 200);
      assert.equal(((events.body.items as JsonObject[])[0] ?? {}).eventType, "closed.loop.event");

      const metrics = await request(
        "/api/simulation-runs/run-one/metrics?projectId=project-one&metricKey=closed.loop.metric"
      );
      assert.equal(metrics.status, 200);
      assert.equal(((metrics.body.items as JsonObject[])[0] ?? {}).metricValue, 7);

      const state = await request("/api/simulation-runs/run-one/state?projectId=project-one&objectId=zone-one");
      assert.equal(state.status, 200);
      const savedState = ((state.body.items as JsonObject[])[0] ?? {}).state as JsonObject;
      assert.equal(savedState.value, 42);
    }, {
      auth: authService("member_user", [PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE]),
      projects: projectService("member", "member_user"),
      ...runtime.routes
    });

    const results = await runtime.workerStores.results.listResultsForJob("job-one", 10);
    assert.equal(results.length, 1);
    assert.equal(results[0]?.status, "committed");
    const resultReadback = await runtime.resultQueries.getResult({
      resultId: results[0]!.resultId,
      runId: "run-one",
      scope: { projectId: "project-one" }
    });
    assert.equal(resultReadback.result?.jobId, "job-one");
    assert.equal(resultReadback.result?.status, "committed");
    const replayReadback = await runtime.outputReplayQueries.resolveResultReplay({
      resultId: results[0]!.resultId,
      runId: "run-one",
      scope: { projectId: "project-one" }
    });
    assert.equal(replayReadback.kind, "simulation_worker_output_replay");
    assert.equal(replayReadback.resultId, results[0]!.resultId);
    assert.equal(replayReadback.outcome.kind, "skipped");
    assert.equal(replayReadback.outcome.kind === "skipped" && replayReadback.outcome.sourceId, "closed-loop-output-replay");
    assert.deepEqual(replayReadback.outcome.attempts.map((attempt) => attempt.kind), ["skipped"]);
    const storedRun = await runtime.ledger.getRun("run-one", { projectId: "project-one" });
    assert.equal(storedRun?.currentTick, 1);
    assert.equal(storedRun?.ledger?.committedTicks, 1);
  });

  it("commits town-shaped worker output and serves coherent snapshot and world read models", async () => {
    const runtime = closedLoopRuntimeFixture();

    await withSimulationApi(async ({ request }) => {
      await createScenarioAndRun(request, {
        runId: "run-town-worker",
        scenarioId: "scenario-town-worker"
      });

      const enqueue = await request("/api/simulation-runs/run-town-worker/worker-jobs/enqueue?projectId=project-one", {
        method: "POST",
        body: {
          inputHash: "sha256:town-input",
          jobId: "job-town-worker",
          rulePackId: "town-worker-proof"
        }
      });
      assert.equal(enqueue.status, 200);
      assert.equal((enqueue.body.job as JsonObject).tickIndex, 1);

      const registration = await registerWorker(request, "worker-town");

      const claim = await request("/api/simulation-workers/jobs/claim?projectId=project-one", {
        method: "POST",
        body: {
          runId: "run-town-worker",
          registrationLeaseId: registration.leaseId,
          tickIndex: 1,
          workerId: "worker-town"
        }
      });
      assert.equal(claim.status, 200);
      assert.equal(claim.body.claimed, true);

      const callback = await request(
        "/api/simulation-runs/run-town-worker/worker-jobs/job-town-worker/ticks/1/result?projectId=project-one",
        {
          method: "POST",
          headers: {
            [SIMULATION_WORKER_OWNER_HEADER]: "worker-town",
            [SIMULATION_WORKER_TOKEN_HEADER]: String(claim.body.leaseToken)
          },
          body: workerResultEnvelope({
            events: [{
              eventType: "town.policy.recommendation",
              payload: {
                actionTypeId: "town.policy.resident_relief",
                severity: "watch",
                title: "Review resident support"
              },
              subjectObjectId: "resident-worker-ivy",
              subjectObjectTypeId: "town_resident"
            }],
            jobId: "job-town-worker",
            metrics: [{
              dimensions: {
                capacity: 25,
                resourceKind: "water",
                trendPerHour: -1
              },
              metricKey: "town.resource.water",
              metricValue: 18,
              unit: "units"
            }],
            runId: "run-town-worker",
            statePatches: [{
              objectId: "district-worker-north",
              objectTypeId: "town_district",
              state: {
                employment: 0.81,
                health: 0.74,
                kind: "residential",
                label: "Worker North",
                population: 120,
                stress: 0.39,
                x: 10,
                y: 15
              }
            }, {
              objectId: "facility-worker-clinic",
              objectTypeId: "town_facility",
              state: {
                kind: "clinic",
                label: "Worker Clinic",
                load: 0.58,
                x: 13,
                y: 16
              }
            }, {
              objectId: "resident-worker-ivy",
              objectTypeId: "town_resident",
              state: {
                behaviorIntent: "seek_care",
                cohortId: "cohort-workers",
                currentRegionId: "district-worker-north",
                health: 0.72,
                homeRegionId: "district-worker-north",
                householdId: "household-worker-ivy",
                identityReadiness: "linked",
                kind: "worker",
                label: "Ivy Worker",
                ontologyTypeId: "ontology:town.worker",
                routinePhase: "service",
                serviceNeed: 0.74,
                stress: 0.67,
                traits: {
                  behaviorSeed: 17,
                  resourcePriority: "water",
                  tags: ["worker", "clinic"]
                },
                workRegionId: "facility-worker-clinic"
              }
            }],
            workerVersion: "town-worker-read-model-proof"
          })
        }
      );
      assert.equal(callback.status, 200);
      assert.equal(callback.body.kind, "committed");
      assert.equal((callback.body.result as JsonObject).status, "committed");
      const resultId = String((callback.body.result as JsonObject).resultId);

      const tickResults = await request("/api/simulation-runs/run-town-worker/ticks/1/worker-results?projectId=project-one");
      assert.equal(tickResults.status, 200);
      assert.equal(tickResults.body.kind, "simulation_worker_results");
      assert.equal(((tickResults.body.results as JsonObject[])[0] ?? {}).resultId, resultId);

      const replay = await request(`/api/simulation-runs/run-town-worker/worker-results/${resultId}/output-replay?projectId=project-one`);
      assert.equal(replay.status, 200);
      assert.equal(replay.body.kind, "simulation_worker_output_replay");
      assert.equal(replay.body.resultId, resultId);
      assert.equal(replay.body.runId, "run-town-worker");

      const snapshot = await request("/api/simulation-runs/run-town-worker/town-snapshot?projectId=project-one&stateLimit=20&metricLimit=20&eventLimit=20&residentLimit=20");
      assert.equal(snapshot.status, 200);
      assert.equal(snapshot.body.kind, "simulation_town_snapshot");
      assert.equal(((snapshot.body.summary as JsonObject).runId), "run-town-worker");
      assert.equal(((snapshot.body.summary as JsonObject).currentTick), 1);
      assert.equal(((snapshot.body.summary as JsonObject).residentCount), 1);
      assert.equal(((snapshot.body.summary as JsonObject).stateCount), 3);
      assert.equal(((snapshot.body.summary as JsonObject).workerQueue as JsonObject).mode, "idle");
      assert.equal((((snapshot.body.townStatus as JsonObject).summary as JsonObject).districtCount), 1);
      assert.equal((((snapshot.body.townStatus as JsonObject).summary as JsonObject).facilityCount), 1);
      assert.equal((((snapshot.body.townResidents as JsonObject).summary as JsonObject).traitReadyCount), 1);

      const world = await request("/api/simulation-runs/run-town-worker/town-world?projectId=project-one&stateLimit=20&metricLimit=20&eventLimit=20&residentLimit=20");
      assert.equal(world.status, 200);
      assert.equal(world.body.kind, "simulation_town_world");
      assert.equal(((world.body.summary as JsonObject).runId), "run-town-worker");
      assert.equal(((world.body.summary as JsonObject).currentTick), 1);
      assert.equal(((world.body.summary as JsonObject).residentCount), 1);
      assert.equal(((world.body.summary as JsonObject).districtCount), 1);
      assert.equal(((world.body.summary as JsonObject).facilityCount), 1);
      assert.equal((world.body.residents as JsonObject[])[0]?.residentId, "resident-worker-ivy");
      assert.equal((world.body.districts as JsonObject[])[0]?.districtId, "district-worker-north");
      assert.equal((world.body.facilities as JsonObject[])[0]?.facilityId, "facility-worker-clinic");
      assert.equal((world.body.resources as JsonObject[])[0]?.resourceKind, "water");
      assert.equal((world.body.recommendations as JsonObject[])[0]?.actionTypeId, "town.policy.resident_relief");
    }, {
      auth: authService("member_user", [PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE]),
      projects: projectService("member", "member_user"),
      ...runtime.routes
    });
  });

  it("keeps a failed worker callback retryable before a later callback commits the tick", async () => {
    const runtime = closedLoopRuntimeFixture();

    await withSimulationApi(async ({ request }) => {
      await createScenarioAndRun(request, {
        runId: "run-retry",
        scenarioId: "scenario-retry"
      });

      const enqueue = await request("/api/simulation-runs/run-retry/worker-jobs/enqueue?projectId=project-one", {
        method: "POST",
        body: {
          jobId: "job-retry",
          maxAttempts: 3
        }
      });
      assert.equal(enqueue.status, 200);
      assert.equal((enqueue.body.job as JsonObject).status, "queued");

      const registration = await registerWorker(request, "worker-retry");

      const firstClaim = await request("/api/simulation-workers/jobs/claim?projectId=project-one", {
        method: "POST",
        body: {
          runId: "run-retry",
          registrationLeaseId: registration.leaseId,
          tickIndex: 1,
          workerId: "worker-retry"
        }
      });
      assert.equal(firstClaim.status, 200);
      assert.equal(firstClaim.body.claimed, true);
      assert.equal((firstClaim.body.job as JsonObject).attempt, 1);

      const failedCallback = await request(
        "/api/simulation-runs/run-retry/worker-jobs/job-retry/ticks/1/result?projectId=project-one",
        {
          method: "POST",
          headers: {
            [SIMULATION_WORKER_OWNER_HEADER]: "worker-retry",
            [SIMULATION_WORKER_TOKEN_HEADER]: String(firstClaim.body.leaseToken)
          },
          body: workerResultEnvelope({
            diagnostics: ["transient worker failure"],
            events: [],
            jobId: "job-retry",
            metrics: [],
            runId: "run-retry",
            statePatches: [],
            status: "failed",
            workerVersion: "minimal-closed-loop-retry-test"
          })
        }
      );
      assert.equal(failedCallback.status, 200);
      assert.equal(failedCallback.body.kind, "recorded");
      assert.equal((failedCallback.body.result as JsonObject).status, "failed");

      const retryWaitJobs = await request(
        "/api/simulation-runs/run-retry/worker-jobs?projectId=project-one&status=retry_wait&tickIndex=1"
      );
      assert.equal(retryWaitJobs.status, 200);
      assert.equal((retryWaitJobs.body.jobs as JsonObject[]).length, 1);
      assert.equal(((retryWaitJobs.body.jobs as JsonObject[])[0] ?? {}).lastError, "worker result failed");

      const runAfterFailure = await request("/api/simulation-runs/run-retry?projectId=project-one");
      assert.equal(runAfterFailure.status, 200);
      assert.equal((runAfterFailure.body.run as JsonObject).currentTick, 0);

      const secondClaim = await request("/api/simulation-workers/jobs/claim?projectId=project-one", {
        method: "POST",
        body: {
          runId: "run-retry",
          registrationLeaseId: registration.leaseId,
          tickIndex: 1,
          workerId: "worker-retry"
        }
      });
      assert.equal(secondClaim.status, 200);
      assert.equal(secondClaim.body.claimed, true);
      assert.equal((secondClaim.body.job as JsonObject).attempt, 2);

      const successCallback = await request(
        "/api/simulation-runs/run-retry/worker-jobs/job-retry/ticks/1/result?projectId=project-one",
        {
          method: "POST",
          headers: {
            [SIMULATION_WORKER_OWNER_HEADER]: "worker-retry",
            [SIMULATION_WORKER_TOKEN_HEADER]: String(secondClaim.body.leaseToken)
          },
          body: workerResultEnvelope({
            jobId: "job-retry",
            runId: "run-retry"
          })
        }
      );
      assert.equal(successCallback.status, 200);
      assert.equal(successCallback.body.kind, "committed");
      assert.equal((successCallback.body.result as JsonObject).status, "committed");

      const succeededJobs = await request(
        "/api/simulation-runs/run-retry/worker-jobs?projectId=project-one&status=succeeded&tickIndex=1"
      );
      assert.equal(succeededJobs.status, 200);
      const jobs = succeededJobs.body.jobs as JsonObject[];
      assert.equal(jobs.length, 1);
      assert.equal(jobs[0]?.attempt, 2);
      assert.equal(jobs[0]?.jobId, "job-retry");

      const resultList = await request(
        "/api/simulation-runs/run-retry/worker-jobs/job-retry/results?projectId=project-one"
      );
      assert.equal(resultList.status, 200);
      assert.deepEqual(
        (resultList.body.results as JsonObject[]).map((result) => result.status),
        ["failed", "committed"]
      );

      const runReadback = await request("/api/simulation-runs/run-retry?projectId=project-one");
      assert.equal(runReadback.status, 200);
      assert.equal((runReadback.body.run as JsonObject).currentTick, 1);
    }, {
      auth: authService("member_user", [PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE]),
      projects: projectService("member", "member_user"),
      ...runtime.routes
    });

    const results = await runtime.workerStores.results.listResultsForJob("job-retry", 10);
    assert.deepEqual(results.map((result) => result.status), ["failed", "committed"]);
    const resultReadback = await runtime.resultQueries.listJobResults({
      jobId: "job-retry",
      runId: "run-retry",
      scope: { projectId: "project-one" }
    });
    assert.deepEqual(resultReadback.results.map((result) => result.status), ["failed", "committed"]);
  });
});

async function registerWorker(
  request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse>,
  workerId: string
): Promise<{ leaseId: string }> {
  const response = await request(
    "/api/simulation-workers/registrations?projectId=project-one",
    {
      method: "POST",
      body: {
        schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
        workerId,
        workerVersion: "closed-loop-test",
        capabilities: [TEST_WORKER_CAPABILITY]
      }
    }
  );
  assert.equal(response.status, 200);
  const registration = response.body.registration as JsonObject;
  const lease = registration.lease as JsonObject;
  return { leaseId: String(lease.leaseId) };
}

const TEST_WORKER_CAPABILITY = {
  schemaVersion: SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
  profileId: "test.worker/v1",
  profileVersion: "1",
  manifestDigest: "sha256:test-worker-manifest",
  executionInputSchemaVersion: "test.execution/v1",
  exchangeInputSchemaVersion: "test.exchange/v1",
  projectionSchemaVersion: "test.projection/v1",
  rulePack: { id: "test.worker", version: "1" }
};
