import type { PageEnvelope } from "./pagination.js";

export type SimulationScenarioId = string;
export type SimulationRunId = string;
export type SimulationTickId = string;
export type SimulationEventId = string;
export type SimulationMetricId = string;
export type SimulationActionIntentId = string;

export type SimulationProfile =
  | "operations"
  | "throughput"
  | "city"
  | "factory"
  | "supply_chain"
  | "quality"
  | "custom"
  | (string & {});

export type SimulationScenarioStatus = "draft" | "active" | "archived";
export type SimulationRunStatus = "created" | "running" | "completed" | "failed" | "cancelled";
export type SimulationTickStatus = "completed" | "failed";
export type SimulationClockMode = "manual" | "batch" | "scheduled";
export type SimulationActorType = "user" | "system" | "agent" | "worker";
export type SimulationScopeType = "run" | "scenario" | "object" | "object_type" | "region" | "node" | (string & {});
export type SimulationWorkerResultStatus = "completed" | "failed";
export const SIMULATION_DECISION_OPTION_RECOMMENDATION_EVENT_TYPE = "simulation.decision_option.recommended";

export interface SimulationVersionedComponentReference {
  id: string;
  version: string;
}

/**
 * Immutable execution identity selected by the server-side profile registry.
 * Optional on the wire so historical runs remain readable; every newly
 * created run in a profile-aware runtime must carry it.
 */
export interface SimulationRunProfileBinding {
  profileId: SimulationProfile;
  profileVersion: string;
  inputSchemaVersion: string;
  executionMode: "inline" | "worker" | "hybrid";
  rulePack: SimulationVersionedComponentReference;
  predictionModel?: SimulationVersionedComponentReference;
  solver?: SimulationVersionedComponentReference;
  parametersHash: string;
}

export interface SimulationProjectScope {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
}

export interface SimulationIsolationPolicy {
  mode: "detached";
  externalWrites: "proposal_only";
  snapshotPolicy: "none" | "manual" | "object_set_snapshot";
}

/**
 * Stable anti-corruption boundary between Foundry applications and an
 * independently deployed Simulation runtime. Foundry contributes versioned
 * source identities; a profile adapter owns all domain-specific assumptions.
 */
export const SIMULATION_PREVIEW_EXCHANGE_SCHEMA_VERSION = "platform.simulation-preview-exchange/v1" as const;
export const SIMULATION_EXCHANGE_JOB_SCHEMA_VERSION = "platform.simulation-exchange-job/v1" as const;
export const SIMULATION_PROFILE_BINDING_SCHEMA_VERSION = "platform.simulation-profile-binding/v1" as const;
export const SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION =
  "platform.simulation-worker-profile-capability/v1" as const;
export const SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION =
  "platform.simulation-worker-registration/v1" as const;
export const SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION =
  "platform.simulation-worker-heartbeat/v1" as const;
export const SIMULATION_WORKER_FLEET_SAMPLER_STATE_SCHEMA_VERSION =
  "platform.simulation-worker-fleet-sampler-state/v1" as const;
export const SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION =
  "platform.simulation-worker-fleet-sampler-coordination/v1" as const;
export const SIMULATION_EXCHANGE_JOBS_ROUTE = "/api/simulations/exchanges/jobs" as const;
export const SIMULATION_WORKER_METRICS_ROUTE = "/api/simulation-workers/metrics" as const;
export const SIMULATION_WORKER_TELEMETRY_OBSERVATIONS_ROUTE =
  "/api/simulation-workers/telemetry/observations" as const;
export const SIMULATION_WORKER_TELEMETRY_ALERT_EVENTS_ROUTE =
  "/api/simulation-workers/telemetry/alert-events" as const;
export const SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_ROUTE =
  "/api/simulation-workers/telemetry/sampler-coordination" as const;
export const SIMULATION_WORKER_FLEET_SCALING_RECOMMENDATION_ROUTE =
  "/api/simulation-workers/scaling/recommendation" as const;
export const SIMULATION_WORKER_FLEET_SCALING_EVALUATIONS_ROUTE =
  "/api/simulation-workers/scaling/evaluations" as const;
export const SIMULATION_WORKER_FLEET_SCALING_PROPOSAL_DRAFT_ROUTE =
  "/api/simulation-workers/scaling/proposal-draft" as const;
export const SIMULATION_WORKER_FLEET_CAPACITY_HANDOFF_ROUTE =
  "/api/simulation-workers/scaling/capacity-handoffs" as const;

/** Public coordinator state. Fencing tokens are intentionally absent. */
export interface SimulationWorkerFleetSamplerState {
  schemaVersion: typeof SIMULATION_WORKER_FLEET_SAMPLER_STATE_SCHEMA_VERSION;
  ownerId: string;
  leaseAcquiredAt: string;
  leaseExpiresAt: string;
  intervalMs?: number;
  consecutiveFailures?: number;
  inProgress: boolean;
  lastCompletedAt?: string;
  lastError?: string;
  lastFailedProjectCount?: number;
  lastSampledProjectCount?: number;
  nextEligibleAt?: string;
  updatedAt: string;
}

export interface SimulationWorkerFleetSamplerLease extends SimulationWorkerFleetSamplerState {
  leaseToken: string;
}

export type SimulationWorkerFleetSamplerPublicState = Omit<SimulationWorkerFleetSamplerState, "ownerId">;

export type SimulationWorkerFleetSamplerCoordinationRequest =
  | {
      schemaVersion: typeof SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION;
      action: "acquire";
      intervalMs: number;
      leaseMs: number;
      now: string;
      ownerId: string;
    }
  | {
      schemaVersion: typeof SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION;
      action: "complete";
      completedAt: string;
      failedProjectCount: number;
      leaseToken: string;
      sampledProjectCount: number;
    }
  | {
      schemaVersion: typeof SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION;
      action: "fail";
      error: string;
      failedAt: string;
      leaseToken: string;
    };

export type SimulationWorkerFleetSamplerCoordinationResponse =
  | {
      ok: true;
      schemaVersion: typeof SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION;
      kind: "simulation_worker_fleet_sampler_coordination";
      action: "acquire";
      acquired: true;
      state: SimulationWorkerFleetSamplerLease;
    }
  | {
      ok: true;
      schemaVersion: typeof SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION;
      kind: "simulation_worker_fleet_sampler_coordination";
      action: "acquire";
      acquired: false;
      reason: "lease_held" | "backoff";
      state?: SimulationWorkerFleetSamplerPublicState;
    }
  | {
      ok: true;
      schemaVersion: typeof SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION;
      kind: "simulation_worker_fleet_sampler_coordination";
      action: "complete" | "fail" | "status";
      accepted?: boolean;
      state?: SimulationWorkerFleetSamplerPublicState;
    };

export interface SimulationExchangeCompatibilityDescriptor {
  requestSchemaVersions: string[];
  jobSchemaVersions: string[];
  inputSchemaVersions: string[];
  projectionSchemaVersions: string[];
}

/** Caller-frozen expectation checked again by the server-side exchange boundary. */
export interface SimulationExchangeProfileBinding {
  schemaVersion: typeof SIMULATION_PROFILE_BINDING_SCHEMA_VERSION;
  profileId: SimulationProfile;
  profileVersion: string;
  manifestDigest: string;
  inputSchemaVersion: string;
  acceptedProjectionSchemaVersions: string[];
  actionTypeIds: string[];
}

/** Exact worker implementation identity used for capability-aware queue placement. */
export interface SimulationWorkerProfileCapability {
  schemaVersion: typeof SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION;
  profileId: SimulationProfile;
  profileVersion: string;
  manifestDigest: string;
  /** Schema consumed by the independently deployed tick runner. */
  executionInputSchemaVersion: string;
  /** Domain exchange schema consumed by the platform adapter before Run creation. */
  exchangeInputSchemaVersion: string;
  projectionSchemaVersion: string;
  rulePack: SimulationVersionedComponentReference;
}

export function simulationWorkerProfileCapabilityKey(
  capability: SimulationWorkerProfileCapability
): string {
  return [
    capability.schemaVersion,
    capability.profileId,
    capability.profileVersion,
    capability.manifestDigest,
    capability.executionInputSchemaVersion,
    capability.exchangeInputSchemaVersion,
    capability.projectionSchemaVersion,
    capability.rulePack.id,
    capability.rulePack.version
  ].map((value) => encodeURIComponent(value)).join("|");
}

export interface SimulationPreviewExchangeRequest<TAssumptions = Record<string, unknown>> extends SimulationProjectScope {
  schemaVersion: typeof SIMULATION_PREVIEW_EXCHANGE_SCHEMA_VERSION;
  simulationBinding: SimulationExchangeProfileBinding;
  exchangeId: string;
  /** Optional caller-selected ledger identities; server validates any reuse against the frozen digests. */
  scenarioId?: SimulationScenarioId;
  runId?: SimulationRunId;
  snapshotId?: string;
  source: {
    kind: "saved_object_set";
    savedObjectSetId: string;
    selectedObjects: Array<{
      objectTypeId: string;
      objectId: string;
    }>;
  };
  scenario: {
    scenarioSetId: string;
    profileId: SimulationProfile;
    inputSchemaVersion: string;
    horizonMinutes: number;
    deterministicSeed: string;
    assumptions: TAssumptions;
    objectiveIds: string[];
  };
  governance: {
    mode: "preview" | "shadow";
    externalWrites: false;
  };
}

export interface SimulationPreviewExchangeResponse<TProjection = Record<string, unknown>> {
  ok: true;
  kind: "simulation_preview_exchange";
  schemaVersion: typeof SIMULATION_PREVIEW_EXCHANGE_SCHEMA_VERSION;
  generatedAt: string;
  exchangeId: string;
  profileId: SimulationProfile;
  sourceSnapshot: {
    kind: "saved_object_set_snapshot";
    savedObjectSetId: string;
    membershipVersion: string;
    selectedObjectCount: number;
    availableMemberCount: number;
    snapshotDigest: string;
  };
  scenario: {
    scenarioSetId: string;
    scenarioSetDigest: string;
    assumptionsDataClass: "scenario_assumption";
  };
  projection: {
    dataClass: "computed_projection";
    schemaVersion: string;
    payload: TProjection;
  };
  evidence: {
    status: "preview_only" | "committed_run";
    runId?: SimulationRunId;
    eventIds: SimulationEventId[];
    metricIds: SimulationMetricId[];
  };
  governance: {
    mode: "preview" | "shadow";
    externalWrites: false;
    proposalRequiredForExternalWrite: true;
  };
}

export interface SimulationRunExchangeResponse<TProjection = Record<string, unknown>> {
  ok: true;
  kind: "simulation_run_exchange";
  schemaVersion: typeof SIMULATION_PREVIEW_EXCHANGE_SCHEMA_VERSION;
  generatedAt: string;
  exchange: SimulationPreviewExchangeResponse<TProjection>;
  scenario: SimulationScenario;
  run: SimulationRun;
  tick?: SimulationTick;
  evidence: SimulationProposalEvidenceBundle;
  reused: {
    scenario: boolean;
    run: boolean;
    committedTick: boolean;
  };
}

/**
 * Transport envelope for handing a prepared exchange to the durable worker
 * queue. Domain assumptions remain inside the versioned exchange contract;
 * retry policy belongs to this orchestration envelope.
 */
export interface SimulationExchangeJobRequest<TAssumptions = Record<string, unknown>> {
  schemaVersion: typeof SIMULATION_EXCHANGE_JOB_SCHEMA_VERSION;
  exchange: SimulationPreviewExchangeRequest<TAssumptions>;
  execution?: {
    jobId?: string;
    maxAttempts?: number;
  };
}

export interface SimulationExchangeJobResponse<TProjection = Record<string, unknown>> {
  ok: true;
  kind: "simulation_exchange_job";
  schemaVersion: typeof SIMULATION_EXCHANGE_JOB_SCHEMA_VERSION;
  generatedAt: string;
  status: "queued" | "completed";
  exchange: SimulationPreviewExchangeResponse<TProjection>;
  scenario: SimulationScenario;
  run: SimulationRun;
  job: SimulationWorkerJobRecord | null;
  reused: {
    scenario: boolean;
    run: boolean;
    job: boolean;
  };
  links: {
    run: string;
    jobs: string;
    job?: string;
    results?: string;
  };
}

export interface SimulationLimits {
  defaultListLimit: number;
  maxListLimit: number;
  maxEventsPerTick: number;
  maxMetricsPerTick: number;
  maxStatePatchesPerTick: number;
  maxRunnerDiagnosticsPerTick: number;
  maxRunnerDiagnosticMessageLength: number;
  maxEventsPerRun: number;
  maxMetricsPerRun: number;
  maxObjectStatesPerRun: number;
  maxRunsPerScenario: number;
}

export type SimulationRunnerDiagnosticSeverity = "info" | "warning" | "error";
export type SimulationRunnerDiagnosticSource = "runner" | "worker" | "rule_pack" | "service" | (string & {});

export interface SimulationRunnerResourceUsage {
  durationMs?: number;
  cpuMs?: number;
  memoryMb?: number;
  outputEventCount?: number;
  outputMetricCount?: number;
  outputStatePatchCount?: number;
}

