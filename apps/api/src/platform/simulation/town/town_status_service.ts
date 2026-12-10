import type {
  SimulationEventsResponse,
  SimulationMetric,
  SimulationMetricsResponse,
  SimulationObjectState,
  SimulationProjectScope,
  SimulationProposalEvidenceResponse,
  SimulationRunResponse,
  SimulationStateResponse,
  SimulationTownStatusResponse
} from "#shared/simulation";
import type { PlatformSimulationService } from "../../../core/runtime/platform_runtime_services.js";
import type { SimulationWorkerJobStatus } from "../workers/contracts/simulation_worker_job_lifecycle.js";

export interface TownStatusWorkerJobQueries {
  listRunJobs(input: {
    limit?: number;
    runId: string;
    scope?: SimulationProjectScope;
    status?: SimulationWorkerJobStatus | SimulationWorkerJobStatus[];
    tickIndex?: number;
  }): Promise<{
    jobs: Array<{
      jobId: string;
      status: SimulationWorkerJobStatus;
      updatedAt: string;
    }>;
  }>;
}

export interface TownStatusLoadOptions {
  eventLimit?: number;
  metricLimit?: number;
  recommendationLimit?: number;
  stateLimit?: number;
  workerJobQueries?: TownStatusWorkerJobQueries;
}

export async function loadTownStatus(
  simulation: PlatformSimulationService,
  run: SimulationRunResponse,
  scope: SimulationProjectScope,
  options: TownStatusLoadOptions = {}
): Promise<SimulationTownStatusResponse> {
  const stateLimit = options.stateLimit ?? 200;
  const metricLimit = options.metricLimit ?? 200;
  const eventLimit = options.eventLimit ?? 50;
  const recommendationLimit = options.recommendationLimit ?? 20;
  const [state, metrics, events, proposalEvidence, ...resourceMetricResponses] = await Promise.all([
    simulation.listState(run.run.runId, { limit: stateLimit }, scope),
    simulation.listMetrics(run.run.runId, { limit: metricLimit }, scope),
    simulation.listEvents(run.run.runId, { limit: eventLimit }, scope),
    simulation.proposalEvidence({
      eventType: "town.policy.recommendation",
      limit: recommendationLimit,
      runId: run.run.runId
    }, scope),
    ...TOWN_STATUS_RESOURCE_METRIC_KEYS.map((metricKey) => simulation.listMetrics(
      run.run.runId,
      { limit: 5, metricKey },
      scope
    ))
  ]);
  const mergedMetrics = townStatusMetricsResponse(metrics, resourceMetricResponses);
  const workerQueue = await townStatusWorkerQueueSummary(run, scope, options.workerJobQueries);
  return townStatusResponse({
    events,
    metrics: mergedMetrics,
    proposalEvidence,
    run,
    state,
    workerQueue
  });
}

const TOWN_STATUS_RESOURCE_METRIC_KEYS = [
  "town.resource.budget",
  "town.resource.food",
  "town.resource.labor",
  "town.resource.power",
  "town.resource.water"
] as const;

function townStatusMetricsResponse(
  base: SimulationMetricsResponse,
  supplements: readonly SimulationMetricsResponse[]
): SimulationMetricsResponse {
  const metrics = new Map<string, SimulationMetric>();
  for (const metric of [
    ...base.items,
    ...supplements.flatMap((response) => response.items)
  ]) {
    metrics.set(townMetricIdentity(metric), metric);
  }
  return {
    ...base,
    items: Array.from(metrics.values())
      .sort((left, right) => right.tickIndex - left.tickIndex || left.metricKey.localeCompare(right.metricKey))
  };
}

function townMetricIdentity(metric: SimulationMetric): string {
  return metric.metricId || [
    metric.metricKey,
    metric.tickIndex,
    metric.scopeType,
    metric.scopeId ?? ""
  ].join(":");
}

async function townStatusWorkerQueueSummary(
  run: SimulationRunResponse,
  scope: SimulationProjectScope,
  workerJobQueries: TownStatusWorkerJobQueries | undefined
): Promise<SimulationTownStatusResponse["summary"]["workerQueue"]> {
  const nextTickIndex = run.run.currentTick + 1;
  if (!workerJobQueries) {
    return {
      activeJobCount: 0,
      mode: "not_configured",
      nextTickIndex
    };
  }
  const jobs = await workerJobQueries.listRunJobs({
    limit: 10,
    runId: run.run.runId,
    scope,
    status: ["queued", "leased", "retry_wait"],
    tickIndex: nextTickIndex
  });
  const latest = jobs.jobs
    .slice()
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
  return {
    activeJobCount: jobs.jobs.length,
    ...(latest ? { latestJobId: latest.jobId, latestJobStatus: latest.status } : {}),
    mode: jobs.jobs.length > 0 ? "active" : "idle",
    nextTickIndex
  };
}

