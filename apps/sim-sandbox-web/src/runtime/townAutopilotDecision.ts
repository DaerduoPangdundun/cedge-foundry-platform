import { calibratedPreviewScore, calibratedPreviewVerdict, type TownBranchCalibrationSummary } from "./townBranchCalibration";
import { previewTownRecommendation } from "./townRecommendationPreview";
import type { TownRunAutopilotControlState } from "./townRunStatus";
import type { TownDecisionSignal, TownRecommendation, TownRecommendationPreview, TownSimulationSnapshot } from "./townSimulationTypes";

export interface TownAutopilotDecision {
  readonly actionId?: string;
  readonly label: string;
  readonly reason: string;
  readonly score?: number;
  readonly signals: readonly TownDecisionSignal[];
  readonly state: "blocked" | "idle" | "ready" | "waiting";
  readonly verdict?: TownRecommendationPreview["verdict"];
}

export interface TownAutopilotExecutionPreview {
  readonly detail: string;
  readonly label: string;
  readonly tone: "blocked" | "ready" | "standby" | "waiting";
}

export interface TownAutopilotExecutionReadiness {
  readonly detail: string;
  readonly isExecutable: boolean;
  readonly label: string;
  readonly tone: "blocked" | "ready" | "waiting";
}

export interface TownAutopilotExecutionCommand {
  readonly actionId?: string;
  readonly detail: string;
  readonly isExecutable: boolean;
  readonly label: string;
}

export interface TownAutopilotExecutionPlan {
  readonly command: TownAutopilotExecutionCommand;
  readonly preview: TownAutopilotExecutionPreview;
  readonly readiness: TownAutopilotExecutionReadiness;
}

export interface TownAutopilotLayerTopologyGate {
  readonly detail: string;
  readonly nextAction?: {
    readonly detail: string;
    readonly label: string;
  };
  readonly openEdges: number;
  readonly tone: "blocked" | "ready" | "standby" | "waiting";
}

export interface TownAutopilotRecoverySummary {
  readonly detail: string;
  readonly label: string;
  readonly tone: "blocked" | "ready" | "waiting";
}

export interface TownAutopilotMaintenanceAction {
  readonly detail: string;
  readonly key: string;
  readonly label: string;
  readonly shouldExecute: boolean;
  readonly tone: "blocked" | "ready" | "standby";
}

export interface TownAutopilotOptions {
  readonly minScore?: number;
}

const DEFAULT_MIN_SCORE = 0.72;

export function chooseTownAutopilotDecision(
  snapshot: TownSimulationSnapshot,
  previews: Readonly<Record<string, TownRecommendationPreview>>,
  calibration: TownBranchCalibrationSummary,
  options: TownAutopilotOptions = {}
): TownAutopilotDecision {
  if (!snapshot.source.runId || snapshot.source.mode !== "api") {
    return {
      label: "Connect run",
      reason: "Autopilot waits for an API-backed simulation run.",
      signals: [{
        label: "State",
        tone: "warn",
        value: "No API run"
      }],
      state: "blocked"
    };
  }
  if (snapshot.source.authority === "client_projection") {
    return {
      label: "Confirm ledger",
      reason: "Autopilot waits for backend ledger authority before executing branches.",
      signals: [{
        label: "Ledger",
        tone: "warn",
        value: "Client projection"
      }],
      state: "blocked"
    };
  }
  if (snapshot.source.committedTicks === 0) {
    return {
      label: "Commit first tick",
      reason: "Autopilot waits for at least one committed backend ledger tick.",
      signals: [{
        label: "Ledger",
        tone: "warn",
        value: "0 committed ticks"
      }],
      state: "blocked"
    };
  }
  if (!snapshot.recommendations.length) {
    return {
      label: "No action",
      reason: "No recommendation branch is available for this tick.",
      signals: [{
        label: "State",
        tone: "neutral",
        value: "No branches"
      }],
      state: "idle"
    };
  }

  const minScore = options.minScore ?? DEFAULT_MIN_SCORE;
  const candidates = snapshot.recommendations
    .map((recommendation) => autopilotCandidate(snapshot, recommendation, previews[recommendation.id], calibration))
    .sort(compareCandidates);
  const best = candidates[0];

  if (!best) {
    return {
      label: "No action",
      reason: "No executable branch could be scored.",
      signals: [{
        label: "State",
        tone: "neutral",
        value: "No score"
      }],
      state: "idle"
    };
  }
  if (best.score < minScore) {
    return {
      actionId: best.recommendation.id,
      label: best.recommendation.title,
      reason: `Waiting for calibrated score ${Math.round(best.score * 100)} to reach ${Math.round(minScore * 100)}.`,
      score: best.score,
      signals: candidateSignals(best, minScore, calibration),
      state: "waiting",
      verdict: best.verdict
    };
  }

  return {
    actionId: best.recommendation.id,
    label: best.recommendation.title,
    reason: `Ready with calibrated ${best.verdict} score ${Math.round(best.score * 100)}.`,
    score: best.score,
    signals: candidateSignals(best, minScore, calibration),
    state: "ready",
    verdict: best.verdict
  };
}

