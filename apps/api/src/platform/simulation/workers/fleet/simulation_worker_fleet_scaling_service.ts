import { createHash } from "node:crypto";
import {
  SIMULATION_WORKER_FLEET_SCALING_ALGORITHM_VERSION,
  SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
  SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION,
  SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID,
  SIMULATION_WORKER_FLEET_SCALING_EVALUATION_HISTORY_SCHEMA_VERSION,
  SIMULATION_WORKER_FLEET_SCALING_POLICY_SCHEMA_VERSION,
  SIMULATION_WORKER_FLEET_SCALING_PROPOSAL_DRAFT_SCHEMA_VERSION,
  SIMULATION_WORKER_FLEET_SCALING_RECOMMENDATION_SCHEMA_VERSION,
  type SimulationProjectScope,
  type SimulationWorkerFleetObservation,
  type SimulationWorkerFleetScalingPolicy,
  type SimulationWorkerFleetScalingEvaluationHistoryResponse,
  type SimulationWorkerFleetScalingProposalDraftResponse,
  type SimulationWorkerFleetScalingReason,
  type SimulationWorkerFleetScalingRecommendationResponse
} from "#shared/simulation";
import type { SimulationWorkerTelemetryService } from "../services/simulation_worker_telemetry_service.js";

export const DEFAULT_SIMULATION_WORKER_FLEET_SCALING_POLICY: SimulationWorkerFleetScalingPolicy = Object.freeze({
  schemaVersion: SIMULATION_WORKER_FLEET_SCALING_POLICY_SCHEMA_VERSION,
  minSlots: 1,
  maxSlots: 100,
  minimumObservations: 3,
  scaleOutConsecutiveObservations: 3,
  scaleInConsecutiveObservations: 5,
  targetQueuePerSlot: 2,
  scaleInUtilizationPercent: 25,
  maxScaleOutStep: 4,
  maxScaleInStep: 1,
  maximumSampleAgeMs: 180_000,
  maximumClockSkewMs: 30_000,
  cooldownMs: 300_000
});

export interface SimulationWorkerFleetScalingService {
  recommendation(input: { scope?: SimulationProjectScope }): Promise<SimulationWorkerFleetScalingRecommendationResponse>;
  proposalDraft(input: { scope?: SimulationProjectScope }): Promise<SimulationWorkerFleetScalingProposalDraftResponse>;
  evaluationHistory(input: {
    beforeObservedAt?: string;
    beforeObservationId?: string;
    limit?: number;
    scope?: SimulationProjectScope;
  }): Promise<SimulationWorkerFleetScalingEvaluationHistoryResponse>;
}

export function createSimulationWorkerFleetScalingService(options: {
  telemetry: Pick<SimulationWorkerTelemetryService, "observationHistory">;
  policy?: SimulationWorkerFleetScalingPolicy;
  now?: () => string;
}): SimulationWorkerFleetScalingService {
  const policy = normalizedPolicy(options.policy ?? DEFAULT_SIMULATION_WORKER_FLEET_SCALING_POLICY);
  const now = options.now ?? (() => new Date().toISOString());
  const windowSize = Math.max(
    policy.minimumObservations,
    policy.scaleOutConsecutiveObservations,
    policy.scaleInConsecutiveObservations
  );
  async function recommendation(input: { scope?: SimulationProjectScope }) {
    const generatedAt = now();
    const history = await options.telemetry.observationHistory({ limit: windowSize + 1, scope: input.scope });
    return fleetScalingRecommendation({
      generatedAt,
      observations: history.items,
      policy,
      projectId: history.projectId
    });
  }
  return {
    recommendation,
    async proposalDraft(input) {
      return fleetScalingProposalDraft(await recommendation(input));
    },
    async evaluationHistory(input) {
      const limit = boundedEvaluationLimit(input.limit);
      const history = await options.telemetry.observationHistory({
        ...(input.beforeObservedAt ? { beforeObservedAt: input.beforeObservedAt } : {}),
        ...(input.beforeObservationId ? { beforeObservationId: input.beforeObservationId } : {}),
        limit: limit + windowSize + 1,
        scope: input.scope
      });
      const candidates = history.items.slice(0, limit);
      const evaluations = candidates.map((candidate, index) => fleetScalingRecommendation({
        generatedAt: candidate.observedAt,
        observations: history.items.slice(index, index + windowSize + 1),
        policy,
        projectId: history.projectId
      }));
      const last = history.items.length > limit ? candidates[candidates.length - 1] : undefined;
      return {
        ok: true,
        kind: "simulation_worker_fleet_scaling_evaluation_history",
        schemaVersion: SIMULATION_WORKER_FLEET_SCALING_EVALUATION_HISTORY_SCHEMA_VERSION,
        generatedAt: now(),
        projectId: history.projectId,
        policy,
        items: evaluations,
        page: {
          limit,
          nextCursor: last ? { observedAt: last.observedAt, observationId: last.observationId } : null
        }
      };
    }
  };
}

