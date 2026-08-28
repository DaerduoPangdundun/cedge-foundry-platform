import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { SimulationWorkerResultEnvelope } from "#shared/simulation";
import {
  SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION,
  SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
  SIMULATION_WORKER_OWNER_HEADER,
  SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
  SIMULATION_WORKER_TOKEN_HEADER
} from "#shared/simulation";
import type { PlatformSimulationService } from "../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE,
  PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE,
  PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE,
  DEFAULT_PLATFORM_ORGANIZATION_ID,
  DEFAULT_PLATFORM_SPACE_ID,
  type PlatformAuthSessionResponse,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import type {
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import { createPlatformSimulationService } from "../platform/simulation/platform_simulation.js";
import type { SimulationWorkerRegistrationService } from "../platform/simulation/simulation_worker_registration_service.js";
import type { SimulationWorkerOperationsService } from "../platform/simulation/simulation_worker_operations_service.js";
import type { SimulationWorkerMetricsService } from "../platform/simulation/simulation_worker_metrics_service.js";
import type { SimulationWorkerTelemetryService } from "../platform/simulation/simulation_worker_telemetry_service.js";
import type { SimulationWorkerFleetSamplerCoordinationService } from "../platform/simulation/simulation_worker_fleet_sampler_coordination_service.js";
import type { SimulationWorkerFleetScalingService } from "../platform/simulation/simulation_worker_fleet_scaling_service.js";
import type { SimulationWorkerFleetCapacityHandoffService } from "../platform/simulation/simulation_worker_fleet_capacity_handoff_service.js";
import {
  handleSimulationRoutes,
  type SimulationWorkerCallbackRouteService,
  type SimulationWorkerClaimRouteService,
  type SimulationWorkerJobEnqueueRouteService,
  type SimulationWorkerJobQueryRouteService,
  type SimulationWorkerOutputReplayQueryRouteService,
  type SimulationWorkerResultQueryRouteService
} from "./simulation.js";

type JsonObject = Record<string, unknown>;

interface ApiResponse {
  status: number;
  body: JsonObject;
  headers: Headers;
  text: string;
}

interface ApiRequestOptions {
  body?: unknown;
  headers?: Record<string, string>;
  method?: string;
}

describe("simulation worker routes", () => {
  it("does not call worker handlers when project access checks fail", async () => {
    const callbackHandler = workerCallbackHandlerSpy();
    const claimHandler = workerClaimHandlerSpy();
    const enqueueHandler = workerJobEnqueueHandlerSpy();
    const queryHandler = workerJobQueryHandlerSpy();
    const replayQueryHandler = workerOutputReplayQueryHandlerSpy();
    const resultQueryHandler = workerResultQueryHandlerSpy();
    await withSimulationApi(async ({ request }) => {
      const callback = await request("/api/simulation-runs/run-one/worker-jobs/job-one/ticks/1/result", {
        method: "POST",
        body: workerResultEnvelopeFixture()
      });
      assert.equal(callback.status, 400);
      assert.equal(callback.body.error, "simulation write access requires projectId");
      assert.deepEqual(callbackHandler.calls, []);

      const claim = await request("/api/simulation-workers/jobs/claim", {
        method: "POST",
        body: { workerId: "worker-one" }
      });
      assert.equal(claim.status, 400);
      assert.equal(claim.body.error, "simulation write access requires projectId");
      assert.deepEqual(claimHandler.calls, []);

      const enqueue = await request("/api/simulation-runs/run-one/worker-jobs/enqueue", {
        method: "POST",
        body: {}
      });
      assert.equal(enqueue.status, 400);
      assert.equal(enqueue.body.error, "simulation write access requires projectId");
      assert.deepEqual(enqueueHandler.calls, []);

      const query = await request("/api/simulation-runs/run-one/worker-jobs");
      assert.equal(query.status, 400);
      assert.equal(query.body.error, "simulation read access requires projectId");
      assert.deepEqual(queryHandler.listCalls, []);
      assert.deepEqual(queryHandler.getCalls, []);

      const resultQuery = await request("/api/simulation-runs/run-one/worker-jobs/job-one/results");
      assert.equal(resultQuery.status, 400);
      assert.equal(resultQuery.body.error, "simulation read access requires projectId");
      assert.deepEqual(resultQueryHandler.listJobCalls, []);
      assert.deepEqual(resultQueryHandler.listTickCalls, []);
      assert.deepEqual(resultQueryHandler.getCalls, []);

      const replayQuery = await request("/api/simulation-runs/run-one/worker-results/result-one/output-replay");
      assert.equal(replayQuery.status, 400);
      assert.equal(replayQuery.body.error, "simulation read access requires projectId");
      assert.deepEqual(replayQueryHandler.calls, []);
    }, {
      simulation: createPlatformSimulationService(),
      workerCallbacks: callbackHandler.service,
      workerClaims: claimHandler.service,
      workerJobEnqueues: enqueueHandler.service,
      workerJobQueries: queryHandler.service,
      workerOutputReplayQueries: replayQueryHandler.service,
      workerResultQueries: resultQueryHandler.service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("delegates worker callbacks through the registered route adapter", async () => {
    const callbackHandler = workerCallbackHandlerSpy();
    await withSimulationApi(async ({ request }) => {
      const response = await request(
        "/api/simulation-runs/run-one/worker-jobs/job-one/ticks/1/result?projectId=project-one",
        {
          method: "POST",
          headers: {
            [SIMULATION_WORKER_OWNER_HEADER]: "worker-one",
            [SIMULATION_WORKER_TOKEN_HEADER]: "lease-token"
          },
          body: workerResultEnvelopeFixture()
        }
      );

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "simulation_worker_callback");
      assert.equal(callbackHandler.calls.length, 1);
      const call = callbackHandler.calls[0]!;
      assert.equal(call.actor, "member_user");
      assert.equal(call.scope.projectId, "project-one");
      assert.equal(call.callback.expectation.jobId, "job-one");
      assert.equal(call.callback.expectation.runId, "run-one");
      assert.equal(call.callback.expectation.tickIndex, 1);
      assert.equal(call.callback.leaseOwner, "worker-one");
      assert.equal(call.callback.leaseToken, "lease-token");
      assert.match(call.callback.result.outputHash, /^sha256:[a-f0-9]{64}$/);
    }, {
      simulation: createPlatformSimulationService(),
      workerCallbacks: callbackHandler.service,
      auth: authService("member_user", [PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE]),
      projects: projectService("member", "member_user")
    });
  });

  it("delegates worker claims through the registered route adapter", async () => {
    const claimHandler = workerClaimHandlerSpy();
    await withSimulationApi(async ({ request }) => {
      const response = await request(
        "/api/simulation-workers/jobs/claim?projectId=project-one",
        {
          method: "POST",
          headers: {
            [SIMULATION_WORKER_OWNER_HEADER]: "worker-header"
          },
          body: {
            leaseMs: 45000,
            registrationLeaseId: "registration-lease-one",
            runId: "run-one",
            tickIndex: 1
          }
        }
      );

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "simulation_worker_claim");
      assert.equal(claimHandler.calls.length, 1);
      const call = claimHandler.calls[0]!;
      assert.equal(call.actor, "member_user");
      assert.equal(call.scope.projectId, "project-one");
      assert.equal(call.request.workerId, "worker-header");
      assert.equal(call.request.leaseMs, 45000);
      assert.deepEqual(call.request.query, {
        runId: "run-one",
        tickIndex: 1
      });
    }, {
      simulation: createPlatformSimulationService(),
      workerClaims: claimHandler.service,
      auth: authService("member_user", [PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE]),
      projects: projectService("member", "member_user")
    });
  });

  it("delegates worker registration, heartbeat, and inventory through project-scoped routes", async () => {
    const registrationHandler = workerRegistrationHandlerSpy();
    const operationsHandler = workerOperationsHandlerSpy();
    const metricsHandler = workerMetricsHandlerSpy();
    const telemetryHandler = workerTelemetryHandlerSpy();
    const samplerCoordinationHandler = workerSamplerCoordinationHandlerSpy();
    const fleetScalingHandler = workerFleetScalingHandlerSpy();
    const capacityHandoffCalls: Array<{ proposalId: string; projectId?: string; actor?: string }> = [];
    const capacityHandoffService: SimulationWorkerFleetCapacityHandoffService = {
      reconcileApproved: async () => {
        throw new Error("approval-triggered reconciliation is outside this route test");
      },
      handoff: async ({ proposalId, scope }) => {
        capacityHandoffCalls.push({ proposalId, projectId: scope.projectId, actor: scope.actor });
        return {
          ok: true,
          kind: "simulation_worker_fleet_capacity_handoff",
          schemaVersion: "platform.simulation-worker-fleet-capacity-handoff/v1",
          generatedAt: "2026-07-23T03:00:00.000Z",
          created: true,
          projectId: scope.projectId ?? "",
          proposalId,
          intentId: "intent-one",
          run: {
            runId: "task-run-one",
            taskId: "platform.simulation-worker-fleet-capacity-change/v1",
            status: "queued",
            attempt: 0,
            maxAttempts: 3,
            createdAt: "2026-07-23T03:00:00.000Z",
            updatedAt: "2026-07-23T03:00:00.000Z"
          },
          boundary: { providerMutationPerformed: false, providerWorkerRequired: true, approvalRevalidated: true, immutableIntent: true }
        };
      }
    };
    await withSimulationApi(async ({ request }) => {
      const registered = await request(
        "/api/simulation-workers/registrations?projectId=project-one",
        {
          method: "POST",
          body: {
            schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
            workerId: "worker-one",
            workerVersion: "worker-route-test",
            capabilities: [],
            maxConcurrency: 4
          }
        }
      );
      assert.equal(registered.status, 200);
      assert.equal(registered.body.kind, "simulation_worker_registration");
      assert.equal(registrationHandler.registerCalls.length, 1);
      assert.equal(registrationHandler.registerCalls[0]?.actor, "member_user");
      assert.equal(registrationHandler.registerCalls[0]?.scope?.projectId, "project-one");
      assert.equal(registrationHandler.registerCalls[0]?.request.workerId, "worker-one");

      const heartbeat = await request(
        "/api/simulation-workers/worker-one/heartbeat?projectId=project-one",
        {
          method: "POST",
          body: {
            schemaVersion: SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION,
            leaseId: "registration-lease-one",
            status: "draining",
            capabilityKeys: ["capability-one"]
          }
        }
      );
      assert.equal(heartbeat.status, 200);
      assert.equal(heartbeat.body.kind, "simulation_worker_heartbeat");
      assert.equal(registrationHandler.heartbeatCalls.length, 1);
      assert.equal(registrationHandler.heartbeatCalls[0]?.actor, "member_user");
      assert.equal(registrationHandler.heartbeatCalls[0]?.workerId, "worker-one");
      assert.equal(registrationHandler.heartbeatCalls[0]?.scope?.projectId, "project-one");

      const inventory = await request(
        "/api/simulation-workers/registrations?projectId=project-one&limit=25&afterWorkerId=worker-zero"
      );
      assert.equal(inventory.status, 200);
      assert.equal(inventory.body.kind, "simulation_worker_registrations");
      assert.equal(registrationHandler.listCalls.length, 1);
      assert.equal(registrationHandler.listCalls[0]?.scope?.projectId, "project-one");
      assert.equal(registrationHandler.listCalls[0]?.limit, 25);
      assert.equal(registrationHandler.listCalls[0]?.afterWorkerId, "worker-zero");

      const operations = await request(
        "/api/simulation-workers/operations?projectId=project-one&limit=10&afterWorkerId=worker-a"
      );
      assert.equal(operations.status, 200);
      assert.equal(operations.body.kind, "simulation_worker_operations");
      assert.equal(operationsHandler.calls.length, 1);
      assert.equal(operationsHandler.calls[0]?.scope?.projectId, "project-one");
      assert.equal(operationsHandler.calls[0]?.limit, 10);
      assert.equal(operationsHandler.calls[0]?.afterWorkerId, "worker-a");

      const metrics = await request("/api/simulation-workers/metrics?projectId=project-one");
      assert.equal(metrics.status, 200);
      assert.equal(metrics.body.kind, "simulation_worker_fleet_metrics");
      assert.equal(metricsHandler.calls.length, 1);
      assert.equal(metricsHandler.calls[0]?.scope?.projectId, "project-one");

      const openMetrics = await request(
        "/api/simulation-workers/metrics?projectId=project-one&format=openmetrics"
      );
      assert.equal(openMetrics.status, 200);
      assert.match(openMetrics.headers.get("content-type") ?? "", /^application\/openmetrics-text/);
      assert.match(openMetrics.text, /simulation_worker_registrations\{projectId="project-one",status="ready"\} 1/);
      assert.match(openMetrics.text, /# EOF\n$/);

      const invalidMetricsFormat = await request(
        "/api/simulation-workers/metrics?projectId=project-one&format=csv"
      );
      assert.equal(invalidMetricsFormat.status, 400);
      assert.equal(invalidMetricsFormat.body.error, "simulation worker metrics format must be openmetrics");

      const missingIdempotencyKey = await request(
        "/api/simulation-workers/telemetry/observations?projectId=project-one",
        { method: "POST" }
      );
      assert.equal(missingIdempotencyKey.status, 400);
      assert.equal(missingIdempotencyKey.body.error, "simulation worker telemetry requires Idempotency-Key");
      assert.equal(telemetryHandler.recordCalls.length, 0);

      const recorded = await request("/api/simulation-workers/telemetry/observations?projectId=project-one", {
        method: "POST",
        headers: { "Idempotency-Key": "fleet-sample-2026-07-23T00:00Z" }
      });
      assert.equal(recorded.status, 200);
      assert.equal(recorded.body.kind, "simulation_worker_fleet_observation_recorded");
      assert.equal(telemetryHandler.recordCalls[0]?.scope?.projectId, "project-one");
      assert.equal(telemetryHandler.recordCalls[0]?.idempotencyKey, "fleet-sample-2026-07-23T00:00Z");

      const history = await request(
        "/api/simulation-workers/telemetry/observations?projectId=project-one&limit=25&beforeObservedAt=2026-07-23T00%3A00%3A00.000Z&beforeObservationId=observation-2"
      );
      assert.equal(history.status, 200);
      assert.equal(history.body.kind, "simulation_worker_fleet_observation_history");
      assert.equal(telemetryHandler.observationCalls[0]?.limit, 25);
      assert.equal(telemetryHandler.observationCalls[0]?.beforeObservationId, "observation-2");

      const alertEvents = await request(
        "/api/simulation-workers/telemetry/alert-events?projectId=project-one&limit=10&beforeTimestamp=2026-07-23T00%3A00%3A00.000Z&beforeEventId=event-2"
      );
      assert.equal(alertEvents.status, 200);
      assert.equal(alertEvents.body.kind, "simulation_worker_fleet_alert_transition_history");
      assert.equal(telemetryHandler.alertCalls[0]?.limit, 10);
      assert.equal(telemetryHandler.alertCalls[0]?.beforeEventId, "event-2");

      const acquired = await request(
        "/api/simulation-workers/telemetry/sampler-coordination?projectId=project-one",
        {
          method: "POST",
          body: {
            schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
            action: "acquire",
            ownerId: "sampler-one",
            now: "2026-07-23T04:00:00.000Z",
            intervalMs: 60_000,
            leaseMs: 120_000
          }
        }
      );
      assert.equal(acquired.status, 200);
      assert.equal(acquired.body.action, "acquire");
      assert.equal(samplerCoordinationHandler.coordinateCalls.length, 1);

      const samplerStatus = await request(
        "/api/simulation-workers/telemetry/sampler-coordination?projectId=project-one"
      );
      assert.equal(samplerStatus.status, 200);
      assert.equal(samplerStatus.body.action, "status");
      assert.equal(samplerCoordinationHandler.statusCalls, 1);

      const scaling = await request(
        "/api/simulation-workers/scaling/recommendation?projectId=project-one"
      );
      assert.equal(scaling.status, 200);
      assert.equal(scaling.body.kind, "simulation_worker_fleet_scaling_recommendation");
      assert.equal(fleetScalingHandler.calls[0]?.scope?.projectId, "project-one");

      const scalingEvaluations = await request(
        "/api/simulation-workers/scaling/evaluations?projectId=project-one&limit=8&beforeObservedAt=2026-07-23T00%3A00%3A00.000Z&beforeObservationId=observation-8"
      );
      assert.equal(scalingEvaluations.status, 200);
      assert.equal(scalingEvaluations.body.kind, "simulation_worker_fleet_scaling_evaluation_history");
      assert.equal(fleetScalingHandler.historyCalls[0]?.scope?.projectId, "project-one");
      assert.equal(fleetScalingHandler.historyCalls[0]?.limit, 8);
      assert.equal(fleetScalingHandler.historyCalls[0]?.beforeObservationId, "observation-8");

      const scalingProposalDraft = await request(
        "/api/simulation-workers/scaling/proposal-draft?projectId=project-one"
      );
      assert.equal(scalingProposalDraft.status, 200);
      assert.equal(scalingProposalDraft.body.kind, "simulation_worker_fleet_scaling_proposal_draft");
      assert.equal(scalingProposalDraft.body.eligible, false);
      assert.equal(fleetScalingHandler.proposalCalls[0]?.scope?.projectId, "project-one");

      const capacityHandoff = await request(
        "/api/simulation-workers/scaling/capacity-handoffs?projectId=project-one",
        { method: "POST", body: { proposalId: "proposal-one" } }
      );
      assert.equal(capacityHandoff.status, 200);
      assert.equal(capacityHandoff.body.kind, "simulation_worker_fleet_capacity_handoff");
      assert.equal(capacityHandoff.body.created, true);
      assert.deepEqual(capacityHandoffCalls, [{ proposalId: "proposal-one", projectId: "project-one", actor: "member_user" }]);
    }, {
      simulation: createPlatformSimulationService(),
      workerMetrics: metricsHandler.service,
      workerOperations: operationsHandler.service,
      workerRegistrations: registrationHandler.service,
      workerTelemetry: telemetryHandler.service,
      workerSamplerCoordination: samplerCoordinationHandler.service,
      workerFleetScaling: fleetScalingHandler.service,
      workerFleetCapacityHandoffs: capacityHandoffService,
      auth: authService("member_user", [
        PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE,
        PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE,
        PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE
      ]),
      projects: projectService("member", "member_user")
    });
  });

  it("requires the dedicated fleet sampler permission before exposing coordination state", async () => {
    const samplerCoordinationHandler = workerSamplerCoordinationHandlerSpy();
    await withSimulationApi(async ({ request }) => {
      const response = await request(
        "/api/simulation-workers/telemetry/sampler-coordination?projectId=project-one"
      );
      assert.equal(response.status, 403);
      assert.equal(
        response.body.error,
        "simulation worker fleet sampler coordination permission is required"
      );
      assert.equal(samplerCoordinationHandler.statusCalls, 0);
    }, {
      simulation: createPlatformSimulationService(),
      workerSamplerCoordination: samplerCoordinationHandler.service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("keeps human project members out of worker execution and telemetry mutation paths", async () => {
    const callbackHandler = workerCallbackHandlerSpy();
    const claimHandler = workerClaimHandlerSpy();
    const registrationHandler = workerRegistrationHandlerSpy();
    const telemetryHandler = workerTelemetryHandlerSpy();
    await withSimulationApi(async ({ request }) => {
      const registration = await request(
        "/api/simulation-workers/registrations?projectId=project-one",
        { method: "POST", body: {} }
      );
      assert.equal(registration.status, 403);
      assert.equal(registration.body.error, "simulation worker runtime execute permission is required");

      const heartbeat = await request(
        "/api/simulation-workers/worker-one/heartbeat?projectId=project-one",
        { method: "POST", body: {} }
      );
      assert.equal(heartbeat.status, 403);

      const claim = await request(
        "/api/simulation-workers/jobs/claim?projectId=project-one",
        { method: "POST", body: { workerId: "worker-one" } }
      );
      assert.equal(claim.status, 403);

      const callback = await request(
        "/api/simulation-runs/run-one/worker-jobs/job-one/ticks/1/result?projectId=project-one",
        { method: "POST", body: workerResultEnvelopeFixture() }
      );
      assert.equal(callback.status, 403);

      const observation = await request(
        "/api/simulation-workers/telemetry/observations?projectId=project-one",
        { method: "POST", headers: { "Idempotency-Key": "human-member-denied" } }
      );
      assert.equal(observation.status, 403);
      assert.equal(observation.body.error, "simulation worker fleet telemetry write permission is required");

      assert.deepEqual(registrationHandler.registerCalls, []);
      assert.deepEqual(registrationHandler.heartbeatCalls, []);
      assert.deepEqual(claimHandler.calls, []);
      assert.deepEqual(callbackHandler.calls, []);
      assert.deepEqual(telemetryHandler.recordCalls, []);
    }, {
      simulation: createPlatformSimulationService(),
      workerCallbacks: callbackHandler.service,
      workerClaims: claimHandler.service,
      workerRegistrations: registrationHandler.service,
      workerTelemetry: telemetryHandler.service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("delegates worker job enqueue through the registered route adapter", async () => {
    const enqueueHandler = workerJobEnqueueHandlerSpy();
    await withSimulationApi(async ({ request }) => {
      const response = await request(
        "/api/simulation-runs/run-one/worker-jobs/enqueue?projectId=project-one",
        {
          method: "POST",
          body: {
            inputHash: " sha256:input ",
            jobId: " job-route ",
            maxAttempts: 4,
            rulePackId: " rule-pack-one ",
            tickIndex: 1
          }
        }
      );

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "simulation_worker_job_enqueue");
      assert.equal(enqueueHandler.calls.length, 1);
      const call = enqueueHandler.calls[0]!;
      assert.equal(call.actor, "member_user");
      assert.equal(call.scope.projectId, "project-one");
      assert.equal(call.runId, "run-one");
      assert.equal(call.body.inputHash, "sha256:input");
      assert.equal(call.body.jobId, "job-route");
      assert.equal(call.body.maxAttempts, 4);
      assert.equal(call.body.rulePackId, "rule-pack-one");
      assert.equal(call.body.tickIndex, 1);
    }, {
      simulation: createPlatformSimulationService(),
      workerJobEnqueues: enqueueHandler.service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("delegates worker job queries through the registered route adapter", async () => {
    const queryHandler = workerJobQueryHandlerSpy();
    await withSimulationApi(async ({ request }) => {
      const list = await request(
        "/api/simulation-runs/run-one/worker-jobs?projectId=project-one&limit=25&status=queued&status=retry_wait,queued&tickIndex=2"
      );

      assert.equal(list.status, 200);
      assert.equal(list.body.kind, "simulation_worker_jobs");
      assert.equal(queryHandler.listCalls.length, 1);
      const listCall = queryHandler.listCalls[0]!;
      assert.equal(listCall.actor, "member_user");
      assert.equal(listCall.scope.projectId, "project-one");
      assert.equal(listCall.runId, "run-one");
      assert.equal(listCall.limit, 25);
      assert.deepEqual(listCall.status, ["queued", "retry_wait"]);
      assert.equal(listCall.tickIndex, 2);

      const get = await request("/api/simulation-runs/run-one/worker-jobs/job-one?projectId=project-one");
      assert.equal(get.status, 200);
      assert.equal(get.body.kind, "simulation_worker_job");
      assert.equal(queryHandler.getCalls.length, 1);
      const getCall = queryHandler.getCalls[0]!;
      assert.equal(getCall.actor, "member_user");
      assert.equal(getCall.scope.projectId, "project-one");
      assert.equal(getCall.runId, "run-one");
      assert.equal(getCall.jobId, "job-one");
    }, {
      simulation: createPlatformSimulationService(),
      workerJobQueries: queryHandler.service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("rejects invalid worker job query filters before delegating", async () => {
    const queryHandler = workerJobQueryHandlerSpy();
    await withSimulationApi(async ({ request }) => {
      const response = await request(
        "/api/simulation-runs/run-one/worker-jobs?projectId=project-one&status=bogus"
      );

      assert.equal(response.status, 400);
      assert.equal(response.body.error, "simulation worker job status is invalid");
      assert.deepEqual(queryHandler.listCalls, []);
    }, {
      simulation: createPlatformSimulationService(),
      workerJobQueries: queryHandler.service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("delegates worker result queries through the registered route adapter", async () => {
    const resultQueryHandler = workerResultQueryHandlerSpy();
    await withSimulationApi(async ({ request }) => {
      const jobList = await request(
        "/api/simulation-runs/run-one/worker-jobs/job-one/results?projectId=project-one&limit=25"
      );
      assert.equal(jobList.status, 200);
      assert.equal(jobList.body.kind, "simulation_worker_results");
      assert.equal(resultQueryHandler.listJobCalls.length, 1);
      const jobListCall = resultQueryHandler.listJobCalls[0]!;
      assert.equal(jobListCall.actor, "member_user");
      assert.equal(jobListCall.scope.projectId, "project-one");
      assert.equal(jobListCall.runId, "run-one");
      assert.equal(jobListCall.jobId, "job-one");
      assert.equal(jobListCall.limit, 25);

      const tickList = await request(
        "/api/simulation-runs/run-one/ticks/1/worker-results?projectId=project-one"
      );
      assert.equal(tickList.status, 200);
      assert.equal(tickList.body.kind, "simulation_worker_results");
      assert.equal(resultQueryHandler.listTickCalls.length, 1);
      assert.equal(resultQueryHandler.listTickCalls[0]?.tickIndex, 1);

      const get = await request(
        "/api/simulation-runs/run-one/worker-results/result-one?projectId=project-one"
      );
      assert.equal(get.status, 200);
      assert.equal(get.body.kind, "simulation_worker_result");
      assert.equal(resultQueryHandler.getCalls.length, 1);
      assert.equal(resultQueryHandler.getCalls[0]?.resultId, "result-one");
    }, {
      simulation: createPlatformSimulationService(),
      workerResultQueries: resultQueryHandler.service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("delegates worker output replay queries through the registered route adapter", async () => {
    const replayQueryHandler = workerOutputReplayQueryHandlerSpy();
    await withSimulationApi(async ({ request }) => {
      const response = await request(
        "/api/simulation-runs/run-one/worker-results/result-one/output-replay?projectId=project-one"
      );

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "simulation_worker_output_replay");
      assert.equal(replayQueryHandler.calls.length, 1);
      const call = replayQueryHandler.calls[0]!;
      assert.equal(call.actor, "member_user");
      assert.equal(call.scope.projectId, "project-one");
      assert.equal(call.runId, "run-one");
      assert.equal(call.resultId, "result-one");
    }, {
      simulation: createPlatformSimulationService(),
      workerOutputReplayQueries: replayQueryHandler.service,
      auth: authService("member_user"),
      projects: projectService("member", "member_user")
    });
  });

  it("reports unconfigured worker handlers without pretending to mutate worker state", async () => {
    await withSimulationApi(async ({ request }) => {
      const claim = await request("/api/simulation-workers/jobs/claim?projectId=project-one", {
        method: "POST",
        body: { workerId: "worker-one" }
      });
      assert.equal(claim.status, 501);
      assert.equal(claim.body.error, "simulation worker claim handler is not configured");

      const enqueue = await request("/api/simulation-runs/run-one/worker-jobs/enqueue?projectId=project-one", {
        method: "POST",
        body: {}
      });
      assert.equal(enqueue.status, 501);
      assert.equal(enqueue.body.error, "simulation worker job enqueue handler is not configured");

      const query = await request("/api/simulation-runs/run-one/worker-jobs?projectId=project-one");
      assert.equal(query.status, 501);
      assert.equal(query.body.error, "simulation worker job query handler is not configured");

      const resultQuery = await request("/api/simulation-runs/run-one/worker-jobs/job-one/results?projectId=project-one");
      assert.equal(resultQuery.status, 501);
      assert.equal(resultQuery.body.error, "simulation worker result query handler is not configured");

      const replayQuery = await request(
        "/api/simulation-runs/run-one/worker-results/result-one/output-replay?projectId=project-one"
      );
      assert.equal(replayQuery.status, 501);
      assert.equal(replayQuery.body.error, "simulation worker output replay query handler is not configured");

      const callback = await request(
        "/api/simulation-runs/run-one/worker-jobs/job-one/ticks/1/result?projectId=project-one",
        {
          method: "POST",
          body: workerResultEnvelopeFixture()
        }
      );
      assert.equal(callback.status, 501);
      assert.equal(callback.body.error, "simulation worker callback handler is not configured");
    }, {
      simulation: createPlatformSimulationService(),
      auth: authService("member_user", [PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE]),
      projects: projectService("member", "member_user")
    });
  });
});

async function withSimulationApi(
  run: (context: { request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse> }) => Promise<void>,
  services: {
    auth?: PlatformAuthService;
    projects?: PlatformProjectService;
    simulation: PlatformSimulationService;
    workerCallbacks?: SimulationWorkerCallbackRouteService;
    workerClaims?: SimulationWorkerClaimRouteService;
    workerMetrics?: SimulationWorkerMetricsService;
    workerOperations?: SimulationWorkerOperationsService;
    workerRegistrations?: SimulationWorkerRegistrationService;
    workerTelemetry?: SimulationWorkerTelemetryService;
    workerSamplerCoordination?: SimulationWorkerFleetSamplerCoordinationService;
    workerFleetScaling?: SimulationWorkerFleetScalingService;
    workerFleetCapacityHandoffs?: SimulationWorkerFleetCapacityHandoffService;
    workerJobEnqueues?: SimulationWorkerJobEnqueueRouteService;
    workerJobQueries?: SimulationWorkerJobQueryRouteService;
    workerOutputReplayQueries?: SimulationWorkerOutputReplayQueryRouteService;
    workerResultQueries?: SimulationWorkerResultQueryRouteService;
  }
) {
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleSimulationRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        services
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    await run({
      request: async (path, options = {}) => {
        const headers = {
          ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(options.headers ?? {})
        };
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: options.method ?? "GET",
          headers,
          ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
        });
        const text = await response.text();
        let body: JsonObject = {};
        try { body = text ? JSON.parse(text) as JsonObject : {}; } catch { body = {}; }
        return { status: response.status, body, headers: response.headers, text };
      }
    });
  } finally {
    await close(server);
  }
}

function workerSamplerCoordinationHandlerSpy(): {
  coordinateCalls: unknown[];
  statusCalls: number;
  service: SimulationWorkerFleetSamplerCoordinationService;
} {
  const result = {
    coordinateCalls: [] as unknown[],
    statusCalls: 0,
    service: undefined as unknown as SimulationWorkerFleetSamplerCoordinationService
  };
  result.service = {
    async coordinate(input) {
      result.coordinateCalls.push(input);
      return {
        ok: true,
        schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
        kind: "simulation_worker_fleet_sampler_coordination",
        action: "acquire",
        acquired: true,
        state: {
          schemaVersion: "platform.simulation-worker-fleet-sampler-state/v1",
          ownerId: "sampler-one",
          leaseToken: "fencing-token",
          leaseAcquiredAt: "2026-07-23T04:00:00.000Z",
          leaseExpiresAt: "2026-07-23T04:02:00.000Z",
          intervalMs: 60_000,
          inProgress: true,
          updatedAt: "2026-07-23T04:00:00.000Z"
        }
      };
    },
    async status() {
      result.statusCalls += 1;
      return {
        ok: true,
        schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
        kind: "simulation_worker_fleet_sampler_coordination",
        action: "status"
      };
    }
  };
  return result;
}

function workerFleetScalingHandlerSpy(): {
  calls: Array<Parameters<SimulationWorkerFleetScalingService["recommendation"]>[0]>;
  historyCalls: Array<Parameters<SimulationWorkerFleetScalingService["evaluationHistory"]>[0]>;
  proposalCalls: Array<Parameters<SimulationWorkerFleetScalingService["proposalDraft"]>[0]>;
  service: SimulationWorkerFleetScalingService;
} {
  const calls: Array<Parameters<SimulationWorkerFleetScalingService["recommendation"]>[0]> = [];
  const historyCalls: Array<Parameters<SimulationWorkerFleetScalingService["evaluationHistory"]>[0]> = [];
  const proposalCalls: Array<Parameters<SimulationWorkerFleetScalingService["proposalDraft"]>[0]> = [];
  const policy = {
    schemaVersion: "platform.simulation-worker-fleet-scaling-policy/v1" as const,
    minSlots: 1, maxSlots: 100, minimumObservations: 3,
    scaleOutConsecutiveObservations: 3, scaleInConsecutiveObservations: 5,
    targetQueuePerSlot: 2, scaleInUtilizationPercent: 25,
    maxScaleOutStep: 4, maxScaleInStep: 1,
    maximumSampleAgeMs: 180_000, maximumClockSkewMs: 30_000, cooldownMs: 300_000
  };
  return {
    calls,
    historyCalls,
    proposalCalls,
    service: {
      async recommendation(input) {
        calls.push(input);
        return {
          ok: true,
          kind: "simulation_worker_fleet_scaling_recommendation",
          schemaVersion: "platform.simulation-worker-fleet-scaling-recommendation/v1",
          generatedAt: "2026-07-23T07:00:00.000Z",
          projectId: input.scope?.projectId ?? "project-one",
          policy,
          evaluation: {
            evaluationId: "simulation-worker-fleet-scaling-evaluation:test",
            algorithmVersion: "foundry.simulation-worker-fleet-scaling/stable-window-v1",
            evaluatedAt: "2026-07-23T07:00:00.000Z",
            policyDigest: `sha256:${"a".repeat(64)}`,
            evidenceDigest: `sha256:${"b".repeat(64)}`,
            reproducible: true
          },
          recommendation: {
            direction: "hold", reason: "within_target_band",
            currentSlots: 2, desiredSlots: 2, delta: 0,
            approvalRequired: true, executionExposed: false
          },
          evidence: {
            observationIds: [], contextObservationIds: [], sampleCount: 0, contextSampleCount: 0, stableSampleCount: 0,
            maxClaimableJobs: 0, averageUtilizationPercent: 0, currentActiveLeases: 0
          }
        };
      },
      async evaluationHistory(input) {
        historyCalls.push(input);
        return {
          ok: true,
          kind: "simulation_worker_fleet_scaling_evaluation_history",
          schemaVersion: "platform.simulation-worker-fleet-scaling-evaluation-history/v1",
          generatedAt: "2026-07-23T07:00:00.000Z",
          projectId: input.scope?.projectId ?? "project-one",
          policy,
          items: [],
          page: { limit: input.limit ?? 20, nextCursor: null }
        };
      },
      async proposalDraft(input) {
        proposalCalls.push(input);
        return {
          ok: true,
          kind: "simulation_worker_fleet_scaling_proposal_draft",
          schemaVersion: "platform.simulation-worker-fleet-scaling-proposal-draft/v1",
          generatedAt: "2026-07-23T07:00:00.000Z",
          projectId: input.scope?.projectId ?? "project-one",
          evaluation: {
            evaluationId: "simulation-worker-fleet-scaling-evaluation:test",
            algorithmVersion: "foundry.simulation-worker-fleet-scaling/stable-window-v1",
            evaluatedAt: "2026-07-23T07:00:00.000Z",
            policyDigest: `sha256:${"a".repeat(64)}`,
            evidenceDigest: `sha256:${"b".repeat(64)}`,
            reproducible: true
          },
          eligible: false,
          blockers: ["recommendation_not_actionable"],
          handoff: {
            mode: "governed_external_worker",
            actionTypeVersion: "1.0.0",
            governedTaskId: "platform.simulation-worker-fleet-capacity-change/v1",
            approvalRequired: true,
            providerBindingRequired: true,
            executionExposed: false
          }
        };
      }
    }
  };
}

function authService(userId: string, permissions: string[] = []): PlatformAuthService {
  const user = authUser(userId);
  const session: PlatformAuthSessionResponse = {
    ok: true,
    authenticated: true,
    user: {
      ...user,
      permissions
    },
    session: {
      organizationId: user.organizationId ?? "platform",
      spaceId: user.defaultSpaceId ?? "platform-default",
      assurance: "multi_factor"
    },
    principal: {
      id: user.userId,
      displayName: user.displayName,
      roles: user.roles,
      groups: user.groups,
      permissions,
      source: "verified_session"
    },
    auth: {
      ok: true
    }
  } as PlatformAuthSessionResponse;
  return {
    currentSession: async () => session
  } as unknown as PlatformAuthService;
}

function workerClaimHandlerSpy(): {
  calls: Array<Parameters<SimulationWorkerClaimRouteService["claimNextJob"]>[0]>;
  service: SimulationWorkerClaimRouteService;
} {
  const calls: Array<Parameters<SimulationWorkerClaimRouteService["claimNextJob"]>[0]> = [];
  return {
    calls,
    service: {
      async claimNextJob(input) {
        calls.push(input);
        return {
          claimed: false,
          job: null,
          kind: "simulation_worker_claim"
        };
      }
    }
  };
}

function workerRegistrationHandlerSpy(): {
  heartbeatCalls: Array<Parameters<SimulationWorkerRegistrationService["heartbeat"]>[0]>;
  listCalls: Array<Parameters<SimulationWorkerRegistrationService["list"]>[0]>;
  registerCalls: Array<Parameters<SimulationWorkerRegistrationService["register"]>[0]>;
  service: SimulationWorkerRegistrationService;
} {
  const heartbeatCalls: Array<Parameters<SimulationWorkerRegistrationService["heartbeat"]>[0]> = [];
  const listCalls: Array<Parameters<SimulationWorkerRegistrationService["list"]>[0]> = [];
  const registerCalls: Array<Parameters<SimulationWorkerRegistrationService["register"]>[0]> = [];
  return {
    heartbeatCalls,
    listCalls,
    registerCalls,
    service: {
      async register(input) {
        registerCalls.push(input);
        return { ok: true, kind: "simulation_worker_registration" } as never;
      },
      async heartbeat(input) {
        heartbeatCalls.push(input);
        return { ok: true, accepted: true, kind: "simulation_worker_heartbeat" } as never;
      },
      async list(input) {
        listCalls.push(input);
        return { ok: true, kind: "simulation_worker_registrations", page: { limit: 100, nextCursor: null } } as never;
      },
      async requireClaimRegistration() {
        return {} as never;
      },
      async requireExecutionPrincipal() {
        return {} as never;
      }
    }
  };
}

function workerOperationsHandlerSpy(): {
  calls: Array<Parameters<SimulationWorkerOperationsService["operations"]>[0]>;
  service: SimulationWorkerOperationsService;
} {
  const calls: Array<Parameters<SimulationWorkerOperationsService["operations"]>[0]> = [];
  return {
    calls,
    service: {
      async operations(input) {
        calls.push(input);
        return { ok: true, kind: "simulation_worker_operations", page: { limit: 100, nextCursor: null } } as never;
      }
    }
  };
}

function workerMetricsHandlerSpy(): {
  calls: Array<Parameters<SimulationWorkerMetricsService["metrics"]>[0]>;
  service: SimulationWorkerMetricsService;
} {
  const calls: Array<Parameters<SimulationWorkerMetricsService["metrics"]>[0]> = [];
  return {
    calls,
    service: {
      async metrics(input) {
        calls.push(input);
        return {
          ok: true,
          kind: "simulation_worker_fleet_metrics",
          generatedAt: "2026-07-23T04:00:00.000Z",
          projectId: input.scope?.projectId ?? "project-one",
          policy: {
            schemaVersion: "platform.simulation-worker-alert-policy/v1",
            thresholds: { claimableJobsWarning: 10, utilizationWarningPercent: 90 }
          },
          metrics: [{
            name: "simulation_worker_registrations",
            type: "gauge",
            help: "Worker registrations by effective health status.",
            value: 1,
            labels: { projectId: input.scope?.projectId ?? "project-one", status: "ready" }
          }],
          alerts: [],
          summary: { warning: 0, critical: 0 }
        };
      }
    }
  };
}

function workerTelemetryHandlerSpy(): {
  alertCalls: Array<Parameters<SimulationWorkerTelemetryService["alertTransitionHistory"]>[0]>;
  observationCalls: Array<Parameters<SimulationWorkerTelemetryService["observationHistory"]>[0]>;
  recordCalls: Array<Parameters<SimulationWorkerTelemetryService["record"]>[0]>;
  service: SimulationWorkerTelemetryService;
} {
  const alertCalls: Array<Parameters<SimulationWorkerTelemetryService["alertTransitionHistory"]>[0]> = [];
  const observationCalls: Array<Parameters<SimulationWorkerTelemetryService["observationHistory"]>[0]> = [];
  const recordCalls: Array<Parameters<SimulationWorkerTelemetryService["record"]>[0]> = [];
  return {
    alertCalls,
    observationCalls,
    recordCalls,
    service: {
      async metrics() {
        return { ok: true, kind: "simulation_worker_fleet_metrics" } as never;
      },
      async record(input) {
        recordCalls.push(input);
        return { ok: true, kind: "simulation_worker_fleet_observation_recorded" } as never;
      },
      async observationHistory(input) {
        observationCalls.push(input);
        return { ok: true, kind: "simulation_worker_fleet_observation_history", page: { limit: 100, nextCursor: null } } as never;
      },
      async alertTransitionHistory(input) {
        alertCalls.push(input);
        return { ok: true, kind: "simulation_worker_fleet_alert_transition_history", page: { limit: 100, nextCursor: null } } as never;
      }
    }
  };
}

function workerJobEnqueueHandlerSpy(): {
  calls: Array<Parameters<SimulationWorkerJobEnqueueRouteService["enqueueNextTickJob"]>[0]>;
  service: SimulationWorkerJobEnqueueRouteService;
} {
  const calls: Array<Parameters<SimulationWorkerJobEnqueueRouteService["enqueueNextTickJob"]>[0]> = [];
  return {
    calls,
    service: {
      async enqueueNextTickJob(input) {
        calls.push(input);
        return {
          created: true,
          job: {
            attempt: 0,
            createdAt: "2026-06-25T00:00:00.000Z",
            jobId: input.body.jobId ?? "job-route",
            maxAttempts: input.body.maxAttempts ?? 3,
            runId: input.runId,
            status: "queued",
            tickIndex: input.body.tickIndex ?? 1,
            updatedAt: "2026-06-25T00:00:00.000Z"
          },
          kind: "simulation_worker_job_enqueue"
        };
      }
    }
  };
}

function workerJobQueryHandlerSpy(): {
  getCalls: Array<Parameters<SimulationWorkerJobQueryRouteService["getJob"]>[0]>;
  listCalls: Array<Parameters<SimulationWorkerJobQueryRouteService["listRunJobs"]>[0]>;
  service: SimulationWorkerJobQueryRouteService;
} {
  const getCalls: Array<Parameters<SimulationWorkerJobQueryRouteService["getJob"]>[0]> = [];
  const listCalls: Array<Parameters<SimulationWorkerJobQueryRouteService["listRunJobs"]>[0]> = [];
  return {
    getCalls,
    listCalls,
    service: {
      async getJob(input) {
        getCalls.push(input);
        return {
          job: {
            attempt: 0,
            createdAt: "2026-06-25T00:00:00.000Z",
            jobId: input.jobId,
            maxAttempts: 3,
            runId: input.runId,
            status: "queued",
            tickIndex: 1,
            updatedAt: "2026-06-25T00:00:00.000Z"
          },
          kind: "simulation_worker_job"
        };
      },
      async listRunJobs(input) {
        listCalls.push(input);
        return {
          jobs: [],
          kind: "simulation_worker_jobs",
          limit: input.limit ?? 50,
          runId: input.runId
        };
      }
    }
  };
}

function workerResultQueryHandlerSpy(): {
  getCalls: Array<Parameters<SimulationWorkerResultQueryRouteService["getResult"]>[0]>;
  listJobCalls: Array<Parameters<SimulationWorkerResultQueryRouteService["listJobResults"]>[0]>;
  listTickCalls: Array<Parameters<SimulationWorkerResultQueryRouteService["listTickResults"]>[0]>;
  service: SimulationWorkerResultQueryRouteService;
} {
  const getCalls: Array<Parameters<SimulationWorkerResultQueryRouteService["getResult"]>[0]> = [];
  const listJobCalls: Array<Parameters<SimulationWorkerResultQueryRouteService["listJobResults"]>[0]> = [];
  const listTickCalls: Array<Parameters<SimulationWorkerResultQueryRouteService["listTickResults"]>[0]> = [];
  return {
    getCalls,
    listJobCalls,
    listTickCalls,
    service: {
      async getResult(input) {
        getCalls.push(input);
        return {
          kind: "simulation_worker_result",
          result: {
            createdAt: "2026-06-25T00:00:00.000Z",
            decisionKind: "ready_to_commit",
            diagnostics: [],
            jobId: input.jobId ?? "job-one",
            outputHash: "sha256:result",
            resultId: input.resultId,
            runId: input.runId,
            status: "committed",
            tickIndex: 1,
            workerVersion: "worker-route-test"
          }
        };
      },
      async listJobResults(input) {
        listJobCalls.push(input);
        return {
          jobId: input.jobId,
          kind: "simulation_worker_results",
          limit: input.limit ?? 50,
          results: [],
          runId: input.runId
        };
      },
      async listTickResults(input) {
        listTickCalls.push(input);
        return {
          kind: "simulation_worker_results",
          limit: input.limit ?? 50,
          results: [],
          runId: input.runId,
          tickIndex: input.tickIndex
        };
      }
    }
  };
}

function workerOutputReplayQueryHandlerSpy(): {
  calls: Array<Parameters<SimulationWorkerOutputReplayQueryRouteService["resolveResultReplay"]>[0]>;
  service: SimulationWorkerOutputReplayQueryRouteService;
} {
  const calls: Array<Parameters<SimulationWorkerOutputReplayQueryRouteService["resolveResultReplay"]>[0]> = [];
  return {
    calls,
    service: {
      async resolveResultReplay(input) {
        calls.push(input);
        return {
          kind: "simulation_worker_output_replay",
          outcome: {
            attempts: [{
              kind: "skipped",
              sourceId: "route-spy"
            }],
            kind: "skipped",
            reason: "not_pending_commit",
            result: {
              createdAt: "2026-06-25T00:00:00.000Z",
              decisionKind: "ready_to_commit",
              diagnostics: [],
              jobId: "job-one",
              outputHash: "sha256:result",
              resultId: input.resultId,
              runId: input.runId,
              status: "committed",
              tickIndex: 1,
              workerVersion: "worker-route-test"
            },
            sourceId: "route-spy"
          },
          resultId: input.resultId,
          runId: input.runId
        };
      }
    }
  };
}

function workerCallbackHandlerSpy(): {
  calls: Array<Parameters<SimulationWorkerCallbackRouteService["handleCallback"]>[0]>;
  service: SimulationWorkerCallbackRouteService;
} {
  const calls: Array<Parameters<SimulationWorkerCallbackRouteService["handleCallback"]>[0]> = [];
  return {
    calls,
    service: {
      async handleCallback(input) {
        calls.push(input);
        return {
          ok: true,
          kind: "simulation_worker_callback",
          resultId: "result-route"
        };
      }
    }
  };
}

function workerResultEnvelopeFixture(
  patch: Partial<SimulationWorkerResultEnvelope> = {}
): SimulationWorkerResultEnvelope {
  return {
    diagnostics: [],
    events: [{ eventType: "route.worker.event", payload: { ok: true } }],
    jobId: "job-one",
    metrics: [{ metricKey: "route.worker.metric", metricValue: 1 }],
    runId: "run-one",
    statePatches: [{
      objectId: "zone-one",
      objectTypeId: "city_zone",
      state: { value: 1 }
    }],
    status: "completed",
    tickIndex: 1,
    workerVersion: "worker-route-test",
    ...patch
  };
}

function authUser(userId: string): PlatformAuthUser {
  return {
    userId,
    username: userId,
    displayName: userId,
    organizationId: DEFAULT_PLATFORM_ORGANIZATION_ID,
    defaultSpaceId: DEFAULT_PLATFORM_SPACE_ID,
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:00:00.000Z"
  };
}

function projectService(role: PlatformProjectRole, memberUserId: string): PlatformProjectService {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    listProjects: unused,
    getProject: async (projectId, options = {}) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-06-05T00:00:00.000Z",
      project: options.unrestricted || options.actor === memberUserId
        ? projectRecord(projectId, memberUserId, role)
        : null
    }),
    createProject: unused,
    listProjectMembers: unused,
    updateProjectMember: unused,
    removeProjectMember: unused,
    listResourceTypes: unused,
    listResources: unused,
    createResource: unused,
    updateResource: unused,
    archiveResource: unused,
    listResourceFiles: unused,
    readResourceFile: unused
  };
}

function projectRecord(projectId: string, memberUserId: string, role: PlatformProjectRole): PlatformProjectRecord {
  return {
    projectId,
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-06-05T00:00:00.000Z",
    createdBy: "owner_user",
    updatedAt: "2026-06-05T00:00:00.000Z",
    updatedBy: "owner_user",
    tags: [],
    members: [{
      principalId: memberUserId,
      role,
      addedAt: "2026-06-05T00:00:00.000Z",
      addedBy: "owner_user"
    }]
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => resolve());
    server.once("error", reject);
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