export function townAutopilotExecutionPreview(
  decision: TownAutopilotDecision
): TownAutopilotExecutionPreview {
  if (decision.state === "ready") {
    return {
      detail: `${decision.label} / ${formatAutopilotScore(decision.score)} / ${decision.verdict ?? "unrated"}`,
      label: "Will execute",
      tone: "ready"
    };
  }
  if (decision.state === "waiting") {
    return {
      detail: `${decision.label} / ${formatAutopilotScore(decision.score)} / ${decision.reason}`,
      label: "Candidate waiting",
      tone: "waiting"
    };
  }
  if (decision.state === "blocked") {
    return {
      detail: decision.reason,
      label: "Cannot execute",
      tone: "blocked"
    };
  }
  return {
    detail: decision.reason,
    label: "No execution",
    tone: "standby"
  };
}

export function townAutopilotExecutionReadiness(input: {
  readonly auditQueueOpenItems?: number;
  readonly controlState: Pick<TownRunAutopilotControlState, "detail" | "isDisabled">;
  readonly decision: TownAutopilotDecision;
  readonly layerTopology?: TownAutopilotLayerTopologyGate;
}): TownAutopilotExecutionReadiness {
  if (input.controlState.isDisabled) {
    return {
      detail: input.controlState.detail,
      isExecutable: false,
      label: "Execution blocked",
      tone: "blocked"
    };
  }
  if (input.auditQueueOpenItems && input.auditQueueOpenItems > 0) {
    return {
      detail: `${input.auditQueueOpenItems} audit queue item${input.auditQueueOpenItems === 1 ? "" : "s"} must be cleared before automated execution.`,
      isExecutable: false,
      label: "Execution blocked",
      tone: "blocked"
    };
  }
  if (input.layerTopology && input.layerTopology.tone !== "ready") {
    return {
      detail: layerTopologyGateDetail(input.layerTopology),
      isExecutable: false,
      label: input.layerTopology.tone === "blocked" ? "Execution blocked" : "Execution waiting",
      tone: input.layerTopology.tone === "blocked" ? "blocked" : "waiting"
    };
  }
  if (input.decision.state !== "ready" || !input.decision.actionId) {
    return {
      detail: input.decision.reason,
      isExecutable: false,
      label: "Execution waiting",
      tone: "waiting"
    };
  }
  return {
    detail: `${input.decision.label} is ready for automated execution.`,
    isExecutable: true,
    label: "Execution ready",
    tone: "ready"
  };
}

export function buildTownAutopilotExecutionPlan(input: {
  readonly auditQueueOpenItems?: number;
  readonly controlState: Pick<TownRunAutopilotControlState, "detail" | "isDisabled">;
  readonly decision: TownAutopilotDecision;
  readonly layerTopology?: TownAutopilotLayerTopologyGate;
}): TownAutopilotExecutionPlan {
  const readiness = townAutopilotExecutionReadiness(input);
  return {
    command: townAutopilotExecutionCommand(input.decision, readiness),
    preview: townAutopilotExecutionPreview(input.decision),
    readiness
  };
}

export function townAutopilotExecutionCommand(
  decision: TownAutopilotDecision,
  readiness: TownAutopilotExecutionReadiness
): TownAutopilotExecutionCommand {
  if (!readiness.isExecutable || !decision.actionId) {
    return {
      detail: readiness.detail,
      isExecutable: false,
      label: "No executable command"
    };
  }
  return {
    actionId: decision.actionId,
    detail: readiness.detail,
    isExecutable: true,
    label: decision.label
  };
}