export function fleetScalingProposalDraft(
  recommendation: SimulationWorkerFleetScalingRecommendationResponse
): SimulationWorkerFleetScalingProposalDraftResponse {
  const observedThrough = recommendation.evidence.observedThrough;
  const observedThroughMs = observedThrough ? Date.parse(observedThrough) : Number.NaN;
  const validUntilMs = observedThroughMs + recommendation.policy.maximumSampleAgeMs;
  const generatedAtMs = Date.parse(recommendation.generatedAt);
  const direction = recommendation.recommendation.direction;
  const actionable = direction === "scale_out" || direction === "scale_in";
  const blockers: SimulationWorkerFleetScalingProposalDraftResponse["blockers"] = [];
  if (!actionable) blockers.push("recommendation_not_actionable");
  if (!Number.isFinite(observedThroughMs)) blockers.push("evidence_window_missing");
  else if (!Number.isFinite(generatedAtMs) || generatedAtMs > validUntilMs) blockers.push("evidence_expired");
  const base = {
    ok: true as const,
    kind: "simulation_worker_fleet_scaling_proposal_draft" as const,
    schemaVersion: SIMULATION_WORKER_FLEET_SCALING_PROPOSAL_DRAFT_SCHEMA_VERSION,
    generatedAt: recommendation.generatedAt,
    projectId: recommendation.projectId,
    evaluation: recommendation.evaluation,
    eligible: blockers.length === 0,
    blockers,
    handoff: {
      mode: "governed_external_worker" as const,
      actionTypeVersion: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION,
      governedTaskId: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID,
      approvalRequired: true as const,
      providerBindingRequired: true as const,
      executionExposed: false as const
    }
  };
  if (blockers.length || !observedThrough || (direction !== "scale_out" && direction !== "scale_in")) return base;
  const validUntil = new Date(validUntilMs).toISOString();
  const intentId = simulationWorkerFleetCapacityIntentId({
    actionTypeId: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
    actionTypeVersion: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION,
    algorithmVersion: recommendation.evaluation.algorithmVersion,
    currentSlots: recommendation.recommendation.currentSlots,
    desiredSlots: recommendation.recommendation.desiredSlots,
    direction,
    evaluationId: recommendation.evaluation.evaluationId,
    evidenceDigest: recommendation.evaluation.evidenceDigest,
    policyDigest: recommendation.evaluation.policyDigest,
    projectId: recommendation.projectId,
    validUntil
  });
  return {
    ...base,
    eligible: true,
    proposal: {
      question: `Approve Simulation Worker Fleet capacity ${direction} from ${recommendation.recommendation.currentSlots} to ${recommendation.recommendation.desiredSlots} slots?`,
      actionTypeId: SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID,
      projectId: recommendation.projectId,
      resourceId: recommendation.projectId,
      resourceType: "simulation_worker_fleet",
      target: `SimulationWorkerFleet:${recommendation.projectId}`,
      rationale: `Evidence-backed capacity intent compiled from evaluation ${recommendation.evaluation.evaluationId}; execution remains delegated to an approved external provider worker.`,
      persist: true,
      parameters: {
        algorithmVersion: recommendation.evaluation.algorithmVersion,
        currentSlots: recommendation.recommendation.currentSlots,
        desiredSlots: recommendation.recommendation.desiredSlots,
        direction,
        evaluationId: recommendation.evaluation.evaluationId,
        evidenceDigest: recommendation.evaluation.evidenceDigest,
        intentId,
        policyDigest: recommendation.evaluation.policyDigest,
        validUntil
      }
    },
    handoff: {
      ...base.handoff,
      clientToken: intentId,
      validUntil
    }
  };
}