export interface SimulationRunnerDiagnostic {
  severity: SimulationRunnerDiagnosticSeverity;
  code: string;
  message: string;
  source: SimulationRunnerDiagnosticSource;
  rulePackId?: string;
  rulePackVersion?: string;
  workerVersion?: string;
  inputHash?: string;
  outputHash?: string;
  resourceUsage?: SimulationRunnerResourceUsage;
  details?: Record<string, unknown>;
}

export interface SimulationRunnerDiagnosticObjectInput {
  severity?: SimulationRunnerDiagnosticSeverity;
  code?: string;
  message: string;
  source?: SimulationRunnerDiagnosticSource;
  rulePackId?: string;
  rulePackVersion?: string;
  workerVersion?: string;
  inputHash?: string;
  outputHash?: string;
  resourceUsage?: SimulationRunnerResourceUsage;
  details?: Record<string, unknown>;
}

export type SimulationRunnerDiagnosticInput = string | SimulationRunnerDiagnosticObjectInput;

export interface SimulationWorkerResultEnvelope {
  jobId: string;
  runId: SimulationRunId;
  tickIndex: number;
  status: SimulationWorkerResultStatus;
  workerVersion: string;
  events?: SimulationEventInput[];
  metrics?: SimulationMetricInput[];
  statePatches?: SimulationObjectStatePatch[];
  diagnostics?: SimulationRunnerDiagnosticInput[];
  inputHash?: string;
  outputHash?: string;
  durationMs?: number;
  completedAt?: string;
}

export const SIMULATION_WORKER_OWNER_HEADER = "x-simulation-worker-owner";
export const SIMULATION_WORKER_TOKEN_HEADER = "x-simulation-worker-token";
export const SIMULATION_SCENARIOS_ROUTE = "/api/simulations/scenarios";
export const SIMULATION_SCENARIO_ROUTE = "/api/simulations/scenarios/:scenarioId";
export const SIMULATION_SCENARIO_RUNS_ROUTE = "/api/simulations/scenarios/:scenarioId/runs";
export const SIMULATION_RUN_ROUTE = "/api/simulation-runs/:runId";
export const SIMULATION_RUN_TICKS_ROUTE = "/api/simulation-runs/:runId/ticks";
export const SIMULATION_RUN_TICK_PREVIEW_ROUTE = "/api/simulation-runs/:runId/ticks/preview";
export const SIMULATION_RUN_SHADOW_COMPARE_ROUTE = "/api/simulation-runs/:runId/shadow-compare";
export const SIMULATION_TOWN_ADVANCE_ROUTE = "/api/simulation-runs/:runId/town-advance";
export const SIMULATION_TOWN_BACKGROUND_ADVANCE_ROUTE = "/api/simulation-runs/:runId/town-background-advance";
export const SIMULATION_TOWN_RESIDENT_DETAIL_ROUTE = "/api/simulation-runs/:runId/town-residents/:residentId";
export const SIMULATION_TOWN_RESIDENTS_ROUTE = "/api/simulation-runs/:runId/town-residents";
export const SIMULATION_TOWN_SNAPSHOT_ROUTE = "/api/simulation-runs/:runId/town-snapshot";
export const SIMULATION_TOWN_STATUS_ROUTE = "/api/simulation-runs/:runId/town-status";
export const SIMULATION_TOWN_WORLD_ROUTE = "/api/simulation-runs/:runId/town-world";
export const SIMULATION_TOWN_BOOTSTRAP_ROUTE = "/api/simulations/town-bootstrap";
export const SIMULATION_TOWN_DRAFT_PREVIEW_ROUTE = "/api/simulations/town-draft/preview";
export const SIMULATION_WORKER_JOB_ENQUEUE_ROUTE = "/api/simulation-runs/:runId/worker-jobs/enqueue";
export const SIMULATION_WORKER_CLAIM_ROUTE = "/api/simulation-workers/jobs/claim";
export const SIMULATION_WORKER_REGISTRATIONS_ROUTE = "/api/simulation-workers/registrations";
export const SIMULATION_WORKER_HEARTBEAT_ROUTE = "/api/simulation-workers/:workerId/heartbeat";
export const SIMULATION_WORKER_OPERATIONS_ROUTE = "/api/simulation-workers/operations";
export const SIMULATION_WORKER_CALLBACK_ROUTE =
  "/api/simulation-runs/:runId/worker-jobs/:jobId/ticks/:tickIndex/result";
export const SIMULATION_WORKER_JOB_LIST_ROUTE = "/api/simulation-runs/:runId/worker-jobs";
export const SIMULATION_WORKER_JOB_GET_ROUTE = "/api/simulation-runs/:runId/worker-jobs/:jobId";
export const SIMULATION_WORKER_RESULT_LIST_FOR_JOB_ROUTE =
  "/api/simulation-runs/:runId/worker-jobs/:jobId/results";
export const SIMULATION_WORKER_RESULT_LIST_FOR_TICK_ROUTE =
  "/api/simulation-runs/:runId/ticks/:tickIndex/worker-results";
export const SIMULATION_WORKER_RESULT_GET_ROUTE =
  "/api/simulation-runs/:runId/worker-results/:resultId";
export const SIMULATION_WORKER_OUTPUT_REPLAY_GET_ROUTE =
  "/api/simulation-runs/:runId/worker-results/:resultId/output-replay";

export interface SimulationWorkerLeaseHeaders {
  leaseOwner?: string;
  leaseToken?: string;
}

export interface SimulationListQuery {
  limit?: number;
}

export interface SimulationWorkerJobListQuery {
  limit?: number;
  scenarioId?: string;
  status?: SimulationWorkerQueryJobStatus | SimulationWorkerQueryJobStatus[];
  tickIndex?: number;
}

export interface SimulationWorkerResultListQuery {
  limit?: number;
}

export function simulationWorkerJobEnqueuePath(runId: SimulationRunId): string {
  return `/api/simulation-runs/${encodeURIComponent(runId)}/worker-jobs/enqueue`;
}

export function simulationScenariosPath(query: SimulationListQuery = {}): string {
  const params = new URLSearchParams();
  setSimulationOptionalNumber(params, "limit", query.limit);
  return simulationPathWithQuery(SIMULATION_SCENARIOS_ROUTE, params);
}

export function simulationScenarioPath(scenarioId: SimulationScenarioId): string {
  return `/api/simulations/scenarios/${encodeURIComponent(scenarioId)}`;
}

export function simulationScenarioRunsPath(
  scenarioId: SimulationScenarioId,
  query: SimulationListQuery = {}
): string {
  const params = new URLSearchParams();
  setSimulationOptionalNumber(params, "limit", query.limit);
  return simulationPathWithQuery(`${simulationScenarioPath(scenarioId)}/runs`, params);
}

export function simulationRunPath(runId: SimulationRunId): string {
  return `/api/simulation-runs/${encodeURIComponent(runId)}`;
}

export function simulationRunTicksPath(runId: SimulationRunId): string {
  return `${simulationRunPath(runId)}/ticks`;
}

export function simulationRunTickPreviewPath(runId: SimulationRunId): string {
  return `${simulationRunTicksPath(runId)}/preview`;
}

export function simulationTownAdvancePath(runId: SimulationRunId): string {
  return `${simulationRunPath(runId)}/town-advance`;
}

export function simulationTownBackgroundAdvancePath(runId: SimulationRunId): string {
  return `${simulationRunPath(runId)}/town-background-advance`;
}

export function simulationTownResidentDetailPath(runId: SimulationRunId, residentId: string): string {
  return `${simulationRunPath(runId)}/town-residents/${encodeURIComponent(residentId)}`;
}

export function simulationTownResidentsPath(runId: SimulationRunId): string {
  return `${simulationRunPath(runId)}/town-residents`;
}

export function simulationTownSnapshotPath(runId: SimulationRunId): string {
  return `${simulationRunPath(runId)}/town-snapshot`;
}

export function simulationTownStatusPath(runId: SimulationRunId): string {
  return `${simulationRunPath(runId)}/town-status`;
}

export function simulationTownWorldPath(runId: SimulationRunId): string {
  return `${simulationRunPath(runId)}/town-world`;
}

export function simulationTownBootstrapPath(): string {
  return SIMULATION_TOWN_BOOTSTRAP_ROUTE;
}

export function simulationTownDraftPreviewPath(): string {
  return SIMULATION_TOWN_DRAFT_PREVIEW_ROUTE;
}

export type SimulationTownDraftSource = "default_town_sandbox" | "saved_object_set" | (string & {});

export interface SimulationTownDraftLineage {
  source: SimulationTownDraftSource;
  sourceSavedObjectSetId?: string;
  fallbackReason?: string;
  ontologyVersion?: string;
  residentSource?: SimulationTownDraftSource;
  resourceNetworkSource?: SimulationTownDraftSource;
}

export interface SimulationTownDraftMappingAudit {
  sourceObjectCount: number;
  residentCandidateCount: number;
  regionCandidateCount: number;
  routeCandidateCount: number;
  demandCandidateCount: number;
  residentMappedCount: number;
  regionMappedCount: number;
  routeMappedCount: number;
  demandMappedCount: number;
  residentDroppedCount: number;
  regionDroppedCount: number;
  routeDroppedCount: number;
  demandDroppedCount: number;
}

export interface SimulationTownDraftSummary {
  demandCount: number;
  regionCount: number;
  residentCount: number;
  routeCount: number;
  sourceObjectCount: number;
}

export type SimulationTownDraftReadinessStatus = "ready" | "partial" | "blocked";
export type SimulationTownDraftReadinessSeverity = "info" | "warning" | "error";

export interface SimulationTownDraftReadinessIssue {
  code: string;
  severity: SimulationTownDraftReadinessSeverity;
  message: string;
}

export interface SimulationTownDraftReadiness {
  status: SimulationTownDraftReadinessStatus;
  canBootstrap: boolean;
  issues: SimulationTownDraftReadinessIssue[];
}

export interface SimulationTownDraftPreviewResident {
  id: string;
  label?: string;
  kind?: string;
  cohortId?: string;
  currentRegionId?: string;
  homeRegionId?: string;
  identityReadiness?: string;
  ontologyTypeId?: string;
}

export interface SimulationTownDraftPreviewRegion {
  id: string;
  label?: string;
  demandCount: number;
  activityCount: number;
  resourceIds: string[];
}

export interface SimulationTownDraftPreviewRoute {
  id: string;
  fromRegionId: string;
  toRegionId: string;
  resourceId: string;
  capacity: number;
}

export interface SimulationTownDraftPreviewResponse {
  ok: true;
  kind: "simulation_town_draft_preview";
  generatedAt: string;
  draft: {
    kind: "town_ontology_simulation_draft";
    ontologyVersion?: string;
    sourceSavedObjectSetId?: string;
    lineage: SimulationTownDraftLineage;
    mapping: SimulationTownDraftMappingAudit;
    readiness: SimulationTownDraftReadiness;
    summary: SimulationTownDraftSummary;
    residents: SimulationTownDraftPreviewResident[];
    resourceNetwork: {
      regions: SimulationTownDraftPreviewRegion[];
      routes: SimulationTownDraftPreviewRoute[];
    };
  };
}

export interface SimulationTownDraftPreviewRequest extends SimulationProjectScope {
  ontologyVersion?: string;
  savedObjectSetId?: string;
  sourceSavedObjectSetId?: string;
}

export interface SimulationTownBootstrapRequest extends SimulationProjectScope {
  ontologyVersion?: string;
  requireReady?: boolean;
  runId?: SimulationRunId;
  savedObjectSetId?: string;
  scenarioId?: SimulationScenarioId;
  snapshotId?: string;
  sourceSavedObjectSetId?: string;
}

export interface SimulationTownBootstrapResponse {
  ok: true;
  kind: "simulation_town_bootstrap";
  generatedAt: string;
  scenario: SimulationScenarioResponse;
  run: SimulationRunResponse;
  tick: SimulationTickResponse;
  townSnapshot: SimulationTownSnapshotResponse;
  townResidents: SimulationTownResidentsResponse;
  townStatus: SimulationTownStatusResponse;
  townWorld: SimulationTownWorldResponse;
}

export type SimulationTownAdvanceRequest = SimulationTickAdvanceRequest;

export interface SimulationTownAdvanceResponse {
  ok: true;
  kind: "simulation_town_advance";
  generatedAt: string;
  tick: SimulationTickResponse;
  townSnapshot: SimulationTownSnapshotResponse;
  townResidents: SimulationTownResidentsResponse;
  townStatus: SimulationTownStatusResponse;
  townWorld: SimulationTownWorldResponse;
}

export type SimulationTownBackgroundAdvanceRequest = SimulationWorkerJobEnqueueRequest;

export interface SimulationTownBackgroundAdvanceResponse {
  ok: true;
  kind: "simulation_town_background_advance";
  generatedAt: string;
  job: SimulationWorkerJobEnqueueResponse;
  townSnapshot: SimulationTownSnapshotResponse;
  townResidents: SimulationTownResidentsResponse;
  townStatus: SimulationTownStatusResponse;
  townWorld: SimulationTownWorldResponse;
}

