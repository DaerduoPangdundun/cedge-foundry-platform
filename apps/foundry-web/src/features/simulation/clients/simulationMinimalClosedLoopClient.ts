import type {
  SimulationCapabilitiesResponse,
  SimulationEventsQuery,
  SimulationEventsResponse,
  SimulationMetricsQuery,
  SimulationMetricsResponse,
  SimulationMetricRollupQueryResult,
  SimulationMetricSeriesQueryResult,
  SimulationProposalEvidenceResponse,
  SimulationRunCreateRequest,
  SimulationRunResponse,
  SimulationScenarioCreateRequest,
  SimulationScenarioResponse,
  SimulationSpatialRegionMembershipResponse,
  SimulationStateQuery,
  SimulationStateResponse,
  SimulationTickAdvanceRequest,
  SimulationTickResponse,
  SimulationWorkerCallbackResponse,
  SimulationWorkerClaimResponse,
  SimulationWorkerJobEnqueueResponse,
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import { loadSimulationCapabilities } from "./simulationCapabilitiesClient";
import { createSimulationRun, createSimulationScenario, advanceSimulationTick } from "./simulationLedgerClient";
import { loadSimulationEvents, loadSimulationMetrics, loadSimulationState } from "./simulationLedgerReadClient";
import { loadSimulationMetricRollup, type SimulationMetricRollupClientQuery } from "./simulationMetricRollupClient";
import { loadSimulationMetricSeries, type SimulationMetricSeriesClientQuery } from "./simulationMetricSeriesClient";
import { loadSimulationProposalEvidence, type SimulationProposalEvidenceClientQuery } from "./simulationProposalEvidenceClient";
import {
  loadSimulationSpatialRegionMembership,
  type SimulationSpatialRegionMembershipClientQuery
} from "./simulationSpatialClient";
import {
  loadSimulationWorkerJob,
  loadSimulationWorkerJobResults,
  loadSimulationWorkerJobs,
  loadSimulationWorkerOutputReplay,
  loadSimulationWorkerResult,
  loadSimulationWorkerTickResults,
  type SimulationWorkerJobListQuery,
  type SimulationWorkerJobListResponse,
  type SimulationWorkerJobResponse,
  type SimulationWorkerOutputReplayResponse,
  type SimulationWorkerResultListQuery,
  type SimulationWorkerResultListResponse,
  type SimulationWorkerResultResponse
} from "./simulationWorkerQueryClient";
import {
  claimSimulationWorkerJob,
  enqueueSimulationWorkerJob,
  submitSimulationWorkerCallback,
  type SimulationWorkerCallbackHeaders,
  type SimulationWorkerClaimRequest,
  type SimulationWorkerJobEnqueueRequest
} from "./simulationWorkerWriteClient";
import type { ScopedSimulationUrl } from "./simulationClientUrl";

export interface SimulationMinimalClosedLoopRequest {
  eventQuery?: SimulationEventsQuery;
  metricQuery?: SimulationMetricsQuery;
  proposalEvidenceQuery?: SimulationProposalEvidenceClientQuery;
  rollupQuery?: SimulationMetricRollupClientQuery;
  seriesQuery?: SimulationMetricSeriesClientQuery;
  run?: SimulationRunCreateRequest;
  scenario: SimulationScenarioCreateRequest;
  spatialQuery?: {
    query?: SimulationSpatialRegionMembershipClientQuery;
    regionId: string;
  };
  stateQuery?: SimulationStateQuery;
  tick: SimulationTickAdvanceRequest;
  workerQuery?: SimulationMinimalClosedLoopWorkerQuery;
  workerWrite?: SimulationMinimalClosedLoopWorkerWrite;
}

export interface SimulationMinimalClosedLoopWorkerQuery {
  job?: {
    jobId: string;
  };
  jobResults?: {
    jobId: string;
    query?: SimulationWorkerResultListQuery;
  };
  jobs?: SimulationWorkerJobListQuery;
  outputReplay?: {
    resultId: string;
  };
  result?: {
    resultId: string;
  };
  tickResults?: {
    query?: SimulationWorkerResultListQuery;
    tickIndex?: number;
  };
}

export interface SimulationMinimalClosedLoopWorkerWrite {
  callback?: {
    headers?: SimulationWorkerCallbackHeaders;
    jobId?: string;
    result: SimulationWorkerResultEnvelope;
    tickIndex?: number;
  };
  claim?: {
    headers?: SimulationWorkerCallbackHeaders;
    request?: SimulationWorkerClaimRequest;
  };
  enqueue?: SimulationWorkerJobEnqueueRequest;
}

export interface SimulationMinimalClosedLoopResult {
  capabilities: SimulationCapabilitiesResponse;
  events: SimulationEventsResponse;
  metrics: SimulationMetricsResponse;
  plan: SimulationMinimalClosedLoopStep[];
  proposalEvidence?: SimulationProposalEvidenceResponse;
  readiness: SimulationMinimalClosedLoopReadiness;
  rollup?: SimulationMetricRollupQueryResult;
  series?: SimulationMetricSeriesQueryResult;
  run: SimulationRunResponse;
  scenario: SimulationScenarioResponse;
  spatialRegionMembership?: SimulationSpatialRegionMembershipResponse;
  state: SimulationStateResponse;
  tick: SimulationTickResponse;
  workerCallback?: SimulationWorkerCallbackResponse;
  workerClaim?: SimulationWorkerClaimResponse;
  workerJobEnqueue?: SimulationWorkerJobEnqueueResponse;
  workerJob?: SimulationWorkerJobResponse;
  workerJobResults?: SimulationWorkerResultListResponse;
  workerJobs?: SimulationWorkerJobListResponse;
  workerOutputReplay?: SimulationWorkerOutputReplayResponse;
  workerResult?: SimulationWorkerResultResponse;
  workerTickResults?: SimulationWorkerResultListResponse;
}

export interface SimulationMinimalClosedLoopReadiness {
  blockers: string[];
  canRun: boolean;
  requestIssues: string[];
  requiredSurfaces: SimulationMinimalClosedLoopSurface[];
  warnings: string[];
}

export type SimulationMinimalClosedLoopStepId =
  | "load_capabilities"
  | "create_scenario"
  | "create_run"
  | "advance_tick"
  | "load_events"
  | "load_metrics"
  | "load_state"
  | "load_rollup"
  | "load_metric_series"
  | "load_spatial_region_membership"
  | "load_proposal_evidence"
  | "enqueue_worker_job"
  | "claim_worker_job"
  | "submit_worker_callback"
  | "load_worker_jobs"
  | "load_worker_job"
  | "load_worker_job_results"
  | "load_worker_tick_results"
  | "load_worker_result"
  | "load_worker_output_replay";

export interface SimulationMinimalClosedLoopStep {
  id: SimulationMinimalClosedLoopStepId;
  mutatesLedger: boolean;
  requiredSurface?: SimulationMinimalClosedLoopSurface;
}

export interface SimulationMinimalClosedLoopReadinessResult {
  capabilities: SimulationCapabilitiesResponse;
  plan: SimulationMinimalClosedLoopStep[];
  readiness: SimulationMinimalClosedLoopReadiness;
}

export class SimulationMinimalClosedLoopReadinessError extends Error {
  constructor(
    readonly capabilities: SimulationCapabilitiesResponse,
    readonly readiness: SimulationMinimalClosedLoopReadiness
  ) {
    super(`simulation minimal closed loop is not ready: ${readiness.blockers.join("; ")}`);
  }
}

export type SimulationMinimalClosedLoopSurface =
  | "runtime"
  | "store"
  | "rollups"
  | "spatial"
  | "proposal_evidence"
  | "workers"
  | "replay_evidence";

export function simulationMinimalClosedLoopRequiredSurfaces(
  request: SimulationMinimalClosedLoopRequest
): SimulationMinimalClosedLoopSurface[] {
  const surfaces: SimulationMinimalClosedLoopSurface[] = ["runtime", "store"];
  pushSurface(surfaces, request.rollupQuery || request.seriesQuery ? "rollups" : undefined);
  pushSurface(surfaces, request.spatialQuery ? "spatial" : undefined);
  pushSurface(surfaces, request.proposalEvidenceQuery ? "proposal_evidence" : undefined);
  pushSurface(surfaces, hasWorkerWrites(request.workerWrite) ? "workers" : undefined);
  pushSurface(surfaces, hasWorkerReads(request.workerQuery) ? "workers" : undefined);
  pushSurface(surfaces, request.workerQuery?.outputReplay ? "replay_evidence" : undefined);
  return surfaces;
}

export function simulationMinimalClosedLoopRequestIssues(
  request: SimulationMinimalClosedLoopRequest
): string[] {
  const issues: string[] = [];
  if (!request.scenario.name.trim()) issues.push("simulation scenario name is required");
  if (request.rollupQuery && !request.rollupQuery.metricKey.trim()) {
    issues.push("simulation rollup metricKey is required");
  }
  if (request.seriesQuery && !request.seriesQuery.metricKey.trim()) {
    issues.push("simulation metric series metricKey is required");
  }
  if (request.spatialQuery && !request.spatialQuery.regionId.trim()) {
    issues.push("simulation spatial regionId is required");
  }
  collectWorkerQueryIssues(issues, request.workerQuery);
  collectWorkerWriteIssues(issues, request.workerWrite);
  return issues;
}

export function simulationMinimalClosedLoopPlan(
  request: SimulationMinimalClosedLoopRequest
): SimulationMinimalClosedLoopStep[] {
  const steps: SimulationMinimalClosedLoopStep[] = [
    { id: "load_capabilities", mutatesLedger: false, requiredSurface: "runtime" },
    { id: "create_scenario", mutatesLedger: true, requiredSurface: "store" },
    { id: "create_run", mutatesLedger: true, requiredSurface: "store" },
    { id: "advance_tick", mutatesLedger: true, requiredSurface: "store" },
    { id: "load_events", mutatesLedger: false, requiredSurface: "store" },
    { id: "load_metrics", mutatesLedger: false, requiredSurface: "store" },
    { id: "load_state", mutatesLedger: false, requiredSurface: "store" }
  ];
  if (request.rollupQuery) {
    steps.push({ id: "load_rollup", mutatesLedger: false, requiredSurface: "rollups" });
  }
  if (request.seriesQuery) {
    steps.push({ id: "load_metric_series", mutatesLedger: false, requiredSurface: "rollups" });
  }
  if (request.spatialQuery) {
    steps.push({ id: "load_spatial_region_membership", mutatesLedger: false, requiredSurface: "spatial" });
  }
  if (request.proposalEvidenceQuery) {
    steps.push({ id: "load_proposal_evidence", mutatesLedger: false, requiredSurface: "proposal_evidence" });
  }
  if (request.workerWrite?.enqueue) {
    steps.push({ id: "enqueue_worker_job", mutatesLedger: true, requiredSurface: "workers" });
  }
  if (request.workerWrite?.claim) {
    steps.push({ id: "claim_worker_job", mutatesLedger: true, requiredSurface: "workers" });
  }
  if (request.workerWrite?.callback) {
    steps.push({ id: "submit_worker_callback", mutatesLedger: true, requiredSurface: "workers" });
  }
  if (request.workerQuery?.jobs) {
    steps.push({ id: "load_worker_jobs", mutatesLedger: false, requiredSurface: "workers" });
  }
  if (request.workerQuery?.job) {
    steps.push({ id: "load_worker_job", mutatesLedger: false, requiredSurface: "workers" });
  }
  if (request.workerQuery?.jobResults) {
    steps.push({ id: "load_worker_job_results", mutatesLedger: false, requiredSurface: "workers" });
  }
  if (request.workerQuery?.tickResults) {
    steps.push({ id: "load_worker_tick_results", mutatesLedger: false, requiredSurface: "workers" });
  }
  if (request.workerQuery?.result) {
    steps.push({ id: "load_worker_result", mutatesLedger: false, requiredSurface: "workers" });
  }
  if (request.workerQuery?.outputReplay) {
    steps.push({ id: "load_worker_output_replay", mutatesLedger: false, requiredSurface: "replay_evidence" });
  }
  return steps;
}

export function simulationMinimalClosedLoopReadiness(
  capabilities: SimulationCapabilitiesResponse,
  request: SimulationMinimalClosedLoopRequest
): SimulationMinimalClosedLoopReadiness {
  const requestIssues = simulationMinimalClosedLoopRequestIssues(request);
  const blockers: string[] = [...requestIssues];
  const requiredSurfaces = simulationMinimalClosedLoopRequiredSurfaces(request);
  const warnings: string[] = [...capabilities.warnings];

  for (const surface of requiredSurfaces) {
    requireSurfaceReady(blockers, surface, capabilities);
  }
  if (capabilities.isolation.externalWrites !== "proposal_only") {
    warnings.push("simulation external write isolation is not proposal_only");
  }

  return {
    blockers,
    canRun: blockers.length === 0,
    requestIssues,
    requiredSurfaces,
    warnings
  };
}

export async function loadSimulationMinimalClosedLoopReadiness(
  request: SimulationMinimalClosedLoopRequest
): Promise<SimulationMinimalClosedLoopReadinessResult> {
  const capabilities = await loadSimulationCapabilities();
  return {
    capabilities,
    plan: simulationMinimalClosedLoopPlan(request),
    readiness: simulationMinimalClosedLoopReadiness(capabilities, request)
  };
}

export async function runSimulationMinimalClosedLoop(
  scopedSimulationUrl: ScopedSimulationUrl,
  request: SimulationMinimalClosedLoopRequest
): Promise<SimulationMinimalClosedLoopResult> {
  const capabilities = await loadSimulationCapabilities();
  const readiness = simulationMinimalClosedLoopReadiness(capabilities, request);
  if (!readiness.canRun) {
    throw new SimulationMinimalClosedLoopReadinessError(capabilities, readiness);
  }
  const scenario = await createSimulationScenario(scopedSimulationUrl, request.scenario);
  const run = await createSimulationRun(scopedSimulationUrl, scenario.scenario.scenarioId, request.run);
  const tick = await advanceSimulationTick(scopedSimulationUrl, run.run.runId, request.tick);
  const workerJobEnqueue = request.workerWrite?.enqueue
    ? await enqueueSimulationWorkerJob(scopedSimulationUrl, run.run.runId, request.workerWrite.enqueue)
    : undefined;
  const workerClaim = request.workerWrite?.claim
    ? await claimSimulationWorkerJob(
      scopedSimulationUrl,
      {
        ...request.workerWrite.claim.request,
        runId: request.workerWrite.claim.request?.runId ?? run.run.runId,
        tickIndex: request.workerWrite.claim.request?.tickIndex ?? tick.tick.tickIndex
      },
      request.workerWrite.claim.headers ?? {}
    )
    : undefined;
  const callback = request.workerWrite?.callback;
  const callbackJobId = callback?.jobId
    ?? workerClaim?.job?.jobId
    ?? workerJobEnqueue?.job.jobId;
  const workerCallback = callback && callbackJobId
    ? await submitSimulationWorkerCallback(
      scopedSimulationUrl,
      run.run.runId,
      callbackJobId,
      callback.tickIndex ?? tick.tick.tickIndex,
      callback.result,
      callback.headers ?? {}
    )
    : undefined;
  const [
    events,
    metrics,
    state,
    rollup,
    series,
    spatialRegionMembership,
    proposalEvidence,
    workerJobs,
    workerJob,
    workerJobResults,
    workerTickResults,
    workerResult,
    workerOutputReplay
  ] = await Promise.all([
    loadSimulationEvents(scopedSimulationUrl, run.run.runId, request.eventQuery),
    loadSimulationMetrics(scopedSimulationUrl, run.run.runId, request.metricQuery),
    loadSimulationState(scopedSimulationUrl, run.run.runId, request.stateQuery),
    request.rollupQuery
      ? loadSimulationMetricRollup(scopedSimulationUrl, run.run.runId, request.rollupQuery)
      : Promise.resolve(undefined),
    request.seriesQuery
      ? loadSimulationMetricSeries(scopedSimulationUrl, run.run.runId, request.seriesQuery)
      : Promise.resolve(undefined),
    request.spatialQuery
      ? loadSimulationSpatialRegionMembership(
        scopedSimulationUrl,
        run.run.runId,
        request.spatialQuery.regionId,
        request.spatialQuery.query
      )
      : Promise.resolve(undefined),
    request.proposalEvidenceQuery
      ? loadSimulationProposalEvidence(scopedSimulationUrl, run.run.runId, request.proposalEvidenceQuery)
      : Promise.resolve(undefined),
    request.workerQuery?.jobs
      ? loadSimulationWorkerJobs(scopedSimulationUrl, run.run.runId, request.workerQuery.jobs)
      : Promise.resolve(undefined),
    request.workerQuery?.job
      ? loadSimulationWorkerJob(scopedSimulationUrl, run.run.runId, request.workerQuery.job.jobId)
      : Promise.resolve(undefined),
    request.workerQuery?.jobResults
      ? loadSimulationWorkerJobResults(
        scopedSimulationUrl,
        run.run.runId,
        request.workerQuery.jobResults.jobId,
        request.workerQuery.jobResults.query
      )
      : Promise.resolve(undefined),
    request.workerQuery?.tickResults
      ? loadSimulationWorkerTickResults(
        scopedSimulationUrl,
        run.run.runId,
        request.workerQuery.tickResults.tickIndex ?? tick.tick.tickIndex,
        request.workerQuery.tickResults.query
      )
      : Promise.resolve(undefined),
    request.workerQuery?.result
      ? loadSimulationWorkerResult(scopedSimulationUrl, run.run.runId, request.workerQuery.result.resultId)
      : Promise.resolve(undefined),
    request.workerQuery?.outputReplay
      ? loadSimulationWorkerOutputReplay(
        scopedSimulationUrl,
        run.run.runId,
        request.workerQuery.outputReplay.resultId
      )
      : Promise.resolve(undefined)
  ]);

  return {
    capabilities,
    events,
    metrics,
    plan: simulationMinimalClosedLoopPlan(request),
    proposalEvidence,
    readiness,
    rollup,
    series,
    run,
    scenario,
    spatialRegionMembership,
    state,
    tick,
    workerCallback,
    workerClaim,
    workerJobEnqueue,
    workerJob,
    workerJobResults,
    workerJobs,
    workerOutputReplay,
    workerResult,
    workerTickResults
  };
}

function requireSurfaceReady(
  blockers: string[],
  surface: SimulationMinimalClosedLoopSurface,
  capabilities: SimulationCapabilitiesResponse
): void {
  if (surface === "runtime") requireReady(blockers, "runtime", capabilities.readiness.runtime.status);
  if (surface === "store") requireReady(blockers, "store", capabilities.readiness.store.status);
  if (surface === "rollups") requireReady(blockers, "rollups", capabilities.surfaces.rollups.status);
  if (surface === "spatial") requireReady(blockers, "spatial", capabilities.surfaces.spatial.status);
  if (surface === "proposal_evidence") {
    requireReady(blockers, "proposal evidence", capabilities.surfaces.proposals.status);
  }
  if (surface === "workers") requireReady(blockers, "workers", capabilities.surfaces.workers.status);
  if (surface === "replay_evidence") {
    requireReady(blockers, "replay evidence", capabilities.surfaces.replayEvidence.status);
  }
}

function pushSurface(
  surfaces: SimulationMinimalClosedLoopSurface[],
  surface: SimulationMinimalClosedLoopSurface | undefined
): void {
  if (surface && !surfaces.includes(surface)) surfaces.push(surface);
}

function requireReady(blockers: string[], label: string, status: string): void {
  if (status !== "ready") blockers.push(`simulation ${label} is ${status}`);
}

function collectWorkerQueryIssues(
  issues: string[],
  workerQuery: SimulationMinimalClosedLoopWorkerQuery | undefined
): void {
  if (!workerQuery) return;
  if (workerQuery.job && !workerQuery.job.jobId.trim()) {
    issues.push("simulation worker jobId is required");
  }
  if (workerQuery.jobResults && !workerQuery.jobResults.jobId.trim()) {
    issues.push("simulation worker job results jobId is required");
  }
  if (workerQuery.result && !workerQuery.result.resultId.trim()) {
    issues.push("simulation worker resultId is required");
  }
  if (workerQuery.outputReplay && !workerQuery.outputReplay.resultId.trim()) {
    issues.push("simulation worker output replay resultId is required");
  }
}

function collectWorkerWriteIssues(
  issues: string[],
  workerWrite: SimulationMinimalClosedLoopWorkerWrite | undefined
): void {
  if (!workerWrite) return;
  if (workerWrite.callback && !workerWrite.callback.jobId?.trim() && !workerWrite.claim && !workerWrite.enqueue) {
    issues.push("simulation worker callback jobId is required when no enqueue or claim step can provide it");
  }
}

function hasWorkerReads(workerQuery: SimulationMinimalClosedLoopWorkerQuery | undefined): boolean {
  return !!workerQuery && (
    !!workerQuery.jobs
    || !!workerQuery.job
    || !!workerQuery.jobResults
    || !!workerQuery.tickResults
    || !!workerQuery.result
    || !!workerQuery.outputReplay
  );
}

function hasWorkerWrites(workerWrite: SimulationMinimalClosedLoopWorkerWrite | undefined): boolean {
  return !!workerWrite && (
    !!workerWrite.enqueue
    || !!workerWrite.claim
    || !!workerWrite.callback
  );
}