export function simulationWorkerFleetCapacityIntentId(input: {
  actionTypeId: typeof SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_ID;
  actionTypeVersion: typeof SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_ACTION_TYPE_VERSION;
  algorithmVersion: string;
  currentSlots: number;
  desiredSlots: number;
  direction: "scale_out" | "scale_in";
  evaluationId: string;
  evidenceDigest: string;
  policyDigest: string;
  projectId: string;
  validUntil: string;
}): string {
  return `simulation-worker-fleet-capacity-intent:${scalingDigest(input).slice("sha256:".length)}`;
}

export function fleetScalingRecommendation(input: {
  generatedAt: string;
  observations: SimulationWorkerFleetObservation[];
  policy?: SimulationWorkerFleetScalingPolicy;
  projectId: string;
}): SimulationWorkerFleetScalingRecommendationResponse {
  const policy = normalizedPolicy(input.policy ?? DEFAULT_SIMULATION_WORKER_FLEET_SCALING_POLICY);
  const generatedAtMs = Date.parse(input.generatedAt);
  if (!Number.isFinite(generatedAtMs)) throw new Error("simulation worker scaling generatedAt is invalid");
  validateObservations(input.observations, input.projectId);
  const analysisWindowSize = Math.max(policy.minimumObservations, policy.scaleOutConsecutiveObservations, policy.scaleInConsecutiveObservations);
  const observations = [...input.observations]
    .sort((left, right) => Date.parse(right.observedAt) - Date.parse(left.observedAt) || right.observationId.localeCompare(left.observationId))
    .slice(0, analysisWindowSize + 1);
  const latest = observations[0];
  const currentSlots = latest?.summary.capacity.declaredSlots ?? 0;
  const currentActiveLeases = latest?.summary.capacity.activeLeases ?? 0;
  const base = {
    ok: true as const,
    kind: "simulation_worker_fleet_scaling_recommendation" as const,
    schemaVersion: SIMULATION_WORKER_FLEET_SCALING_RECOMMENDATION_SCHEMA_VERSION,
    generatedAt: input.generatedAt,
    projectId: input.projectId,
    policy,
    evidence: evidence(observations.slice(0, analysisWindowSize), observations, currentActiveLeases)
  };

  if (observations.length < policy.minimumObservations) {
    return response(base, observations, "blocked", "insufficient_observations", currentSlots, currentSlots, observations.length);
  }
  if (!latest || Date.parse(latest.observedAt) - generatedAtMs > policy.maximumClockSkewMs) {
    return response(base, observations, "blocked", "future_observations", currentSlots, currentSlots, 0);
  }
  if (generatedAtMs - Date.parse(latest.observedAt) > policy.maximumSampleAgeMs) {
    return response(base, observations, "blocked", "stale_observations", currentSlots, currentSlots, 0);
  }
  const evaluationWindow = observations.slice(0, Math.max(
    policy.scaleOutConsecutiveObservations,
    policy.scaleInConsecutiveObservations
  ));
  if (evaluationWindow.some((sample) =>
    sample.summary.jobs.staleLeases > 0 || sample.summary.capacity.orphanedActiveLeases > 0
  )) {
    return response(base, observations, "blocked", "unsafe_lease_state", currentSlots, currentSlots, 0);
  }

  const capacityChangedAt = lastCapacityChangeAt(observations);
  if (capacityChangedAt && generatedAtMs - Date.parse(capacityChangedAt) < policy.cooldownMs) {
    return response(base, observations, "hold", "cooldown_active", currentSlots, currentSlots, 0, capacityChangedAt);
  }

  const scaleOutWindow = observations.slice(0, policy.scaleOutConsecutiveObservations);
  const shouldScaleOut = scaleOutWindow.length === policy.scaleOutConsecutiveObservations
    && scaleOutWindow.every((sample) => sample.summary.jobs.claimable > 0 && sample.summary.capacity.availableSlots === 0);
  if (shouldScaleOut) {
    const maxClaimable = Math.max(...scaleOutWindow.map((sample) => sample.summary.jobs.claimable));
    const step = Math.min(policy.maxScaleOutStep, Math.max(1, Math.ceil(maxClaimable / policy.targetQueuePerSlot)));
    const desiredSlots = Math.max(currentSlots, Math.min(policy.maxSlots, Math.max(policy.minSlots, currentSlots + step)));
    return desiredSlots === currentSlots
      ? response(base, observations, "hold", "policy_bounds_reached", currentSlots, currentSlots, scaleOutWindow.length)
      : response(base, observations, "scale_out", "stable_backlog_without_capacity", currentSlots, desiredSlots, scaleOutWindow.length);
  }

  const scaleInWindow = observations.slice(0, policy.scaleInConsecutiveObservations);
  const shouldScaleIn = scaleInWindow.length === policy.scaleInConsecutiveObservations
    && scaleInWindow.every((sample) =>
      sample.summary.jobs.claimable === 0
      && utilization(sample) <= policy.scaleInUtilizationPercent
    );
  if (shouldScaleIn) {
    const desiredSlots = Math.min(
      currentSlots,
      Math.max(policy.minSlots, currentActiveLeases, currentSlots - policy.maxScaleInStep)
    );
    return desiredSlots === currentSlots
      ? response(base, observations, "hold", "policy_bounds_reached", currentSlots, currentSlots, scaleInWindow.length)
      : response(base, observations, "scale_in", "stable_idle_capacity", currentSlots, desiredSlots, scaleInWindow.length);
  }
  return response(base, observations, "hold", "within_target_band", currentSlots, currentSlots, 0);
}