export interface SimulationTownSnapshotSummary {
  averageServiceNeed: number;
  averageStress: number;
  currentTick: number;
  eventCount: number;
  householdCoverage: number;
  metricCount: number;
  ontologyCoverage: number;
  residentCount: number;
  riskCount: number;
  runId: SimulationRunId;
  stateCount: number;
  traitCoverage: number;
  watchCount: number;
  workerQueue: SimulationTownStatusWorkerQueueSummary;
}

export type SimulationTownSnapshotReadinessStatus = "ready" | "watch" | "blocked";
export type SimulationTownSnapshotReadinessSeverity = "info" | "warning" | "error";

export interface SimulationTownSnapshotReadinessIssue {
  code: string;
  severity: SimulationTownSnapshotReadinessSeverity;
  message: string;
}

export interface SimulationTownSnapshotReadiness {
  status: SimulationTownSnapshotReadinessStatus;
  issues: SimulationTownSnapshotReadinessIssue[];
  nextActions: string[];
}

export interface SimulationTownSnapshotResponse {
  ok: true;
  kind: "simulation_town_snapshot";
  generatedAt: string;
  readiness: SimulationTownSnapshotReadiness;
  run: SimulationRunResponse;
  summary: SimulationTownSnapshotSummary;
  townResidents: SimulationTownResidentsResponse;
  townStatus: SimulationTownStatusResponse;
  townWorld?: SimulationTownWorldResponse;
}

export type SimulationTownResidentTrackingStatus = "stable" | "watch" | "risk";
export type SimulationTownResidentIdentityReadiness = "linked" | "partial" | "unlinked";
export type SimulationTownResidentRoutinePhase = "home" | "commute" | "work" | "service";

export interface SimulationTownResidentTrackingTraits {
  behaviorSeed?: number;
  resourcePriority?: string;
  tags?: string[];
}

export interface SimulationTownResidentTrackingRecord {
  residentId: string;
  behaviorIntent?: string;
  cohortId?: string;
  currentRegionId?: string;
  health?: number;
  homeRegionId?: string;
  householdId?: string;
  identityReadiness?: SimulationTownResidentIdentityReadiness;
  kind?: string;
  label?: string;
  mobility?: number;
  ontologyTypeId?: string;
  priorityScore?: number;
  routinePhase?: SimulationTownResidentRoutinePhase;
  serviceNeed: number;
  status: SimulationTownResidentTrackingStatus;
  stress: number;
  traits?: SimulationTownResidentTrackingTraits;
  updatedTickIndex: number;
  workRegionId?: string;
}

export interface SimulationTownResidentsSummary {
  averageServiceNeed: number;
  averageStress: number;
  currentTick: number;
  householdLinkedCount: number;
  linkedOntologyCount: number;
  residentCount: number;
  riskCount: number;
  runId: SimulationRunId;
  traitReadyCount: number;
  watchCount: number;
}

export interface SimulationTownResidentsResponse {
  ok: true;
  kind: "simulation_town_residents";
  generatedAt: string;
  residents: SimulationTownResidentTrackingRecord[];
  run: SimulationRunResponse;
  summary: SimulationTownResidentsSummary;
}

export interface SimulationTownStatusResourceMetric {
  metricKey: string;
  resourceKind: string;
  metricValue: number;
  unit?: string;
  capacity?: number;
  trendPerHour?: number;
  tickIndex: number;
}

export interface SimulationTownStatusResidentRiskSummary {
  averageServiceNeed: number;
  averageStress: number;
  identityUnlinkedCount: number;
  serviceNeedWatchCount: number;
  stressWatchCount: number;
}

export type SimulationTownStatusWorkerQueueMode = "active" | "idle" | "not_configured";

export interface SimulationTownStatusWorkerQueueSummary {
  activeJobCount: number;
  latestJobId?: string;
  latestJobStatus?: SimulationWorkerQueryJobStatus;
  mode: SimulationTownStatusWorkerQueueMode;
  nextTickIndex: number;
}

export interface SimulationTownStatusSummary {
  currentTick: number;
  districtCount: number;
  eventCount: number;
  facilityCount: number;
  metricCount: number;
  policyEffectCount: number;
  recommendationCount: number;
  residentCount: number;
  resourceMetrics: SimulationTownStatusResourceMetric[];
  residentRisk: SimulationTownStatusResidentRiskSummary;
  runId: SimulationRunId;
  stateCount: number;
  workerQueue: SimulationTownStatusWorkerQueueSummary;
}

export interface SimulationTownStatusResponse {
  ok: true;
  kind: "simulation_town_status";
  generatedAt: string;
  run: SimulationRunResponse;
  state: SimulationStateResponse;
  metrics: SimulationMetricsResponse;
  events: SimulationEventsResponse;
  proposalEvidence?: SimulationProposalEvidenceResponse;
  summary: SimulationTownStatusSummary;
}

export interface SimulationTownWorldPoint {
  x: number;
  y: number;
}

export interface SimulationTownWorldSize {
  height: number;
  width: number;
}

export interface SimulationTownWorldDistrict {
  districtId: string;
  kind?: string;
  label?: string;
  population?: number;
  position?: SimulationTownWorldPoint;
  size?: SimulationTownWorldSize;
  stress?: number;
  health?: number;
  employment?: number;
  updatedTickIndex: number;
  state: Record<string, unknown>;
}

export interface SimulationTownWorldFacility {
  facilityId: string;
  kind?: string;
  label?: string;
  load?: number;
  position?: SimulationTownWorldPoint;
  updatedTickIndex: number;
  state: Record<string, unknown>;
}

export interface SimulationTownWorldPolicyEffect {
  effectId: string;
  actionTypeId?: string;
  status?: string;
  effectKind?: string;
  remainingTicks?: number;
  targetObjectIds: string[];
  updatedTickIndex: number;
  state: Record<string, unknown>;
}

export interface SimulationTownWorldRecommendation {
  eventId: string;
  eventType: string;
  actionTypeId?: string;
  severity?: string;
  subjectObjectId?: string;
  subjectObjectTypeId?: string;
  tickIndex: number;
  title?: string;
}

export interface SimulationTownWorldSummary {
  currentTick: number;
  districtCount: number;
  facilityCount: number;
  policyEffectCount: number;
  recommendationCount: number;
  residentCount: number;
  resourceCount: number;
  riskCount: number;
  runId: SimulationRunId;
  stateCount: number;
  watchCount: number;
}

export interface SimulationTownWorldResponse {
  ok: true;
  kind: "simulation_town_world";
  generatedAt: string;
  run: SimulationRunResponse;
  readiness: SimulationTownSnapshotReadiness;
  summary: SimulationTownWorldSummary;
  districts: SimulationTownWorldDistrict[];
  facilities: SimulationTownWorldFacility[];
  policyEffects: SimulationTownWorldPolicyEffect[];
  recommendations: SimulationTownWorldRecommendation[];
  residents: SimulationTownResidentTrackingRecord[];
  resources: SimulationTownStatusResourceMetric[];
}

export interface SimulationTownResidentRelatedState {
  objectId: string;
  objectTypeId: string;
  kind?: string;
  label?: string;
  updatedTickIndex: number;
  state: Record<string, unknown>;
}

export interface SimulationTownResidentEventReference {
  eventId: string;
  eventType: string;
  actionTypeId?: string;
  severity?: string;
  subjectObjectId?: string;
  subjectObjectTypeId?: string;
  tickIndex: number;
  title?: string;
}

export interface SimulationTownResidentDetailSummary {
  cohortLinked: boolean;
  currentTick: number;
  eventCount: number;
  householdLinked: boolean;
  ontologyLinked: boolean;
  policyEffectCount: number;
  residentId: string;
  runId: SimulationRunId;
  status: SimulationTownResidentTrackingStatus;
}

export interface SimulationTownResidentDetailResponse {
  ok: true;
  kind: "simulation_town_resident_detail";
  generatedAt: string;
  run: SimulationRunResponse;
  readiness: SimulationTownSnapshotReadiness;
  resident: SimulationTownResidentTrackingRecord;
  summary: SimulationTownResidentDetailSummary;
  cohort?: SimulationTownResidentRelatedState;
  currentDistrict?: SimulationTownResidentRelatedState;
  homeDistrict?: SimulationTownResidentRelatedState;
  household?: SimulationTownResidentRelatedState;
  policyEffects: SimulationTownWorldPolicyEffect[];
  recentEvents: SimulationTownResidentEventReference[];
  workDistrict?: SimulationTownResidentRelatedState;
}

export function isSimulationTownBootstrapResponse(value: unknown): value is SimulationTownBootstrapResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_town_bootstrap"
    && value.ok === true
    && typeof value.generatedAt === "string"
    && isSimulationScenarioResponse(value.scenario)
    && isSimulationRunResponse(value.run)
    && isSimulationCommittedTickResponse(value.tick)
    && isSimulationTownSnapshotResponse(value.townSnapshot)
    && isSimulationTownResidentsResponse(value.townResidents)
    && isSimulationTownStatusResponse(value.townStatus)
    && isSimulationTownWorldResponse(value.townWorld);
}

export function isSimulationTownAdvanceResponse(value: unknown): value is SimulationTownAdvanceResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_town_advance"
    && value.ok === true
    && typeof value.generatedAt === "string"
    && isSimulationCommittedTickResponse(value.tick)
    && isSimulationTownSnapshotResponse(value.townSnapshot)
    && isSimulationTownResidentsResponse(value.townResidents)
    && isSimulationTownStatusResponse(value.townStatus)
    && isSimulationTownWorldResponse(value.townWorld);
}

export function isSimulationTownBackgroundAdvanceResponse(
  value: unknown
): value is SimulationTownBackgroundAdvanceResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_town_background_advance"
    && value.ok === true
    && typeof value.generatedAt === "string"
    && isSimulationWorkerJobEnqueueResponse(value.job)
    && isSimulationTownSnapshotResponse(value.townSnapshot)
    && isSimulationTownResidentsResponse(value.townResidents)
    && isSimulationTownStatusResponse(value.townStatus)
    && isSimulationTownWorldResponse(value.townWorld);
}

export function isSimulationTownSnapshotResponse(value: unknown): value is SimulationTownSnapshotResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_town_snapshot"
    && value.ok === true
    && typeof value.generatedAt === "string"
    && isSimulationTownSnapshotReadiness(value.readiness)
    && isSimulationRunResponse(value.run)
    && isSimulationTownSnapshotSummary(value.summary)
    && isSimulationTownResidentsResponse(value.townResidents)
    && isSimulationTownStatusResponse(value.townStatus)
    && (value.townWorld === undefined || isSimulationTownWorldResponse(value.townWorld));
}

export function isSimulationTownResidentsResponse(value: unknown): value is SimulationTownResidentsResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_town_residents"
    && value.ok === true
    && typeof value.generatedAt === "string"
    && isSimulationRunResponse(value.run)
    && Array.isArray(value.residents)
    && value.residents.every(isSimulationTownResidentTrackingRecord)
    && isSimulationTownResidentsSummary(value.summary);
}

export function isSimulationTownStatusResponse(value: unknown): value is SimulationTownStatusResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_town_status"
    && value.ok === true
    && typeof value.generatedAt === "string"
    && isSimulationRunResponse(value.run)
    && isSimulationStateResponse(value.state)
    && isSimulationMetricsResponse(value.metrics)
    && isSimulationEventsResponse(value.events)
    && (value.proposalEvidence === undefined || isSimulationProposalEvidenceResponse(value.proposalEvidence))
    && isSimulationTownStatusSummary(value.summary);
}

export function isSimulationTownWorldResponse(value: unknown): value is SimulationTownWorldResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_town_world"
    && value.ok === true
    && typeof value.generatedAt === "string"
    && isSimulationRunResponse(value.run)
    && isSimulationTownSnapshotReadiness(value.readiness)
    && isSimulationTownWorldSummary(value.summary)
    && Array.isArray(value.districts)
    && value.districts.every(isSimulationTownWorldDistrict)
    && Array.isArray(value.facilities)
    && value.facilities.every(isSimulationTownWorldFacility)
    && Array.isArray(value.policyEffects)
    && value.policyEffects.every(isSimulationTownWorldPolicyEffect)
    && Array.isArray(value.recommendations)
    && value.recommendations.every(isSimulationTownWorldRecommendation)
    && Array.isArray(value.residents)
    && value.residents.every(isSimulationTownResidentTrackingRecord)
    && Array.isArray(value.resources)
    && value.resources.every(isSimulationTownStatusResourceMetric);
}

export function isSimulationTownResidentDetailResponse(
  value: unknown
): value is SimulationTownResidentDetailResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_town_resident_detail"
    && value.ok === true
    && typeof value.generatedAt === "string"
    && isSimulationRunResponse(value.run)
    && isSimulationTownSnapshotReadiness(value.readiness)
    && isSimulationTownResidentTrackingRecord(value.resident)
    && isSimulationTownResidentDetailSummary(value.summary)
    && (value.cohort === undefined || isSimulationTownResidentRelatedState(value.cohort))
    && (value.currentDistrict === undefined || isSimulationTownResidentRelatedState(value.currentDistrict))
    && (value.homeDistrict === undefined || isSimulationTownResidentRelatedState(value.homeDistrict))
    && (value.household === undefined || isSimulationTownResidentRelatedState(value.household))
    && (value.workDistrict === undefined || isSimulationTownResidentRelatedState(value.workDistrict))
    && Array.isArray(value.policyEffects)
    && value.policyEffects.every(isSimulationTownWorldPolicyEffect)
    && Array.isArray(value.recentEvents)
    && value.recentEvents.every(isSimulationTownResidentEventReference);
}