export function townAutopilotRecoverySummary(input: {
  readonly queueActionResult?: { readonly isQueueClear: boolean };
  readonly readiness: TownAutopilotExecutionReadiness;
  readonly traceActionResult?: {
    readonly detail: string;
    readonly label: string;
    readonly tone: "empty" | "ready" | "watch";
  };
}): TownAutopilotRecoverySummary {
  if (input.traceActionResult) {
    if (input.traceActionResult.tone === "ready") {
      return {
        detail: input.traceActionResult.detail,
        label: "Trace maintenance recovered",
        tone: "ready"
      };
    }
    return {
      detail: input.traceActionResult.detail,
      label: input.traceActionResult.tone === "empty" ? "Trace maintenance blocked" : "Trace maintenance pending",
      tone: input.traceActionResult.tone === "empty" ? "blocked" : "waiting"
    };
  }
  if (!input.queueActionResult?.isQueueClear) {
    return {
      detail: "Audit queue is still driving the next automation recovery step.",
      label: "Recovery pending",
      tone: "waiting"
    };
  }
  if (input.readiness.isExecutable) {
    return {
      detail: input.readiness.detail,
      label: "Automation recovered",
      tone: "ready"
    };
  }
  return {
    detail: input.readiness.detail,
    label: input.readiness.tone === "blocked" ? "Recovery blocked" : "Recovery waiting",
    tone: input.readiness.tone
  };
}

export function townAutopilotMaintenanceAction(input: {
  readonly completedKey?: string | null;
  readonly historyIds: readonly string[];
  readonly isAutopilotEnabled: boolean;
  readonly runId?: string;
  readonly schedulerIntent: {
    readonly detail: string;
    readonly isExecutable: boolean;
    readonly kind: string;
    readonly label: string;
  };
  readonly tick: number;
}): TownAutopilotMaintenanceAction {
  const key = `${input.runId ?? "draft"}:${input.tick}:complete_trace:${input.historyIds.join(",")}`;
  if (!input.isAutopilotEnabled) {
    return {
      detail: "Autopilot is off; trace maintenance waits for manual action.",
      key,
      label: "Maintenance standby",
      shouldExecute: false,
      tone: "standby"
    };
  }
  if (input.schedulerIntent.kind !== "complete_trace") {
    return {
      detail: `Scheduler is focused on ${input.schedulerIntent.kind}.`,
      key,
      label: "Maintenance standby",
      shouldExecute: false,
      tone: "standby"
    };
  }
  if (!input.schedulerIntent.isExecutable || !input.historyIds.length) {
    return {
      detail: input.schedulerIntent.detail,
      key,
      label: "Maintenance blocked",
      shouldExecute: false,
      tone: "blocked"
    };
  }
  if (input.completedKey === key) {
    return {
      detail: "Trace maintenance already ran for this batch.",
      key,
      label: "Maintenance standby",
      shouldExecute: false,
      tone: "standby"
    };
  }
  return {
    detail: input.schedulerIntent.detail,
    key,
    label: input.schedulerIntent.label,
    shouldExecute: true,
    tone: "ready"
  };
}

export function townAutopilotMaintenanceSignal(
  action: Pick<TownAutopilotMaintenanceAction, "label" | "shouldExecute" | "tone">
): TownDecisionSignal {
  return {
    label: "Maintenance",
    tone: action.tone === "ready" ? "good" : action.tone === "blocked" ? "warn" : "neutral",
    value: `${action.shouldExecute ? "execute" : "hold"}:${action.label}`
  };
}

interface TownAutopilotCandidate {
  readonly recommendation: TownRecommendation;
  readonly residentStateBonus: number;
  readonly score: number;
  readonly serviceQueueBonus: number;
  readonly source: TownRecommendationPreview["source"];
  readonly verdict: TownRecommendationPreview["verdict"];
}

function autopilotCandidate(
  snapshot: TownSimulationSnapshot,
  recommendation: TownRecommendation,
  preview: TownRecommendationPreview | undefined,
  calibration: TownBranchCalibrationSummary
): TownAutopilotCandidate {
  const effectivePreview = preview ?? previewTownRecommendation(snapshot, recommendation);
  const serviceQueueBonus = serviceQueuePriorityBonus(snapshot, recommendation);
  const residentStateBonus = residentStatePriorityBonus(snapshot, recommendation);
  const score = clampScore(calibratedPreviewScore(effectivePreview, calibration) + serviceQueueBonus + residentStateBonus);
  return {
    recommendation,
    residentStateBonus,
    score,
    serviceQueueBonus,
    source: effectivePreview.source ?? "local",
    verdict: score >= 0.72 ? "strong" : calibratedPreviewVerdict(effectivePreview, calibration)
  };
}