function response(
  base: Omit<SimulationWorkerFleetScalingRecommendationResponse, "recommendation" | "evaluation">,
  contextObservations: SimulationWorkerFleetObservation[],
  direction: SimulationWorkerFleetScalingRecommendationResponse["recommendation"]["direction"],
  reason: SimulationWorkerFleetScalingReason,
  currentSlots: number,
  desiredSlots: number,
  stableSampleCount: number,
  lastCapacityChangeAt?: string
): SimulationWorkerFleetScalingRecommendationResponse {
  if ((direction === "scale_out" && desiredSlots <= currentSlots)
    || (direction === "scale_in" && desiredSlots >= currentSlots)
    || desiredSlots < 0) {
    throw new Error("simulation worker scaling recommendation violates direction monotonicity");
  }
  const recommendation = {
    direction,
    reason,
    currentSlots,
    desiredSlots,
    delta: desiredSlots - currentSlots,
    approvalRequired: true as const,
    executionExposed: false as const
  };
  const policyDigest = scalingDigest(base.policy);
  const evidenceDigest = scalingDigest(contextObservations);
  const evaluationId = `simulation-worker-fleet-scaling-evaluation:${scalingDigest({
    algorithmVersion: SIMULATION_WORKER_FLEET_SCALING_ALGORITHM_VERSION,
    evaluatedAt: base.generatedAt,
    evidenceDigest,
    policyDigest,
    projectId: base.projectId,
    recommendation
  }).slice("sha256:".length)}`;
  return {
    ...base,
    evaluation: {
      evaluationId,
      algorithmVersion: SIMULATION_WORKER_FLEET_SCALING_ALGORITHM_VERSION,
      evaluatedAt: base.generatedAt,
      policyDigest,
      evidenceDigest,
      reproducible: true
    },
    evidence: {
      ...base.evidence,
      stableSampleCount,
      ...(lastCapacityChangeAt ? { lastCapacityChangeAt } : {})
    },
    recommendation
  };
}