export function isSimulationTownDraftPreviewResponse(value: unknown): value is SimulationTownDraftPreviewResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_town_draft_preview"
    && isSimulationResponseRecord(value.draft)
    && value.draft.kind === "town_ontology_simulation_draft"
    && isSimulationResponseRecord(value.draft.lineage)
    && isSimulationTownDraftMappingAudit(value.draft.mapping)
    && isSimulationTownDraftReadiness(value.draft.readiness)
    && isSimulationTownDraftSummary(value.draft.summary)
    && Array.isArray(value.draft.residents)
    && isSimulationResponseRecord(value.draft.resourceNetwork)
    && Array.isArray(value.draft.resourceNetwork.regions)
    && Array.isArray(value.draft.resourceNetwork.routes);
}

function isSimulationTownStatusSummary(value: unknown): value is SimulationTownStatusSummary {
  return isSimulationResponseRecord(value)
    && typeof value.runId === "string"
    && isSimulationNonNegativeNumber(value.currentTick)
    && isSimulationNonNegativeNumber(value.stateCount)
    && isSimulationNonNegativeNumber(value.metricCount)
    && isSimulationNonNegativeNumber(value.eventCount)
    && isSimulationNonNegativeNumber(value.residentCount)
    && isSimulationNonNegativeNumber(value.districtCount)
    && isSimulationNonNegativeNumber(value.facilityCount)
    && isSimulationNonNegativeNumber(value.policyEffectCount)
    && isSimulationNonNegativeNumber(value.recommendationCount)
    && Array.isArray(value.resourceMetrics)
    && value.resourceMetrics.every(isSimulationTownStatusResourceMetric)
    && isSimulationTownStatusResidentRisk(value.residentRisk)
    && isSimulationTownStatusWorkerQueue(value.workerQueue);
}

function isSimulationTownWorldSummary(value: unknown): value is SimulationTownWorldSummary {
  return isSimulationResponseRecord(value)
    && typeof value.runId === "string"
    && isSimulationNonNegativeNumber(value.currentTick)
    && isSimulationNonNegativeNumber(value.stateCount)
    && isSimulationNonNegativeNumber(value.residentCount)
    && isSimulationNonNegativeNumber(value.districtCount)
    && isSimulationNonNegativeNumber(value.facilityCount)
    && isSimulationNonNegativeNumber(value.resourceCount)
    && isSimulationNonNegativeNumber(value.policyEffectCount)
    && isSimulationNonNegativeNumber(value.recommendationCount)
    && isSimulationNonNegativeNumber(value.watchCount)
    && isSimulationNonNegativeNumber(value.riskCount);
}

function isSimulationTownResidentDetailSummary(value: unknown): value is SimulationTownResidentDetailSummary {
  return isSimulationResponseRecord(value)
    && typeof value.runId === "string"
    && typeof value.residentId === "string"
    && isSimulationNonNegativeNumber(value.currentTick)
    && isSimulationNonNegativeNumber(value.eventCount)
    && isSimulationNonNegativeNumber(value.policyEffectCount)
    && typeof value.cohortLinked === "boolean"
    && typeof value.householdLinked === "boolean"
    && typeof value.ontologyLinked === "boolean"
    && (value.status === "stable" || value.status === "watch" || value.status === "risk");
}

function isSimulationTownResidentsSummary(value: unknown): value is SimulationTownResidentsSummary {
  return isSimulationResponseRecord(value)
    && typeof value.runId === "string"
    && isSimulationNonNegativeNumber(value.currentTick)
    && isSimulationNonNegativeNumber(value.residentCount)
    && isSimulationNonNegativeNumber(value.linkedOntologyCount)
    && isSimulationNonNegativeNumber(value.householdLinkedCount)
    && isSimulationNonNegativeNumber(value.traitReadyCount)
    && isSimulationNonNegativeNumber(value.watchCount)
    && isSimulationNonNegativeNumber(value.riskCount)
    && typeof value.averageStress === "number"
    && typeof value.averageServiceNeed === "number";
}

function isSimulationTownSnapshotSummary(value: unknown): value is SimulationTownSnapshotSummary {
  return isSimulationResponseRecord(value)
    && typeof value.runId === "string"
    && isSimulationNonNegativeNumber(value.currentTick)
    && isSimulationNonNegativeNumber(value.stateCount)
    && isSimulationNonNegativeNumber(value.metricCount)
    && isSimulationNonNegativeNumber(value.eventCount)
    && isSimulationNonNegativeNumber(value.residentCount)
    && isSimulationNonNegativeNumber(value.watchCount)
    && isSimulationNonNegativeNumber(value.riskCount)
    && typeof value.averageStress === "number"
    && typeof value.averageServiceNeed === "number"
    && typeof value.ontologyCoverage === "number"
    && typeof value.householdCoverage === "number"
    && typeof value.traitCoverage === "number"
    && isSimulationTownStatusWorkerQueue(value.workerQueue);
}

function isSimulationTownSnapshotReadiness(value: unknown): value is SimulationTownSnapshotReadiness {
  return isSimulationResponseRecord(value)
    && (value.status === "ready" || value.status === "watch" || value.status === "blocked")
    && Array.isArray(value.issues)
    && value.issues.every(isSimulationTownSnapshotReadinessIssue)
    && Array.isArray(value.nextActions)
    && value.nextActions.every((item) => typeof item === "string");
}

function isSimulationTownSnapshotReadinessIssue(value: unknown): value is SimulationTownSnapshotReadinessIssue {
  return isSimulationResponseRecord(value)
    && typeof value.code === "string"
    && (value.severity === "info" || value.severity === "warning" || value.severity === "error")
    && typeof value.message === "string";
}

function isSimulationTownResidentTrackingRecord(value: unknown): value is SimulationTownResidentTrackingRecord {
  return isSimulationResponseRecord(value)
    && typeof value.residentId === "string"
    && isSimulationNonNegativeNumber(value.updatedTickIndex)
    && typeof value.stress === "number"
    && typeof value.serviceNeed === "number"
    && (value.status === "stable" || value.status === "watch" || value.status === "risk")
    && (value.identityReadiness === undefined || value.identityReadiness === "linked" || value.identityReadiness === "partial" || value.identityReadiness === "unlinked")
    && (value.routinePhase === undefined || value.routinePhase === "home" || value.routinePhase === "commute" || value.routinePhase === "work" || value.routinePhase === "service");
}

function isSimulationTownStatusResourceMetric(value: unknown): value is SimulationTownStatusResourceMetric {
  return isSimulationResponseRecord(value)
    && typeof value.metricKey === "string"
    && typeof value.resourceKind === "string"
    && typeof value.metricValue === "number"
    && isSimulationNonNegativeNumber(value.tickIndex);
}

function isSimulationTownStatusResidentRisk(value: unknown): value is SimulationTownStatusResidentRiskSummary {
  return isSimulationResponseRecord(value)
    && typeof value.averageServiceNeed === "number"
    && typeof value.averageStress === "number"
    && isSimulationNonNegativeNumber(value.identityUnlinkedCount)
    && isSimulationNonNegativeNumber(value.serviceNeedWatchCount)
    && isSimulationNonNegativeNumber(value.stressWatchCount);
}

function isSimulationTownStatusWorkerQueue(value: unknown): value is SimulationTownStatusWorkerQueueSummary {
  return isSimulationResponseRecord(value)
    && (value.mode === "active" || value.mode === "idle" || value.mode === "not_configured")
    && isSimulationNonNegativeNumber(value.activeJobCount)
    && isSimulationNonNegativeNumber(value.nextTickIndex);
}

function isSimulationTownWorldDistrict(value: unknown): value is SimulationTownWorldDistrict {
  return isSimulationResponseRecord(value)
    && typeof value.districtId === "string"
    && isSimulationNonNegativeNumber(value.updatedTickIndex)
    && isSimulationResponseRecord(value.state)
    && (value.position === undefined || isSimulationTownWorldPoint(value.position))
    && (value.size === undefined || isSimulationTownWorldSize(value.size));
}

function isSimulationTownWorldFacility(value: unknown): value is SimulationTownWorldFacility {
  return isSimulationResponseRecord(value)
    && typeof value.facilityId === "string"
    && isSimulationNonNegativeNumber(value.updatedTickIndex)
    && isSimulationResponseRecord(value.state)
    && (value.position === undefined || isSimulationTownWorldPoint(value.position));
}

function isSimulationTownWorldPolicyEffect(value: unknown): value is SimulationTownWorldPolicyEffect {
  return isSimulationResponseRecord(value)
    && typeof value.effectId === "string"
    && isSimulationNonNegativeNumber(value.updatedTickIndex)
    && Array.isArray(value.targetObjectIds)
    && value.targetObjectIds.every((item) => typeof item === "string")
    && isSimulationResponseRecord(value.state);
}

function isSimulationTownWorldRecommendation(value: unknown): value is SimulationTownWorldRecommendation {
  return isSimulationResponseRecord(value)
    && typeof value.eventId === "string"
    && typeof value.eventType === "string"
    && isSimulationNonNegativeNumber(value.tickIndex);
}

function isSimulationTownWorldPoint(value: unknown): value is SimulationTownWorldPoint {
  return isSimulationResponseRecord(value)
    && typeof value.x === "number"
    && typeof value.y === "number";
}

function isSimulationTownWorldSize(value: unknown): value is SimulationTownWorldSize {
  return isSimulationResponseRecord(value)
    && isSimulationNonNegativeNumber(value.width)
    && isSimulationNonNegativeNumber(value.height);
}

function isSimulationTownResidentRelatedState(value: unknown): value is SimulationTownResidentRelatedState {
  return isSimulationResponseRecord(value)
    && typeof value.objectId === "string"
    && typeof value.objectTypeId === "string"
    && isSimulationNonNegativeNumber(value.updatedTickIndex)
    && isSimulationResponseRecord(value.state);
}

function isSimulationTownResidentEventReference(value: unknown): value is SimulationTownResidentEventReference {
  return isSimulationResponseRecord(value)
    && typeof value.eventId === "string"
    && typeof value.eventType === "string"
    && isSimulationNonNegativeNumber(value.tickIndex);
}

function isSimulationTownDraftReadiness(value: unknown): value is SimulationTownDraftReadiness {
  return isSimulationResponseRecord(value)
    && (value.status === "ready" || value.status === "partial" || value.status === "blocked")
    && typeof value.canBootstrap === "boolean"
    && Array.isArray(value.issues)
    && value.issues.every(isSimulationTownDraftReadinessIssue);
}

function isSimulationTownDraftReadinessIssue(value: unknown): value is SimulationTownDraftReadinessIssue {
  return isSimulationResponseRecord(value)
    && typeof value.code === "string"
    && (value.severity === "info" || value.severity === "warning" || value.severity === "error")
    && typeof value.message === "string";
}

function isSimulationTownDraftMappingAudit(value: unknown): value is SimulationTownDraftMappingAudit {
  return isSimulationResponseRecord(value)
    && isSimulationNonNegativeNumber(value.sourceObjectCount)
    && isSimulationNonNegativeNumber(value.residentCandidateCount)
    && isSimulationNonNegativeNumber(value.regionCandidateCount)
    && isSimulationNonNegativeNumber(value.routeCandidateCount)
    && isSimulationNonNegativeNumber(value.demandCandidateCount)
    && isSimulationNonNegativeNumber(value.residentMappedCount)
    && isSimulationNonNegativeNumber(value.regionMappedCount)
    && isSimulationNonNegativeNumber(value.routeMappedCount)
    && isSimulationNonNegativeNumber(value.demandMappedCount)
    && isSimulationNonNegativeNumber(value.residentDroppedCount)
    && isSimulationNonNegativeNumber(value.regionDroppedCount)
    && isSimulationNonNegativeNumber(value.routeDroppedCount)
    && isSimulationNonNegativeNumber(value.demandDroppedCount);
}

function isSimulationTownDraftSummary(value: unknown): value is SimulationTownDraftSummary {
  return isSimulationResponseRecord(value)
    && isSimulationNonNegativeNumber(value.demandCount)
    && isSimulationNonNegativeNumber(value.regionCount)
    && isSimulationNonNegativeNumber(value.residentCount)
    && isSimulationNonNegativeNumber(value.routeCount)
    && isSimulationNonNegativeNumber(value.sourceObjectCount);
}

function isSimulationNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function simulationWorkerClaimPath(): string {
  return SIMULATION_WORKER_CLAIM_ROUTE;
}

export function simulationWorkerCallbackPath(runId: SimulationRunId, jobId: string, tickIndex: number): string {
  return `/api/simulation-runs/${encodeURIComponent(runId)}/worker-jobs/${encodeURIComponent(jobId)}/ticks/${encodeURIComponent(String(tickIndex))}/result`;
}