function compareCandidates(left: TownAutopilotCandidate, right: TownAutopilotCandidate): number {
  const scoreDelta = right.score - left.score;
  if (Math.abs(scoreDelta) > 0.001) return scoreDelta;
  return sourceWeight(right.source) - sourceWeight(left.source);
}

function sourceWeight(source: TownRecommendationPreview["source"]): number {
  if (source === "dry_run") return 2;
  if (source === "backend_evidence") return 1;
  return 0;
}

function serviceQueuePriorityBonus(
  snapshot: TownSimulationSnapshot,
  recommendation: TownRecommendation
): number {
  if (recommendation.actionTypeId !== "town.policy.adjust_services") return 0;
  const targetsFacility = Array.isArray(recommendation.parameters.facilityIds) || recommendation.parameters.focus === "service_capacity_queue";
  if (!targetsFacility) return 0;
  const outcome = snapshot.residentServiceOutcome;
  if (!outcome || outcome.state === "idle" || outcome.state === "served") return 0;
  const waitPressure = outcome.waitingCount / Math.max(1, outcome.capacity);
  const stateBonus = outcome.state === "overloaded" ? 0.04 : 0.025;
  return Math.min(0.06, stateBonus + Math.min(0.02, waitPressure * 0.012));
}

function residentStatePriorityBonus(
  snapshot: TownSimulationSnapshot,
  recommendation: TownRecommendation
): number {
  if (recommendation.actionTypeId !== "town.policy.resident_relief") return 0;
  const stateView = snapshot.residentStateView;
  if (!stateView || stateView.attentionState === "stable") return 0;
  const riskPressure = stateView.riskCount / Math.max(1, stateView.totalResidents);
  const watchPressure = stateView.watchCount / Math.max(1, stateView.totalResidents);
  const stateBonus = stateView.attentionState === "risk" ? 0.04 : 0.02;
  return Math.min(0.06, stateBonus + Math.min(0.02, riskPressure * 0.018 + watchPressure * 0.008));
}

function layerTopologyGateDetail(topology: TownAutopilotLayerTopologyGate): string {
  if (topology.nextAction) {
    return `${topology.nextAction.label}: ${topology.nextAction.detail}`;
  }
  return `Layer contract requires all 3 edges live before automated execution. ${topology.detail}`;
}

function formatAutopilotScore(score: number | undefined): string {
  return typeof score === "number" ? `score ${Math.round(score * 100)}` : "unscored";
}

function candidateSignals(
  candidate: TownAutopilotCandidate,
  minScore: number,
  calibration: TownBranchCalibrationSummary
): readonly TownDecisionSignal[] {
  return [
    {
      label: "Score",
      tone: candidate.score >= minScore ? "good" : "warn",
      value: `${Math.round(candidate.score * 100)} / ${Math.round(minScore * 100)}`
    },
    ...(candidate.serviceQueueBonus > 0 ? [{
      label: "Service queue",
      tone: "good" as const,
      value: `+${Math.round(candidate.serviceQueueBonus * 100)} priority`
    }] : []),
    ...(candidate.residentStateBonus > 0 ? [{
      label: "Resident state",
      tone: "good" as const,
      value: `+${Math.round(candidate.residentStateBonus * 100)} priority`
    }] : []),
    {
      label: "Evidence",
      tone: candidate.source === "dry_run" || candidate.source === "backend_evidence" ? "good" : "neutral",
      value: candidate.source === "dry_run" ? "Dry run" : candidate.source === "backend_evidence" ? "Backend evidence" : "Local"
    },
    {
      label: "Verdict",
      tone: candidate.verdict === "strong" ? "good" : candidate.verdict === "weak" ? "warn" : "neutral",
      value: candidate.verdict
    },
    {
      label: "Calibration",
      tone: calibration.verdict === "drifting" ? "warn" : calibration.verdict === "calibrated" ? "good" : "neutral",
      value: `${calibration.bias} / ${calibration.sampleCount}`
    }
  ];
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(1, Math.round(value * 1000) / 1000));
}