function townStatusResponse(input: {
  events: SimulationEventsResponse;
  metrics: SimulationMetricsResponse;
  proposalEvidence: SimulationProposalEvidenceResponse;
  run: SimulationRunResponse;
  state: SimulationStateResponse;
  workerQueue: SimulationTownStatusResponse["summary"]["workerQueue"];
}): SimulationTownStatusResponse {
  return {
    ok: true,
    kind: "simulation_town_status",
    generatedAt: new Date().toISOString(),
    run: input.run,
    state: input.state,
    metrics: input.metrics,
    events: input.events,
    proposalEvidence: input.proposalEvidence,
    summary: townStatusSummary(input)
  };
}

function townStatusSummary(input: {
  events: SimulationEventsResponse;
  metrics: SimulationMetricsResponse;
  proposalEvidence: SimulationProposalEvidenceResponse;
  run: SimulationRunResponse;
  state: SimulationStateResponse;
  workerQueue: SimulationTownStatusResponse["summary"]["workerQueue"];
}): SimulationTownStatusResponse["summary"] {
  const states = input.state.items;
  const residents = states.filter((state) => state.objectTypeId === "town_resident");
  return {
    currentTick: input.run.run.currentTick,
    districtCount: states.filter((state) => state.objectTypeId === "town_district").length,
    eventCount: input.events.items.length,
    facilityCount: states.filter((state) => state.objectTypeId === "town_facility").length,
    metricCount: input.metrics.items.length,
    policyEffectCount: states.filter((state) => state.objectTypeId === "town_policy_effect").length,
    recommendationCount: input.proposalEvidence.evidence.proposalActions?.length ?? input.events.items.filter((event) => event.eventType === "town.policy.recommendation").length,
    residentCount: residents.length,
    resourceMetrics: latestTownResourceMetrics(input.metrics.items),
    residentRisk: townResidentRiskSummary(residents),
    runId: input.run.run.runId,
    stateCount: states.length,
    workerQueue: input.workerQueue
  };
}

function latestTownResourceMetrics(metrics: readonly SimulationMetric[]): SimulationTownStatusResponse["summary"]["resourceMetrics"] {
  const latest = new Map<string, SimulationMetric>();
  for (const metric of metrics) {
    if (!metric.metricKey.startsWith("town.resource.")) continue;
    const existing = latest.get(metric.metricKey);
    if (!existing || metric.tickIndex >= existing.tickIndex) {
      latest.set(metric.metricKey, metric);
    }
  }
  return Array.from(latest.values())
    .sort((left, right) => left.metricKey.localeCompare(right.metricKey))
    .map((metric) => ({
      metricKey: metric.metricKey,
      resourceKind: townResourceKind(metric),
      metricValue: metric.metricValue,
      ...(metric.unit ? { unit: metric.unit } : {}),
      ...(numberFromMetricDimension(metric.dimensions.capacity) !== undefined ? { capacity: numberFromMetricDimension(metric.dimensions.capacity) } : {}),
      ...(numberFromMetricDimension(metric.dimensions.trendPerHour) !== undefined ? { trendPerHour: numberFromMetricDimension(metric.dimensions.trendPerHour) } : {}),
      tickIndex: metric.tickIndex
    }));
}

function townResourceKind(metric: SimulationMetric): string {
  const dimension = metric.dimensions.resourceKind;
  if (typeof dimension === "string" && dimension.trim()) return dimension.trim();
  return metric.metricKey.slice("town.resource.".length) || metric.metricKey;
}

function townResidentRiskSummary(residents: readonly SimulationObjectState[]): SimulationTownStatusResponse["summary"]["residentRisk"] {
  const stressValues = residents.map((resident) => ratioFromState(resident.state.stress));
  const serviceNeedValues = residents.map((resident) => ratioFromState(resident.state.serviceNeed));
  return {
    averageServiceNeed: roundedAverage(serviceNeedValues),
    averageStress: roundedAverage(stressValues),
    identityUnlinkedCount: residents.filter((resident) => resident.state.identityReadiness === "unlinked").length,
    serviceNeedWatchCount: serviceNeedValues.filter((value) => value >= 0.72).length,
    stressWatchCount: stressValues.filter((value) => value >= 0.66).length
  };
}

function ratioFromState(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value > 1 ? value / 100 : value));
}

function roundedAverage(values: readonly number[]): number {
  if (!values.length) return 0;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 1000) / 1000;
}

function numberFromMetricDimension(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