export function simulationWorkerJobsPath(
  runId: SimulationRunId,
  query: SimulationWorkerJobListQuery = {}
): string {
  const params = new URLSearchParams();
  setSimulationWorkerOptionalText(params, "scenarioId", query.scenarioId);
  setSimulationWorkerJobStatus(params, query.status);
  setSimulationWorkerOptionalNumber(params, "tickIndex", query.tickIndex);
  setSimulationWorkerOptionalNumber(params, "limit", query.limit);
  return simulationWorkerRunPath(runId, "worker-jobs", params);
}

export function simulationWorkerJobPath(runId: SimulationRunId, jobId: string): string {
  return `/api/simulation-runs/${encodeURIComponent(runId)}/worker-jobs/${encodeURIComponent(jobId)}`;
}

export function simulationWorkerJobResultsPath(
  runId: SimulationRunId,
  jobId: string,
  query: SimulationWorkerResultListQuery = {}
): string {
  const params = new URLSearchParams();
  setSimulationWorkerOptionalNumber(params, "limit", query.limit);
  return simulationWorkerRunPath(runId, `worker-jobs/${encodeURIComponent(jobId)}/results`, params);
}

export function simulationWorkerTickResultsPath(
  runId: SimulationRunId,
  tickIndex: number,
  query: SimulationWorkerResultListQuery = {}
): string {
  const params = new URLSearchParams();
  setSimulationWorkerOptionalNumber(params, "limit", query.limit);
  return simulationWorkerRunPath(runId, `ticks/${encodeURIComponent(String(tickIndex))}/worker-results`, params);
}

export function simulationWorkerResultPath(runId: SimulationRunId, resultId: string): string {
  return `/api/simulation-runs/${encodeURIComponent(runId)}/worker-results/${encodeURIComponent(resultId)}`;
}

export function simulationWorkerOutputReplayPath(runId: SimulationRunId, resultId: string): string {
  return `${simulationWorkerResultPath(runId, resultId)}/output-replay`;
}

/** Read-only endpoint for comparing a candidate Run against a compatible baseline Run. */
export function simulationRunShadowComparePath(runId: SimulationRunId): string {
  return `/api/simulation-runs/${encodeURIComponent(runId)}/shadow-compare`;
}

function setSimulationWorkerJobStatus(
  params: URLSearchParams,
  status: SimulationWorkerJobListQuery["status"]
): void {
  if (Array.isArray(status)) {
    for (const value of status) {
      setSimulationWorkerOptionalTextAppend(params, "status", value);
    }
    return;
  }
  setSimulationWorkerOptionalText(params, "status", status);
}

function setSimulationWorkerOptionalText(
  params: URLSearchParams,
  name: string,
  value: string | undefined
): void {
  const text = value?.trim();
  if (text) params.set(name, text);
}

function setSimulationWorkerOptionalTextAppend(
  params: URLSearchParams,
  name: string,
  value: string | undefined
): void {
  const text = value?.trim();
  if (text) params.append(name, text);
}

function setSimulationWorkerOptionalNumber(
  params: URLSearchParams,
  name: string,
  value: number | undefined
): void {
  setSimulationOptionalNumber(params, name, value);
}

function setSimulationOptionalNumber(
  params: URLSearchParams,
  name: string,
  value: number | undefined
): void {
  if (typeof value === "number" && Number.isFinite(value)) {
    params.set(name, String(value));
  }
}

function simulationPathWithQuery(path: string, params: URLSearchParams): string {
  const suffix = params.toString();
  return `${path}${suffix ? `?${suffix}` : ""}`;
}

function simulationWorkerRunPath(runId: SimulationRunId, resource: string, params: URLSearchParams): string {
  return simulationPathWithQuery(`/api/simulation-runs/${encodeURIComponent(runId)}/${resource}`, params);
}

export type SimulationWorkerQueryJobStatus =
  | "queued"
  | "leased"
  | "retry_wait"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "expired"
  | "conflict";

export type SimulationWorkerQueryResultStatus =
  | "pending_commit"
  | "committed"
  | "duplicate"
  | "conflict"
  | "failed"
  | "not_ready";

export interface SimulationWorkerJobRecord {
  attempt: number;
  createdAt: string;
  jobId: string;
  maxAttempts: number;
  projectId?: string;
  runId: SimulationRunId;
  status: SimulationWorkerQueryJobStatus;
  tickIndex: number;
  updatedAt: string;
  completedAt?: string;
  inputHash?: string;
  lastError?: string;
  leaseExpiresAt?: string;
  leaseOwner?: string;
  leaseToken?: string;
  outputHash?: string;
  requiredCapabilities?: SimulationWorkerProfileCapability[];
  requiredCapabilityKeys?: string[];
  rulePackId?: string;
  scenarioId?: SimulationScenarioId;
}

export interface SimulationWorkerResultRecord {
  createdAt: string;
  decisionKind: string;
  jobId: string;
  outputHash: string;
  resultId: string;
  runId: SimulationRunId;
  status: SimulationWorkerQueryResultStatus;
  tickIndex: number;
  workerVersion: string;
}

export interface SimulationWorkerJobListResponse {
  jobs: SimulationWorkerJobRecord[];
  kind: "simulation_worker_jobs";
  limit: number;
  runId: SimulationRunId;
}

export function isSimulationWorkerJobListResponse(value: unknown): value is SimulationWorkerJobListResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_worker_jobs"
    && Array.isArray(value.jobs);
}

export interface SimulationWorkerJobResponse {
  job: SimulationWorkerJobRecord | null;
  kind: "simulation_worker_job";
}

export function isSimulationWorkerJobResponse(value: unknown): value is SimulationWorkerJobResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_worker_job"
    && (value.job === null || isSimulationResponseRecord(value.job));
}

export interface SimulationWorkerResultListResponse {
  jobId?: string;
  kind: "simulation_worker_results";
  limit: number;
  results: SimulationWorkerResultRecord[];
  runId?: SimulationRunId;
  tickIndex?: number;
}

export function isSimulationWorkerResultListResponse(value: unknown): value is SimulationWorkerResultListResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_worker_results"
    && Array.isArray(value.results);
}

export interface SimulationWorkerResultResponse {
  kind: "simulation_worker_result";
  result: SimulationWorkerResultRecord | null;
}

export function isSimulationWorkerResultResponse(value: unknown): value is SimulationWorkerResultResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_worker_result"
    && (value.result === null || isSimulationResponseRecord(value.result));
}

export interface SimulationWorkerOutputReplayResponse {
  kind: "simulation_worker_output_replay";
  outcome: unknown;
  resultId: string;
  runId: SimulationRunId;
}

export function isSimulationWorkerOutputReplayResponse(value: unknown): value is SimulationWorkerOutputReplayResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_worker_output_replay"
    && typeof value.resultId === "string"
    && typeof value.runId === "string";
}

export interface SimulationWorkerJobEnqueueRequest {
  inputHash?: string;
  jobId?: string;
  maxAttempts?: number;
  rulePackId?: string;
  tickIndex?: number;
}

export interface SimulationWorkerJobEnqueueResponse {
  created: boolean;
  job: SimulationWorkerJobRecord;
  kind: "simulation_worker_job_enqueue";
}

export function isSimulationWorkerJobEnqueueResponse(value: unknown): value is SimulationWorkerJobEnqueueResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_worker_job_enqueue"
    && typeof value.created === "boolean"
    && isSimulationResponseRecord(value.job);
}

export interface SimulationWorkerClaimRequest {
  capabilities?: SimulationWorkerProfileCapability[];
  leaseMs?: number;
  /** Required by the server for execution; optional in the wire type so invalid legacy clients fail with a governed 400. */
  registrationLeaseId?: string;
  runId?: SimulationRunId;
  scenarioId?: SimulationScenarioId;
  tickIndex?: number | string;
  workerId?: string;
}

export type SimulationWorkerRegistrationStatus = "ready" | "draining" | "blocked" | "expired";

export interface SimulationWorkerPoolBinding {
  /** Stable operator-defined pool name inside one project. */
  poolId: string;
  /** Server-derived authenticated principal that owns this pool membership. */
  ownerPrincipalId: string;
}

export interface SimulationWorkerRegistrationLease {
  leaseId: string;
  expiresAt: string;
  heartbeatIntervalSeconds: number;
}

export interface SimulationWorkerRegistrationRecord {
  schemaVersion: typeof SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION;
  workerId: string;
  workerVersion: string;
  /** Authenticated principal that owns this stable worker identity. */
  principalId: string;
  projectId: string;
  status: SimulationWorkerRegistrationStatus;
  capabilities: SimulationWorkerProfileCapability[];
  capabilityKeys: string[];
  lease: SimulationWorkerRegistrationLease;
  labels: Record<string, string>;
  pool: SimulationWorkerPoolBinding;
  maxConcurrency: number;
  registeredAt: string;
  updatedAt: string;
  lastHeartbeatAt?: string;
}

export interface SimulationWorkerRegistrationRequest {
  schemaVersion: typeof SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION;
  workerId: string;
  workerVersion: string;
  capabilities: SimulationWorkerProfileCapability[];
  labels?: Record<string, string>;
  maxConcurrency?: number;
  poolId?: string;
}

export interface SimulationWorkerRegistrationResponse {
  ok: true;
  kind: "simulation_worker_registration";
  generatedAt: string;
  registration: SimulationWorkerRegistrationRecord;
}

export interface SimulationWorkerHeartbeatRequest {
  schemaVersion: typeof SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION;
  leaseId: string;
  status: Exclude<SimulationWorkerRegistrationStatus, "expired">;
  capabilityKeys: string[];
}

export type SimulationWorkerHeartbeatResponse =
  | {
      ok: true;
      accepted: true;
      kind: "simulation_worker_heartbeat";
      generatedAt: string;
      registration: SimulationWorkerRegistrationRecord;
    }
  | {
      ok: false;
      accepted: false;
      kind: "simulation_worker_heartbeat";
      generatedAt: string;
      error: string;
    };

export interface SimulationWorkerRegistrationsResponse
  extends PageEnvelope<SimulationWorkerRegistrationRecord, { workerId: string }> {
  ok: true;
  kind: "simulation_worker_registrations";
  generatedAt: string;
  summary: {
    total: number;
    ready: number;
    draining: number;
    blocked: number;
    expired: number;
  };
}

export interface SimulationWorkerOperationsWorker {
  workerId: string;
  workerVersion: string;
  status: SimulationWorkerRegistrationStatus;
  labels: Record<string, string>;
  pool: SimulationWorkerPoolBinding;
  capabilityCount: number;
  maxConcurrency: number;
  activeLeases: number;
  availableSlots: number;
  utilizationPercent: number;
  leaseExpiresAt: string;
  lastHeartbeatAt?: string;
}

export interface SimulationWorkerOperationsResponse
  extends PageEnvelope<SimulationWorkerOperationsWorker, { workerId: string }> {
  ok: true;
  kind: "simulation_worker_operations";
  generatedAt: string;
  projectId: string;
  summary: SimulationWorkerOperationsSummary;
}

export interface SimulationWorkerOperationsSummary {
  registrations: {
    total: number;
    ready: number;
    draining: number;
    blocked: number;
    expired: number;
  };
  capacity: {
    declaredSlots: number;
    activeLeases: number;
    availableSlots: number;
    pools: number;
    saturatedWorkers: number;
    orphanedActiveLeases: number;
  };
  jobs: Record<SimulationWorkerQueryJobStatus, number> & {
    claimable: number;
    activeLeases: number;
    staleLeases: number;
  };
}

export const SIMULATION_WORKER_ALERT_POLICY_SCHEMA_VERSION =
  "platform.simulation-worker-alert-policy/v1" as const;

export type SimulationWorkerFleetMetricName =
  | "simulation_worker_registrations"
  | "simulation_worker_capacity_slots"
  | "simulation_worker_capacity_utilization_percent"
  | "simulation_worker_pools"
  | "simulation_worker_saturated_workers"
  | "simulation_worker_orphaned_active_leases"
  | "simulation_worker_jobs"
  | "simulation_worker_job_active_leases"
  | "simulation_worker_job_stale_leases";

export interface SimulationWorkerFleetMetricSample {
  name: SimulationWorkerFleetMetricName;
  type: "gauge";
  help: string;
  value: number;
  /** Labels are restricted to project and finite status/kind dimensions. */
  labels: Record<string, string>;
}

export interface SimulationWorkerFleetAlertThresholds {
  claimableJobsWarning: number;
  utilizationWarningPercent: number;
}

export type SimulationWorkerFleetAlertKind =
  | "claimable_backlog"
  | "queue_without_capacity"
  | "capacity_saturated"
  | "stale_job_leases"
  | "orphaned_active_leases";

export interface SimulationWorkerFleetAlert {
  kind: SimulationWorkerFleetAlertKind;
  severity: "warning" | "critical";
  message: string;
  observed: number;
  threshold?: number;
}

export interface SimulationWorkerFleetMetricsResponse {
  ok: true;
  kind: "simulation_worker_fleet_metrics";
  generatedAt: string;
  projectId: string;
  policy: {
    schemaVersion: typeof SIMULATION_WORKER_ALERT_POLICY_SCHEMA_VERSION;
    thresholds: SimulationWorkerFleetAlertThresholds;
  };
  metrics: SimulationWorkerFleetMetricSample[];
  alerts: SimulationWorkerFleetAlert[];
  summary: {
    warning: number;
    critical: number;
  };
}