function evidence(
  observations: SimulationWorkerFleetObservation[],
  contextObservations: SimulationWorkerFleetObservation[],
  currentActiveLeases: number
) {
  const currentWindow = observations;
  return {
    observationIds: currentWindow.map((sample) => sample.observationId),
    contextObservationIds: contextObservations.map((sample) => sample.observationId),
    ...(currentWindow.length ? { observedFrom: currentWindow[currentWindow.length - 1]!.observedAt, observedThrough: currentWindow[0]!.observedAt } : {}),
    sampleCount: currentWindow.length,
    contextSampleCount: contextObservations.length,
    stableSampleCount: 0,
    maxClaimableJobs: currentWindow.length ? Math.max(...currentWindow.map((sample) => sample.summary.jobs.claimable)) : 0,
    averageUtilizationPercent: currentWindow.length
      ? Math.round(currentWindow.reduce((sum, sample) => sum + utilization(sample), 0) * 100 / currentWindow.length) / 100
      : 0,
    currentActiveLeases
  };
}

function utilization(observation: SimulationWorkerFleetObservation): number {
  const capacity = observation.summary.capacity;
  return capacity.declaredSlots > 0 ? capacity.activeLeases / capacity.declaredSlots * 100 : 0;
}

function lastCapacityChangeAt(observations: SimulationWorkerFleetObservation[]): string | undefined {
  for (let index = 0; index < observations.length - 1; index += 1) {
    if (observations[index]!.summary.capacity.declaredSlots !== observations[index + 1]!.summary.capacity.declaredSlots) {
      return observations[index]!.observedAt;
    }
  }
  return undefined;
}

function normalizedPolicy(policy: SimulationWorkerFleetScalingPolicy): SimulationWorkerFleetScalingPolicy {
  if (policy.schemaVersion !== SIMULATION_WORKER_FLEET_SCALING_POLICY_SCHEMA_VERSION) throw new Error("simulation worker scaling policy version is unsupported");
  integer(policy.minSlots, 0, 100_000, "minSlots");
  integer(policy.maxSlots, policy.minSlots, 100_000, "maxSlots");
  integer(policy.minimumObservations, 1, 100, "minimumObservations");
  integer(policy.scaleOutConsecutiveObservations, policy.minimumObservations, 100, "scaleOutConsecutiveObservations");
  integer(policy.scaleInConsecutiveObservations, policy.minimumObservations, 100, "scaleInConsecutiveObservations");
  integer(policy.targetQueuePerSlot, 1, 100_000, "targetQueuePerSlot");
  integer(policy.scaleInUtilizationPercent, 0, 99, "scaleInUtilizationPercent");
  integer(policy.maxScaleOutStep, 1, 1_000, "maxScaleOutStep");
  integer(policy.maxScaleInStep, 1, 1_000, "maxScaleInStep");
  integer(policy.maximumSampleAgeMs, 10_000, 86_400_000, "maximumSampleAgeMs");
  integer(policy.maximumClockSkewMs, 0, 300_000, "maximumClockSkewMs");
  integer(policy.cooldownMs, 0, 86_400_000, "cooldownMs");
  return { ...policy };
}

function boundedEvaluationLimit(value: number | undefined): number {
  if (value === undefined) return 20;
  integer(value, 1, 100, "evaluation history limit");
  return value;
}

function validateObservations(observations: SimulationWorkerFleetObservation[], projectId: string): void {
  const identities = new Set<string>();
  for (const observation of observations) {
    if (observation.projectId !== projectId) {
      throw new Error("simulation worker scaling observation project mismatch");
    }
    if (!Number.isFinite(Date.parse(observation.observedAt))) {
      throw new Error("simulation worker scaling observation timestamp is invalid");
    }
    if (identities.has(observation.observationId)) {
      throw new Error("simulation worker scaling observation identity is duplicated");
    }
    identities.add(observation.observationId);
  }
}

function scalingDigest(value: unknown): string {
  return `sha256:${createHash("sha256").update(canonicalJson(value), "utf8").digest("hex")}`;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function integer(value: number, min: number, max: number, field: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`simulation worker scaling ${field} must be an integer between ${min} and ${max}`);
  }
}
