import type {
  MaritimeBerthCandidate,
  MaritimePortCallDecisionScenario,
  MaritimeTideWindow
} from "./maritime_port_call_input.js";

export type MaritimeDecisionStrategy =
  | "keep_plan_and_wait"
  | "switch_compatible_berth"
  | "wait_next_tide_window"
  | "reorder_port_calls";

export interface MaritimeConstraintFailure {
  readonly code: string;
  readonly message: string;
  readonly constraintKind: "safety" | "regulatory" | "resource" | "governance";
  readonly evidenceRefs: readonly string[];
}

export interface MaritimeDecisionMetrics {
  readonly predictedWaitMinutes: number;
  readonly predictedWaitMinutesP90: number;
  readonly totalDelayMinutes: number;
  readonly estimatedDelayCostSgd: number;
  readonly estimatedFuelTonnes: number;
  readonly estimatedCo2eTonnes: number;
  readonly resourceConflictCount: number;
  readonly downstreamCallsImpacted: number;
  readonly safetyMarginScore: number;
  readonly dataConfidenceScore: number;
}

export interface MaritimeDecisionOptionResult {
  readonly optionId: string;
  readonly label: string;
  readonly strategy: MaritimeDecisionStrategy;
  readonly berthId: string;
  readonly entryMinute: number;
  readonly feasible: boolean;
  readonly infeasibleReasons: readonly MaritimeConstraintFailure[];
  readonly metrics: MaritimeDecisionMetrics;
  readonly pareto: boolean;
  readonly assumptions: readonly string[];
}

interface CandidatePlan {
  readonly optionId: string;
  readonly label: string;
  readonly strategy: MaritimeDecisionStrategy;
  readonly berth: MaritimeBerthCandidate;
  readonly entryMinute: number;
  readonly downstreamImpactMultiplier: number;
  readonly resourceConflictReduction: number;
  readonly assumptions: readonly string[];
}

export function solveMaritimePortCallDecision(
  scenario: MaritimePortCallDecisionScenario
): readonly MaritimeDecisionOptionResult[] {
  const evaluated = candidatePlans(scenario).map((candidate) => evaluateCandidate(scenario, candidate));
  const feasible = evaluated.filter((candidate) => candidate.feasible);
  const frontierIds = new Set(feasible
    .filter((candidate) => !feasible.some((other) => other.optionId !== candidate.optionId && dominates(other.metrics, candidate.metrics)))
    .map((candidate) => candidate.optionId));
  return evaluated.map((candidate) => ({
    ...candidate,
    pareto: frontierIds.has(candidate.optionId)
  }));
}

function candidatePlans(scenario: MaritimePortCallDecisionScenario): CandidatePlan[] {
  const planned = berthById(scenario, scenario.berthPlan.plannedBerthId);
  const alternative = [...scenario.berthPlan.candidates]
    .filter((candidate) => candidate.berthId !== planned.berthId && candidate.compatible)
    .sort((left, right) => left.availableInMinutes - right.availableInMinutes || left.berthId.localeCompare(right.berthId))[0] ?? planned;
  const nextTide = [...scenario.tideWindows]
    .sort((left, right) => left.startMinute - right.startMinute)[0];
  const documentReady = scenario.documents.missingEvidenceIds.length
    ? scenario.documents.resolutionMinutes ?? Number.POSITIVE_INFINITY
    : 0;
  const servicesReady = Math.max(scenario.services.pilotAvailableInMinutes, scenario.services.tugAvailableInMinutes);
  const baseReady = Math.max(scenario.queue.anchorageWaitMinutes, documentReady, servicesReady, scenario.weather.safeAfterMinutes);

  return [
    {
      optionId: "A",
      label: "Keep plan and wait",
      strategy: "keep_plan_and_wait",
      berth: planned,
      entryMinute: Math.max(baseReady, scenario.berthPlan.releaseDelayMinutes, planned.availableInMinutes),
      downstreamImpactMultiplier: 1,
      resourceConflictReduction: 0,
      assumptions: ["retain planned berth and service sequence"]
    },
    {
      optionId: "B",
      label: "Switch compatible berth",
      strategy: "switch_compatible_berth",
      berth: alternative,
      entryMinute: Math.max(
        baseReady,
        alternative.availableInMinutes,
        scenario.services.rescheduleMinutes,
        alternative.serviceRescheduleMinutes ?? 0
      ),
      downstreamImpactMultiplier: 0.72,
      resourceConflictReduction: 1,
      assumptions: [`reassign to compatible berth ${alternative.berthId}`]
    },
    {
      optionId: "C",
      label: "Wait for next tide window",
      strategy: "wait_next_tide_window",
      berth: planned,
      entryMinute: Math.max(baseReady, nextTide?.startMinute ?? Number.POSITIVE_INFINITY),
      downstreamImpactMultiplier: 0.88,
      resourceConflictReduction: 0,
      assumptions: [nextTide ? `target tide window ${nextTide.windowId}` : "no tide window supplied"]
    },
    {
      optionId: "D",
      label: "Reorder affected port calls",
      strategy: "reorder_port_calls",
      berth: planned,
      entryMinute: Math.max(
        baseReady,
        scenario.queue.reorderable
          ? Math.ceil(scenario.berthPlan.releaseDelayMinutes * 0.55) + 30
          : scenario.berthPlan.releaseDelayMinutes
      ),
      downstreamImpactMultiplier: scenario.queue.reorderable ? 0.48 : 1.2,
      resourceConflictReduction: scenario.queue.reorderable ? 1 : 0,
      assumptions: [scenario.queue.reorderable ? "queue authority permits scenario-only resequencing" : "queue is not reorderable"]
    }
  ];
}