export const SIMULATION_WORKER_FLEET_OBSERVATION_SCHEMA_VERSION =
  "platform.simulation-worker-fleet-observation/v1" as const;
export const SIMULATION_WORKER_FLEET_TELEMETRY_RETENTION_SCHEMA_VERSION =
  "platform.simulation-worker-fleet-telemetry-retention/v1" as const;

export interface SimulationWorkerFleetTelemetryRetentionPolicy {
  schemaVersion: typeof SIMULATION_WORKER_FLEET_TELEMETRY_RETENTION_SCHEMA_VERSION;
  observationRetentionDays: number;
  alertEventRetentionDays: number;
  maxObservationsPerProject: number;
  maxAlertEventsPerProject: number;
}

export interface SimulationWorkerFleetObservation {
  schemaVersion: typeof SIMULATION_WORKER_FLEET_OBSERVATION_SCHEMA_VERSION;
  observationId: string;
  observedAt: string;
  projectId: string;
  policy: SimulationWorkerFleetMetricsResponse["policy"];
  summary: SimulationWorkerOperationsSummary;
  alerts: SimulationWorkerFleetAlert[];
}

export type SimulationWorkerFleetAlertTransitionAction =
  | "opened"
  | "escalated"
  | "deescalated"
  | "resolved";

export interface SimulationWorkerFleetAlertTransitionEvent {
  eventId: string;
  projectId: string;
  timestamp: string;
  alertKind: SimulationWorkerFleetAlertKind;
  action: SimulationWorkerFleetAlertTransitionAction;
  previousSeverity?: SimulationWorkerFleetAlert["severity"];
  severity?: SimulationWorkerFleetAlert["severity"];
  observed?: number;
  threshold?: number;
  message: string;
  observationId: string;
}

export interface SimulationWorkerFleetObservationWriteResponse {
  ok: true;
  kind: "simulation_worker_fleet_observation_recorded";
  /** True when an Idempotency-Key replay returned an already durable observation. */
  replayed: boolean;
  generatedAt: string;
  projectId: string;
  retention: SimulationWorkerFleetTelemetryRetentionPolicy;
  observation: SimulationWorkerFleetObservation;
  transitions: SimulationWorkerFleetAlertTransitionEvent[];
}

export interface SimulationWorkerFleetObservationHistoryResponse
  extends PageEnvelope<SimulationWorkerFleetObservation, { observedAt: string; observationId: string }> {
  ok: true;
  kind: "simulation_worker_fleet_observation_history";
  generatedAt: string;
  projectId: string;
  retention: SimulationWorkerFleetTelemetryRetentionPolicy;
}

export const SIMULATION_WORKER_FLEET_SCALING_POLICY_SCHEMA_VERSION =
  "platform.simulation-worker-fleet-scaling-policy/v1" as const;
export const SIMULATION_WORKER_FLEET_SCALING_RECOMMENDATION_SCHEMA_VERSION =
  "platform.simulation-worker-fleet-scaling-recommendation/v1" as const;
export const SIMULATION_WORKER_FLEET_SCALING_EVALUATION_HISTORY_SCHEMA_VERSION =
  "platform.simulation-worker-fleet-scaling-evaluation-history/v1" as const;
export const SIMULATION_WORKER_FLEET_SCALING_PROPOSAL_DRAFT_SCHEMA_VERSION =
  "platform.simulation-worker-fleet-scaling-proposal-draft/v1" as const;
export const SIMULATION_WORKER_FLEET_SCALING_ALGORITHM_VERSION =
  "foundry.simulation-worker-fleet-scaling/stable-window-v1" as const;
export const SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID =
  "platform.simulation-worker-fleet.capacity-change" as const;
export const SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION = "1.0.0" as const;
export const SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID =
  "platform.simulation-worker-fleet-capacity-change/v1" as const;
export const SIMULATION_WORKER_FLEET_CAPACITY_HANDOFF_SCHEMA_VERSION =
  "platform.simulation-worker-fleet-capacity-handoff/v1" as const;

export interface SimulationWorkerFleetScalingPolicy {
  schemaVersion: typeof SIMULATION_WORKER_FLEET_SCALING_POLICY_SCHEMA_VERSION;
  minSlots: number;
  maxSlots: number;
  minimumObservations: number;
  scaleOutConsecutiveObservations: number;
  scaleInConsecutiveObservations: number;
  targetQueuePerSlot: number;
  scaleInUtilizationPercent: number;
  maxScaleOutStep: number;
  maxScaleInStep: number;
  maximumSampleAgeMs: number;
  maximumClockSkewMs: number;
  cooldownMs: number;
}

export type SimulationWorkerFleetScalingDirection = "scale_out" | "scale_in" | "hold" | "blocked";
export type SimulationWorkerFleetScalingReason =
  | "stable_backlog_without_capacity"
  | "stable_idle_capacity"
  | "within_target_band"
  | "cooldown_active"
  | "insufficient_observations"
  | "stale_observations"
  | "future_observations"
  | "unsafe_lease_state"
  | "policy_bounds_reached";

export interface SimulationWorkerFleetScalingRecommendationResponse {
  ok: true;
  kind: "simulation_worker_fleet_scaling_recommendation";
  schemaVersion: typeof SIMULATION_WORKER_FLEET_SCALING_RECOMMENDATION_SCHEMA_VERSION;
  generatedAt: string;
  projectId: string;
  policy: SimulationWorkerFleetScalingPolicy;
  evaluation: {
    evaluationId: string;
    algorithmVersion: typeof SIMULATION_WORKER_FLEET_SCALING_ALGORITHM_VERSION;
    evaluatedAt: string;
    policyDigest: string;
    evidenceDigest: string;
    reproducible: true;
  };
  recommendation: {
    direction: SimulationWorkerFleetScalingDirection;
    reason: SimulationWorkerFleetScalingReason;
    currentSlots: number;
    desiredSlots: number;
    delta: number;
    approvalRequired: true;
    executionExposed: false;
  };
  evidence: {
    observationIds: string[];
    contextObservationIds: string[];
    observedFrom?: string;
    observedThrough?: string;
    sampleCount: number;
    contextSampleCount: number;
    stableSampleCount: number;
    maxClaimableJobs: number;
    averageUtilizationPercent: number;
    currentActiveLeases: number;
    lastCapacityChangeAt?: string;
  };
}

export interface SimulationWorkerFleetScalingEvaluationHistoryResponse
  extends PageEnvelope<SimulationWorkerFleetScalingRecommendationResponse, { observedAt: string; observationId: string }> {
  ok: true;
  kind: "simulation_worker_fleet_scaling_evaluation_history";
  schemaVersion: typeof SIMULATION_WORKER_FLEET_SCALING_EVALUATION_HISTORY_SCHEMA_VERSION;
  generatedAt: string;
  projectId: string;
  policy: SimulationWorkerFleetScalingPolicy;
}

export type SimulationWorkerFleetScalingProposalDraftBlocker =
  | "recommendation_not_actionable"
  | "evidence_window_missing"
  | "evidence_expired";

/**
 * Read-only bridge into the existing governed Proposal API. Producing this
 * payload never creates a Proposal and never exposes a capacity actuator.
 */
export interface SimulationWorkerFleetScalingProposalDraftResponse {
  ok: true;
  kind: "simulation_worker_fleet_scaling_proposal_draft";
  schemaVersion: typeof SIMULATION_WORKER_FLEET_SCALING_PROPOSAL_DRAFT_SCHEMA_VERSION;
  generatedAt: string;
  projectId: string;
  evaluation: SimulationWorkerFleetScalingRecommendationResponse["evaluation"];
  eligible: boolean;
  blockers: SimulationWorkerFleetScalingProposalDraftBlocker[];
  proposal?: {
    question: string;
    actionTypeId: typeof SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID;
    projectId: string;
    resourceId: string;
    resourceType: "simulation_worker_fleet";
    target: string;
    rationale: string;
    persist: true;
    parameters: {
      algorithmVersion: typeof SIMULATION_WORKER_FLEET_SCALING_ALGORITHM_VERSION;
      currentSlots: number;
      desiredSlots: number;
      direction: "scale_out" | "scale_in";
      evaluationId: string;
      evidenceDigest: string;
      intentId: string;
      policyDigest: string;
      validUntil: string;
    };
  };
  handoff: {
    mode: "governed_external_worker";
    actionTypeVersion: typeof SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION;
    governedTaskId: typeof SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID;
    approvalRequired: true;
    providerBindingRequired: true;
    executionExposed: false;
    clientToken?: string;
    validUntil?: string;
  };
}

/**
 * Explicit governance-to-execution handoff. This only queues an immutable
 * approved intent; provider mutation remains outside the Foundry process.
 */
export interface SimulationWorkerFleetCapacityHandoffRequest {
  proposalId: string;
}

export interface SimulationWorkerFleetCapacityHandoffResponse {
  ok: true;
  kind: "simulation_worker_fleet_capacity_handoff";
  schemaVersion: typeof SIMULATION_WORKER_FLEET_CAPACITY_HANDOFF_SCHEMA_VERSION;
  generatedAt: string;
  created: boolean;
  projectId: string;
  proposalId: string;
  intentId: string;
  run: {
    runId: string;
    taskId: typeof SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID;
    status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
    attempt: number;
    maxAttempts: number;
    createdAt: string;
    updatedAt: string;
  };
  boundary: {
    providerMutationPerformed: false;
    providerWorkerRequired: true;
    approvalRevalidated: true;
    immutableIntent: true;
  };
}

export interface SimulationWorkerFleetAlertTransitionHistoryResponse
  extends PageEnvelope<SimulationWorkerFleetAlertTransitionEvent, { timestamp: string; eventId: string }> {
  ok: true;
  kind: "simulation_worker_fleet_alert_transition_history";
  generatedAt: string;
  projectId: string;
  retention: SimulationWorkerFleetTelemetryRetentionPolicy;
}

export function simulationWorkerMetricsPath(projectId: string): string {
  const params = new URLSearchParams({ projectId });
  return `${SIMULATION_WORKER_METRICS_ROUTE}?${params.toString()}`;
}

/** Immutable, read-only material supplied with a leased worker job. */
export interface SimulationWorkerExecutionContext {
  runId: SimulationRunId;
  scenarioId: SimulationScenarioId;
  tickIndex: number;
  currentTick: number;
  profileBinding?: SimulationRunProfileBinding;
  snapshot: SimulationSnapshotReference;
  parameters: Record<string, unknown>;
  currentState: SimulationObjectState[];
}

export type SimulationWorkerClaimResponse =
  | {
      claimed: true;
      job: SimulationWorkerJobRecord;
      kind: "simulation_worker_claim";
      leaseExpiresAt: string;
      leaseOwner: string;
      leaseToken: string;
      matchedCapabilityKey?: string;
      execution?: SimulationWorkerExecutionContext;
    }
  | {
      claimed: false;
      job: null;
      kind: "simulation_worker_claim";
    };

export function isSimulationWorkerClaimResponse(value: unknown): value is SimulationWorkerClaimResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_worker_claim"
    && (
      (value.claimed === true
        && isSimulationResponseRecord(value.job)
        && typeof value.leaseExpiresAt === "string"
        && typeof value.leaseOwner === "string"
        && typeof value.leaseToken === "string")
      || (value.claimed === false && value.job === null)
    );
}

export type SimulationWorkerCallbackResponse =
  | {
      kind: "simulation_worker_callback";
      resultId?: string;
      ok?: boolean;
      [key: string]: unknown;
    }
  | {
      decision: unknown;
      job: SimulationWorkerJobRecord;
      kind: "committed" | "recorded" | "replayed";
      result: SimulationWorkerResultRecord;
      serviceCommit?: unknown;
    };

export function isSimulationWorkerCallbackResponse(value: unknown): value is SimulationWorkerCallbackResponse {
  return isSimulationResponseRecord(value)
    && (
      value.kind === "simulation_worker_callback"
      || (
        (value.kind === "committed" || value.kind === "recorded" || value.kind === "replayed")
        && isSimulationResponseRecord(value.job)
        && isSimulationResponseRecord(value.result)
      )
    );
}

export type SimulationReadinessStatus = "ready" | "not_ready" | "not_configured" | "unknown";

export interface SimulationReadinessSignal {
  status: SimulationReadinessStatus;
  mode: string;
  details: string;
  evidence?: string[];
  warnings?: string[];
}

export interface SimulationReadinessDescriptor {
  runtime: SimulationReadinessSignal;
  store: SimulationReadinessSignal;
  schema: SimulationReadinessSignal;
  migrations: SimulationReadinessSignal;
}

export type SimulationReadinessDescriptorPatch = {
  [Key in keyof SimulationReadinessDescriptor]?: Partial<SimulationReadinessDescriptor[Key]>;
};

export interface SimulationCapabilitiesResponse {
  ok: true;
  kind: "simulation_capabilities";
  generatedAt: string;
  capabilityId: "core.simulation";
  isolation: SimulationIsolationPolicy;
  limits: SimulationLimits;
  readiness: SimulationReadinessDescriptor;
  profiles?: SimulationCapabilityProfileDescriptor[];
  surfaces: {
    workers: SimulationReadinessSignal;
    replayEvidence: SimulationReadinessSignal;
    rollups: SimulationReadinessSignal;
    spatial: SimulationReadinessSignal;
    proposals: SimulationReadinessSignal;
  };
  adapters: {
    persistence: "memory" | "postgres" | "external";
    snapshotMaterializer: "none" | "manual" | "object_set";
    ruleEngine: "none" | "inline" | "worker";
    metricStore: "memory" | "postgres" | "timeseries";
    spatial: "none" | "semantic" | "postgis";
    proposalBridge: "none" | "governed_write";
  };
  warnings: string[];
}

export interface SimulationCapabilityProfileDescriptor {
  profileId: SimulationProfile;
  profileVersion: string;
  manifestDigest: string;
  aliases: SimulationProfile[];
  inputSchemaVersion: string;
  executionMode: "inline" | "worker" | "hybrid";
  rulePack: SimulationVersionedComponentReference;
  predictionModel?: SimulationVersionedComponentReference;
  solver?: SimulationVersionedComponentReference;
  supportedObjectTypeIds: string[];
  allowedActionTypeIds: string[];
  exchange?: SimulationExchangeCompatibilityDescriptor;
  status: "ready";
}

export function isSimulationCapabilitiesResponse(value: unknown): value is SimulationCapabilitiesResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_capabilities"
    && value.capabilityId === "core.simulation"
    && isSimulationResponseRecord(value.readiness)
    && isSimulationResponseRecord(value.surfaces)
    && (value.profiles === undefined || Array.isArray(value.profiles))
    && Array.isArray(value.warnings);
}

export interface SimulationScenario {
  scenarioId: SimulationScenarioId;
  name: string;
  description?: string;
  profile: SimulationProfile;
  status: SimulationScenarioStatus;
  savedObjectSetId?: string;
  ontologyVersion?: string;
  rulePackId?: string;
  allowedActionTypeIds: string[];
  parameters: Record<string, unknown>;
  isolation: SimulationIsolationPolicy;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SimulationScenarioCreateRequest extends SimulationProjectScope {
  scenarioId?: SimulationScenarioId;
  name: string;
  description?: string;
  profile?: SimulationProfile;
  savedObjectSetId?: string;
  ontologyVersion?: string;
  rulePackId?: string;
  allowedActionTypeIds?: string[];
  parameters?: Record<string, unknown>;
  createdBy?: string;
}

export interface SimulationScenarioResponse {
  ok: true;
  kind: "simulation_scenario";
  generatedAt: string;
  scenario: SimulationScenario;
}

export function isSimulationScenarioResponse(value: unknown): value is SimulationScenarioResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_scenario"
    && isSimulationResponseRecord(value.scenario);
}

export interface SimulationScenariosResponse {
  ok: true;
  kind: "simulation_scenarios";
  generatedAt: string;
  scenarios: SimulationScenario[];
}

export function isSimulationScenariosResponse(value: unknown): value is SimulationScenariosResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_scenarios"
    && Array.isArray(value.scenarios);
}

export interface SimulationSnapshotReference {
  snapshotId?: string;
  sourceSavedObjectSetId?: string;
  objectCount?: number;
  linkCount?: number;
  ontologyVersion?: string;
  frozenAt?: string;
  lineage?: Record<string, unknown>;
}

export interface SimulationRunLedgerSummary {
  authority: "backend_ledger";
  committedTicks: number;
  lastCommittedTick?: number;
  updatedAt?: string;
}

export interface SimulationRun {
  runId: SimulationRunId;
  scenarioId: SimulationScenarioId;
  /** Scenario profile as requested when this run was created. */
  profile?: SimulationProfile;
  /** Canonical, version-frozen capability binding resolved by the runtime. */
  profileBinding?: SimulationRunProfileBinding;
  rulePackId?: string;
  status: SimulationRunStatus;
  clockMode: SimulationClockMode;
  tickIntervalMs?: number;
  currentTick: number;
  ledger?: SimulationRunLedgerSummary;
  snapshot: SimulationSnapshotReference;
  parameters: Record<string, unknown>;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  error?: {
    message: string;
    code?: string;
  };
}

export interface SimulationRunCreateRequest extends SimulationProjectScope {
  runId?: SimulationRunId;
  clockMode?: SimulationClockMode;
  tickIntervalMs?: number;
  snapshot?: SimulationSnapshotReference;
  parameters?: Record<string, unknown>;
  createdBy?: string;
}

export interface SimulationRunResponse {
  ok: true;
  kind: "simulation_run";
  generatedAt: string;
  run: SimulationRun;
}

export function isSimulationRunResponse(value: unknown): value is SimulationRunResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_run"
    && isSimulationResponseRecord(value.run);
}

export interface SimulationRunsResponse {
  ok: true;
  kind: "simulation_runs";
  generatedAt: string;
  runs: SimulationRun[];
}

export function isSimulationRunsResponse(value: unknown): value is SimulationRunsResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_runs"
    && Array.isArray(value.runs);
}

export interface SimulationActionIntentInput {
  intentId?: SimulationActionIntentId;
  actorType?: SimulationActorType;
  actorId?: string;
  actionTypeId: string;
  evidenceEventId?: SimulationEventId;
  evidenceSource?: string;
  priorityScore?: number;
  targetObjectSetId?: string;
  targetObjectIds?: string[];
  parameters?: Record<string, unknown>;
}

export interface SimulationActionIntent {
  intentId: SimulationActionIntentId;
  runId: SimulationRunId;
  tickIndex: number;
  actorType: SimulationActorType;
  actorId?: string;
  actionTypeId: string;
  evidenceEventId?: SimulationEventId;
  evidenceSource?: string;
  priorityScore?: number;
  targetObjectSetId?: string;
  targetObjectIds: string[];
  parameters: Record<string, unknown>;
  status: "accepted";
  createdAt: string;
}

export interface SimulationEventInput {
  eventId?: SimulationEventId;
  eventType: string;
  subjectObjectId?: string;
  subjectObjectTypeId?: string;
  payload?: Record<string, unknown>;
  causedByActionIntentId?: SimulationActionIntentId;
  ruleId?: string;
}

export interface SimulationEvent {
  eventId: SimulationEventId;
  runId: SimulationRunId;
  tickId: SimulationTickId;
  tickIndex: number;
  eventIndex: number;
  eventType: string;
  subjectObjectId?: string;
  subjectObjectTypeId?: string;
  payload: Record<string, unknown>;
  causedByActionIntentId?: SimulationActionIntentId;
  ruleId?: string;
  createdAt: string;
}

export interface SimulationMetricInput {
  metricId?: SimulationMetricId;
  scopeType?: SimulationScopeType;
  scopeId?: string;
  metricKey: string;
  metricValue: number;
  unit?: string;
  dimensions?: Record<string, string | number | boolean>;
}

export interface SimulationMetric {
  metricId: SimulationMetricId;
  runId: SimulationRunId;
  tickId: SimulationTickId;
  tickIndex: number;
  simTime: string;
  scopeType: SimulationScopeType;
  scopeId?: string;
  metricKey: string;
  metricValue: number;
  unit?: string;
  dimensions: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface SimulationObjectStatePatch {
  objectId: string;
  objectTypeId: string;
  state: Record<string, unknown>;
  derivedMetrics?: Record<string, number>;
}

export interface SimulationObjectState {
  runId: SimulationRunId;
  objectId: string;
  objectTypeId: string;
  tickIndex: number;
  state: Record<string, unknown>;
  derivedMetrics: Record<string, number>;
  updatedAt: string;
}

export interface SimulationTickAdvanceRequest {
  tickIndex?: number;
  simTime?: string;
  actor?: string;
  intents?: SimulationActionIntentInput[];
  events?: SimulationEventInput[];
  metrics?: SimulationMetricInput[];
  statePatches?: SimulationObjectStatePatch[];
}

export interface SimulationTick {
  tickId: SimulationTickId;
  runId: SimulationRunId;
  tickIndex: number;
  simTime: string;
  status: SimulationTickStatus;
  inputCount: number;
  eventCount: number;
  metricCount: number;
  statePatchCount: number;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  diagnostics?: SimulationRunnerDiagnostic[];
  error?: {
    message: string;
    code?: string;
  };
}

export type SimulationTickAuthority = "backend_ledger" | "backend_preview" | "client_projection";

export interface SimulationTickResponse {
  ok: true;
  kind: "simulation_tick";
  authority: "backend_ledger";
  committed: true;
  generatedAt: string;
  run: SimulationRun;
  tick: SimulationTick;
  intents: SimulationActionIntent[];
  events: SimulationEvent[];
  metrics: SimulationMetric[];
  states: SimulationObjectState[];
}

export interface SimulationTickPreviewResponse {
  ok: true;
  kind: "simulation_tick_preview";
  authority: "backend_preview";
  committed: false;
  generatedAt: string;
  run: SimulationRun;
  tick: SimulationTick;
  intents: SimulationActionIntent[];
  events: SimulationEvent[];
  metrics: SimulationMetric[];
  states: SimulationObjectState[];
}

export function isSimulationCommittedTickResponse(value: unknown): value is SimulationTickResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_tick"
    && value.authority === "backend_ledger"
    && value.committed === true;
}

export function isSimulationTickPreviewResponse(value: unknown): value is SimulationTickPreviewResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_tick_preview"
    && value.authority === "backend_preview"
    && value.committed === false;
}

function isSimulationResponseRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSimulationStringPageEnvelope(
  value: unknown
): value is Record<string, unknown> & PageEnvelope<Record<string, unknown>, string> {
  if (!isSimulationResponseRecord(value) || !Array.isArray(value.items) || !isSimulationResponseRecord(value.page)) {
    return false;
  }
  const limit = value.page.limit;
  const nextCursor = value.page.nextCursor;
  return Number.isSafeInteger(limit)
    && (limit as number) > 0
    && (nextCursor === null || typeof nextCursor === "string");
}

export interface SimulationEventsQuery {
  fromTick?: number;
  toTick?: number;
  limit?: number;
  eventType?: string;
}

export interface SimulationEventsResponse extends PageEnvelope<SimulationEvent, string> {
  ok: true;
  kind: "simulation_events";
  generatedAt: string;
  runId: SimulationRunId;
}

export function isSimulationEventsResponse(value: unknown): value is SimulationEventsResponse {
  return isSimulationStringPageEnvelope(value)
    && value.kind === "simulation_events"
    && value.items.every((item) => isSimulationResponseRecord(item));
}

export interface SimulationMetricsQuery {
  fromTick?: number;
  toTick?: number;
  limit?: number;
  metricKey?: string;
  scopeType?: SimulationScopeType;
  scopeId?: string;
}

export interface SimulationMetricsResponse extends PageEnvelope<SimulationMetric, string> {
  ok: true;
  kind: "simulation_metrics";
  generatedAt: string;
  runId: SimulationRunId;
}

/** A read-only Shadow comparison. Candidate and baseline remain independent Simulation runs. */
export interface SimulationShadowComparisonRequest {
  runId: SimulationRunId;
  baselineRunId: SimulationRunId;
  comparisonMode: "scenario_delta";
  identityDimensionKeys?: string[];
  metricKeys?: string[];
  limit?: number;
}

export interface SimulationShadowMetricDelta {
  metricKey: string;
  unit?: string;
  scopeType: SimulationScopeType;
  scopeId?: string;
  dimensions: Record<string, string | number | boolean>;
  baselineValue?: number;
  candidateValue?: number;
  delta?: number;
}

export interface SimulationShadowComparisonResponse {
  ok: true;
  kind: "simulation_shadow_comparison";
  generatedAt: string;
  runId: SimulationRunId;
  baselineRunId: SimulationRunId;
  comparisonMode: "scenario_delta";
  snapshotId: string;
  profileBinding: SimulationRunProfileBinding;
  metrics: SimulationShadowMetricDelta[];
}

export function isSimulationShadowComparisonResponse(value: unknown): value is SimulationShadowComparisonResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_shadow_comparison"
    && typeof value.runId === "string"
    && typeof value.baselineRunId === "string"
    && value.comparisonMode === "scenario_delta"
    && typeof value.snapshotId === "string"
    && isSimulationResponseRecord(value.profileBinding)
    && Array.isArray(value.metrics);
}

export function isSimulationMetricsResponse(value: unknown): value is SimulationMetricsResponse {
  return isSimulationStringPageEnvelope(value)
    && value.kind === "simulation_metrics"
    && value.items.every((item) => isSimulationResponseRecord(item));
}

export type SimulationMetricRollupAggregation =
  | "avg"
  | "count"
  | "latest"
  | "max"
  | "min"
  | "sum";

export interface SimulationMetricRollupQueryRequest {
  aggregation: SimulationMetricRollupAggregation;
  bucketSizeTicks: number;
  fromTick?: number;
  limit?: number;
  metricKey: string;
  runId: SimulationRunId;
  scopeId?: string;
  scopeType?: SimulationScopeType;
  toTick?: number;
}