function evaluateCandidate(
  scenario: MaritimePortCallDecisionScenario,
  candidate: CandidatePlan
): MaritimeDecisionOptionResult {
  const reasons = constraintFailures(scenario, candidate);
  const entryMinute = finiteOrFallback(candidate.entryMinute, 24 * 60);
  const uncertainty = round(0.12 + (1 - scenario.governance.dataConfidenceScore) * 0.45);
  const predictedWaitMinutesP90 = Math.ceil(entryMinute * (1 + uncertainty));
  const downstreamCallsImpacted = Math.ceil(
    scenario.queue.downstreamPortCallIds.length * candidate.downstreamImpactMultiplier
  );
  const fuel = round((entryMinute / 60) * scenario.economics.fuelTonnesPerHourWaiting);
  const tide = containingTideWindow(scenario.tideWindows, entryMinute, scenario.vesselAssumptions.draughtMeters);
  const berthDraughtMargin = candidate.berth.maxDraughtMeters - scenario.vesselAssumptions.draughtMeters;
  const tideMargin = tide?.safetyMarginMeters ?? 0;
  const safetyMarginScore = round(clamp((berthDraughtMargin + tideMargin) / 3, 0, 1));
  const resourceConflictCount = Math.max(0, scenario.services.conflictCount - candidate.resourceConflictReduction);
  const metrics: MaritimeDecisionMetrics = {
    predictedWaitMinutes: entryMinute,
    predictedWaitMinutesP90,
    totalDelayMinutes: predictedWaitMinutesP90 + downstreamCallsImpacted * 25,
    estimatedDelayCostSgd: round((predictedWaitMinutesP90 / 60) * scenario.economics.delayCostSgdPerHour),
    estimatedFuelTonnes: fuel,
    estimatedCo2eTonnes: round(fuel * scenario.economics.co2eTonnesPerFuelTonne),
    resourceConflictCount,
    downstreamCallsImpacted,
    safetyMarginScore,
    dataConfidenceScore: scenario.governance.dataConfidenceScore
  };
  return {
    optionId: candidate.optionId,
    label: candidate.label,
    strategy: candidate.strategy,
    berthId: candidate.berth.berthId,
    entryMinute,
    feasible: reasons.length === 0,
    infeasibleReasons: reasons,
    metrics,
    pareto: false,
    assumptions: candidate.assumptions
  };
}