export interface SimulationMetricRollupPoint {
  bucketEndTick: number;
  bucketStartTick: number;
  count: number;
  scopeId?: string;
  scopeType?: SimulationScopeType;
  unit?: string;
  value: number;
}

export interface SimulationMetricRollupQueryResult {
  aggregation: SimulationMetricRollupAggregation;
  bucketSizeTicks: number;
  kind: "simulation_metric_rollup";
  metricKey: string;
  points: SimulationMetricRollupPoint[];
  runId: SimulationRunId;
  sourceLimit: number;
  sourceMetricCount: number;
  sourceTruncated: boolean;
}

export function isSimulationMetricRollupQueryResult(value: unknown): value is SimulationMetricRollupQueryResult {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_metric_rollup"
    && Array.isArray(value.points)
    && isSimulationNonNegativeNumber(value.sourceLimit)
    && isSimulationNonNegativeNumber(value.sourceMetricCount)
    && typeof value.sourceTruncated === "boolean";
}

export type SimulationMetricSeriesQueryRequest = SimulationMetricRollupQueryRequest;

export interface SimulationMetricSeriesQueryResult {
  aggregation: SimulationMetricRollupAggregation;
  bucketSizeTicks: number;
  kind: "simulation_metric_series";
  metricKey: string;
  points: SimulationMetricRollupPoint[];
  runId: SimulationRunId;
  sourceLimit: number;
  sourceMetricCount: number;
  sourceTruncated: boolean;
}

export function isSimulationMetricSeriesQueryResult(value: unknown): value is SimulationMetricSeriesQueryResult {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_metric_series"
    && Array.isArray(value.points)
    && isSimulationNonNegativeNumber(value.sourceLimit)
    && isSimulationNonNegativeNumber(value.sourceMetricCount)
    && typeof value.sourceTruncated === "boolean";
}

export interface SimulationStateQuery {
  objectTypeId?: string;
  objectId?: string;
  limit?: number;
}

export interface SimulationStateResponse extends PageEnvelope<SimulationObjectState, string> {
  ok: true;
  kind: "simulation_state";
  generatedAt: string;
  runId: SimulationRunId;
}

export function isSimulationStateResponse(value: unknown): value is SimulationStateResponse {
  return isSimulationStringPageEnvelope(value)
    && value.kind === "simulation_state"
    && value.items.every((item) => isSimulationResponseRecord(item));
}

export interface SimulationSpatialRegionMembershipQuery {
  limit?: number;
  objectTypeId?: string;
  regionId: string;
  runId: SimulationRunId;
}

export interface SimulationSpatialRegionsQuery {
  limit?: number;
  objectTypeId?: string;
  runId: SimulationRunId;
}

export interface SimulationSpatialRegionSummary {
  memberCount: number;
  objectTypeIds: string[];
  regionId: string;
  zoneIds: string[];
}

export interface SimulationSpatialRegionsResponse {
  kind: "simulation_spatial_regions";
  limit: number;
  regions: SimulationSpatialRegionSummary[];
  runId: SimulationRunId;
  sourceStateCount: number;
  sourceTruncated: boolean;
}

export function isSimulationSpatialRegionsResponse(value: unknown): value is SimulationSpatialRegionsResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_spatial_regions"
    && Array.isArray(value.regions)
    && value.regions.every((region) => isSimulationSpatialRegionSummary(region))
    && isSimulationNonNegativeNumber(value.sourceStateCount)
    && typeof value.sourceTruncated === "boolean";
}

export interface SimulationSpatialRegionMember {
  locationRef?: string;
  objectId: string;
  objectTypeId: string;
  regionId: string;
  tickIndex: number;
  zoneId?: string;
}

export interface SimulationSpatialRegionMembershipResponse {
  kind: "simulation_spatial_region_membership";
  limit: number;
  members: SimulationSpatialRegionMember[];
  regionId: string;
  runId: SimulationRunId;
  sourceStateCount: number;
  sourceTruncated: boolean;
}

export function isSimulationSpatialRegionMembershipResponse(value: unknown): value is SimulationSpatialRegionMembershipResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_spatial_region_membership"
    && Array.isArray(value.members)
    && isSimulationNonNegativeNumber(value.sourceStateCount)
    && typeof value.sourceTruncated === "boolean";
}

function isSimulationSpatialRegionSummary(value: unknown): value is SimulationSpatialRegionSummary {
  return isSimulationResponseRecord(value)
    && isSimulationNonNegativeNumber(value.memberCount)
    && typeof value.regionId === "string"
    && Array.isArray(value.objectTypeIds)
    && value.objectTypeIds.every((objectTypeId) => typeof objectTypeId === "string")
    && Array.isArray(value.zoneIds)
    && value.zoneIds.every((zoneId) => typeof zoneId === "string");
}

export interface SimulationProposalEvidenceQuery {
  eventType?: string;
  limit?: number;
  metricKey?: string;
  objectId?: string;
  objectTypeId?: string;
  runId: SimulationRunId;
}

export interface SimulationProposalEvidenceBundle {
  eventIds: SimulationEventId[];
  generatedAt: string;
  metricIds: SimulationMetricId[];
  objectStateRefs: Array<{
    objectId: string;
    objectTypeId: string;
    tickIndex: number;
  }>;
  ontologyVersion?: string;
  profileBinding?: SimulationRunProfileBinding;
  proposalActions?: SimulationProposalEvidenceAction[];
  runId: SimulationRunId;
  scenarioId: SimulationScenarioId;
  snapshotId?: string;
}

export interface SimulationProposalEvidenceAction {
  actionTypeId: string;
  confidence?: number;
  estimatedCost?: number;
  eventId: SimulationEventId;
  parameters: Record<string, unknown>;
  priorityScore?: number;
  strategy?: string;
  subjectObjectId?: string;
  subjectObjectTypeId?: string;
  targetObjectIds: string[];
  title?: string;
}

export interface SimulationProposalEvidenceResponse {
  evidence: SimulationProposalEvidenceBundle;
  kind: "simulation_proposal_evidence";
  limit: number;
  runId: SimulationRunId;
}

export function isSimulationProposalEvidenceResponse(value: unknown): value is SimulationProposalEvidenceResponse {
  return isSimulationResponseRecord(value)
    && value.kind === "simulation_proposal_evidence"
    && isSimulationResponseRecord(value.evidence);
}

export interface SimulationPolicySummaryMetricLike {
  readonly dimensions?: Record<string, string | number | boolean>;
  readonly metricKey: string;
  readonly metricValue: number;
  readonly scopeId?: string;
  readonly scopeType?: SimulationScopeType;
  readonly tickIndex?: number;
}

export function isSimulationPolicySummaryMetricKey(metricKey: string): boolean {
  return metricKey.startsWith("town.policy.effects.") || metricKey.startsWith("town.policy.lifecycle.");
}

export function mergeSimulationPolicySummaryMetrics<T extends SimulationPolicySummaryMetricLike>(
  metrics: readonly T[]
): T[] {
  const merged: T[] = [];
  const indexes = new Map<string, number>();
  for (const metric of metrics) {
    const key = simulationPolicySummaryMergeKey(metric);
    if (!key) {
      merged.push(metric);
      continue;
    }
    const existingIndex = indexes.get(key);
    if (existingIndex === undefined) {
      indexes.set(key, merged.length);
      merged.push(metric);
      continue;
    }
    merged[existingIndex] = mergeSimulationPolicySummaryMetric(merged[existingIndex]!, metric);
  }
  return merged;
}

function simulationPolicySummaryMergeKey(metric: SimulationPolicySummaryMetricLike): string | undefined {
  if (!isSimulationPolicySummaryMetricKey(metric.metricKey)) return undefined;
  return `${metric.tickIndex ?? "current"}:${metric.scopeType ?? "run"}:${metric.scopeId ?? ""}:${metric.metricKey}`;
}

function mergeSimulationPolicySummaryMetric<T extends SimulationPolicySummaryMetricLike>(left: T, right: T): T {
  const dimensions = {
    ...left.dimensions,
    ...right.dimensions
  };
  if (left.metricKey === "town.policy.effects.active") {
    const activeEffectCount = left.metricValue + right.metricValue;
    const evidenceBackedEffectCount = sumPolicySummaryDimension(left, right, "evidenceBackedEffectCount");
    const missingEvidenceEffectCount = sumPolicySummaryDimension(left, right, "missingEvidenceEffectCount");
    const maxRemainingTicks = Math.max(numberPolicySummaryDimension(left.dimensions?.maxRemainingTicks) ?? 0, numberPolicySummaryDimension(right.dimensions?.maxRemainingTicks) ?? 0);
    const priorityScoredEffectCount = sumPolicySummaryDimension(left, right, "priorityScoredEffectCount");
    const evidenceCoverageState = activeEffectCount <= 0 ? "clear" : missingEvidenceEffectCount > 0 ? "missing" : "covered";
    const lifecycleState = activeEffectCount <= 0 ? "clear" : maxRemainingTicks <= 1 ? "expiring" : "active";
    return {
      ...right,
      dimensions: {
        ...dimensions,
        activeEffectCount,
        evidenceBackedEffectCount,
        evidenceCoverageState,
        lifecycleState,
        maxRemainingTicks,
        missingEvidenceEffectCount,
        priorityScoredEffectCount,
        totalEffectiveIntensity: roundPolicySummary((numberPolicySummaryDimension(left.dimensions?.totalEffectiveIntensity) ?? 0) + (numberPolicySummaryDimension(right.dimensions?.totalEffectiveIntensity) ?? 0))
      },
      metricValue: activeEffectCount
    };
  }
  if (left.metricKey === "town.policy.effects.evidence_backed_count" || left.metricKey === "town.policy.effects.missing_evidence_count" || left.metricKey === "town.policy.lifecycle.priority_scored_count") {
    return {
      ...right,
      dimensions,
      metricValue: left.metricValue + right.metricValue
    };
  }
  if (left.metricKey === "town.policy.lifecycle.max_remaining_ticks") {
    return {
      ...right,
      dimensions,
      metricValue: Math.max(left.metricValue, right.metricValue)
    };
  }
  if (left.metricKey === "town.policy.effects.evidence_coverage_state") {
    const activeEffectCount = sumPolicySummaryDimension(left, right, "activeEffectCount");
    const evidenceBackedEffectCount = sumPolicySummaryDimension(left, right, "evidenceBackedEffectCount");
    const missingEvidenceEffectCount = sumPolicySummaryDimension(left, right, "missingEvidenceEffectCount");
    const state = activeEffectCount <= 0 ? "clear" : missingEvidenceEffectCount > 0 ? "missing" : "covered";
    return {
      ...right,
      dimensions: {
        ...dimensions,
        activeEffectCount,
        evidenceBackedEffectCount,
        missingEvidenceEffectCount,
        state
      },
      metricValue: state === "covered" ? 2 : state === "missing" ? 1 : 0
    };
  }
  if (left.metricKey === "town.policy.lifecycle.state") {
    const leftPriorityCount = numberPolicySummaryDimension(left.dimensions?.priorityScoredEffectCount) ?? 0;
    const rightPriorityCount = numberPolicySummaryDimension(right.dimensions?.priorityScoredEffectCount) ?? 0;
    const priorityScoredEffectCount = leftPriorityCount + rightPriorityCount;
    const activeEffectCount = sumPolicySummaryDimension(left, right, "activeEffectCount");
    const maxRemainingTicks = Math.max(numberPolicySummaryDimension(left.dimensions?.maxRemainingTicks) ?? 0, numberPolicySummaryDimension(right.dimensions?.maxRemainingTicks) ?? 0);
    const averagePriorityScore = weightedPolicySummaryAverage(
      numberPolicySummaryDimension(left.dimensions?.averagePriorityScore),
      leftPriorityCount,
      numberPolicySummaryDimension(right.dimensions?.averagePriorityScore),
      rightPriorityCount
    );
    const state = activeEffectCount <= 0 ? "clear" : maxRemainingTicks <= 1 ? "expiring" : "active";
    return {
      ...right,
      dimensions: {
        ...dimensions,
        activeEffectCount,
        averagePriorityScore: averagePriorityScore ?? 0,
        maxRemainingTicks,
        priorityScoredEffectCount,
        state
      },
      metricValue: state === "active" ? 2 : state === "expiring" ? 1 : 0
    };
  }
  return right;
}

function sumPolicySummaryDimension(left: SimulationPolicySummaryMetricLike, right: SimulationPolicySummaryMetricLike, key: string): number {
  return (numberPolicySummaryDimension(left.dimensions?.[key]) ?? 0) + (numberPolicySummaryDimension(right.dimensions?.[key]) ?? 0);
}

function weightedPolicySummaryAverage(leftValue: number | undefined, leftWeight: number, rightValue: number | undefined, rightWeight: number): number | undefined {
  const totalWeight = leftWeight + rightWeight;
  if (totalWeight <= 0) return rightValue ?? leftValue;
  return roundPolicySummary(((leftValue ?? 0) * leftWeight + (rightValue ?? 0) * rightWeight) / totalWeight);
}

function numberPolicySummaryDimension(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function roundPolicySummary(value: number): number {
  return Math.round(value * 1000) / 1000;
}