function constraintFailures(
  scenario: MaritimePortCallDecisionScenario,
  candidate: CandidatePlan
): MaritimeConstraintFailure[] {
  const reasons: MaritimeConstraintFailure[] = [];
  const evidence = Object.keys(scenario.governance.snapshotObjectVersions).sort();
  if (!scenario.governance.licensedUseAllowed) {
    reasons.push(failure("licensed_use_not_allowed", "input license does not permit this simulation use", "governance", evidence));
  }
  if (scenario.governance.dataConfidenceScore < scenario.governance.minDataConfidenceScore) {
    reasons.push(failure("data_confidence_below_threshold", "input confidence is below the governed minimum", "governance", evidence));
  }
  if (!candidate.berth.compatible) {
    reasons.push(failure("berth_incompatible", `berth ${candidate.berth.berthId} is not operationally compatible`, "safety", [candidate.berth.berthId]));
  }
  if (scenario.vesselAssumptions.draughtMeters > candidate.berth.maxDraughtMeters) {
    reasons.push(failure("berth_draught_exceeded", "vessel draught exceeds berth limit", "safety", [candidate.berth.berthId]));
  }
  if (scenario.vesselAssumptions.vesselLengthMeters > candidate.berth.maxVesselLengthMeters) {
    reasons.push(failure("berth_length_exceeded", "vessel length exceeds berth limit", "safety", [candidate.berth.berthId]));
  }
  if (!Number.isFinite(candidate.entryMinute)) {
    reasons.push(failure("entry_time_unresolved", "a finite entry time cannot be established", "resource", evidence));
  }
  if (candidate.entryMinute < scenario.weather.safeAfterMinutes) {
    reasons.push(failure("weather_window_unsafe", "candidate enters before the governed weather-safe time", "safety", ["scenario:weather"]));
  }
  if (!containingTideWindow(scenario.tideWindows, candidate.entryMinute, scenario.vesselAssumptions.draughtMeters)) {
    reasons.push(failure("tide_window_unavailable", "candidate entry is outside a draught-compatible tide window", "safety", ["scenario:tide-windows"]));
  }
  if (scenario.documents.missingEvidenceIds.length) {
    if (scenario.documents.resolutionMinutes === undefined || candidate.entryMinute < scenario.documents.resolutionMinutes) {
      reasons.push(failure(
        "mandatory_evidence_missing",
        "mandatory port-call evidence is not resolved before entry",
        "regulatory",
        scenario.documents.missingEvidenceIds
      ));
    }
  }
  if (candidate.entryMinute < scenario.services.pilotAvailableInMinutes) {
    reasons.push(failure("pilot_unavailable", "pilotage is unavailable at candidate entry", "resource", ["scenario:pilotage"]));
  }
  if (candidate.entryMinute < scenario.services.tugAvailableInMinutes) {
    reasons.push(failure("tug_unavailable", "tug service is unavailable at candidate entry", "resource", ["scenario:tug"]));
  }
  if (candidate.strategy === "reorder_port_calls" && !scenario.queue.reorderable) {
    reasons.push(failure("queue_reorder_not_permitted", "the affected queue cannot be reordered", "governance", ["scenario:queue"]));
  }
  return reasons;
}

function containingTideWindow(
  windows: readonly MaritimeTideWindow[],
  minute: number,
  draughtMeters: number
): MaritimeTideWindow | undefined {
  return windows.find((window) => (
    minute >= window.startMinute
    && minute <= window.endMinute
    && draughtMeters <= window.maxDraughtMeters
  ));
}

function berthById(scenario: MaritimePortCallDecisionScenario, berthId: string): MaritimeBerthCandidate {
  return scenario.berthPlan.candidates.find((candidate) => candidate.berthId === berthId)
    ?? scenario.berthPlan.candidates[0]!;
}

function dominates(left: MaritimeDecisionMetrics, right: MaritimeDecisionMetrics): boolean {
  const leftMin = minimizeVector(left);
  const rightMin = minimizeVector(right);
  const noWorse = leftMin.every((value, index) => value <= rightMin[index]!);
  const strictlyBetter = leftMin.some((value, index) => value < rightMin[index]!);
  return noWorse && strictlyBetter;
}

function minimizeVector(metrics: MaritimeDecisionMetrics): readonly number[] {
  return [
    metrics.predictedWaitMinutes,
    metrics.totalDelayMinutes,
    metrics.estimatedDelayCostSgd,
    metrics.estimatedFuelTonnes,
    metrics.estimatedCo2eTonnes,
    metrics.resourceConflictCount,
    metrics.downstreamCallsImpacted,
    -metrics.safetyMarginScore,
    -metrics.dataConfidenceScore
  ];
}

function failure(
  code: string,
  message: string,
  constraintKind: MaritimeConstraintFailure["constraintKind"],
  evidenceRefs: readonly string[]
): MaritimeConstraintFailure {
  return { code, message, constraintKind, evidenceRefs: [...evidenceRefs] };
}

function finiteOrFallback(value: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.ceil(value)) : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
