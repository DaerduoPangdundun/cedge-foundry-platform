import { recommendedTownManualActionIdForNextAction, type TownManualActionId } from "./townManualAction";
import type { TownPolicyAffordabilitySummary } from "./townPolicyAffordability";
import type { TownPolicyLifecycleSummary } from "./townPolicyLifecycle";
import type { TownResidentBehaviorCoverageSummary } from "./townResidentBehaviorCoverage";
import type { TownResidentPolicyEffectsBackendSummary, TownResidentSelectionBackendSummary, TownResidentServiceOutcomeBackendSummary, TownResidentStateViewBackendSummary, TownRunHealth, TownSimulationSource } from "./townSimulationTypes";
import type { SimulationTownSnapshotReadiness } from "#shared/simulation";

export type TownRunStatusState =
  | "advancing"
  | "bootstrapping"
  | "draft"
  | "error"
  | "guarded"
  | "needs_bootstrap"
  | "ready";
export type TownRunStatusActionIntent = "advance" | "bootstrap" | "compare" | "complete_trace" | "manual_action" | "review" | "wait";

export interface TownRunStatus {
  readonly actionIntent: TownRunStatusActionIntent;
  readonly actionLabel: string;
  readonly detail: string;
  readonly isActionable: boolean;
  readonly state: TownRunStatusState;
  readonly title: string;
  readonly tone: "active" | "blocked" | "draft" | "ready" | "warn";
}

export type TownRunReadinessCheckId = "backend" | "connection" | "evidence" | "facilities" | "guard" | "layers" | "ledger" | "maintenance" | "options" | "policies" | "residents" | "services" | "trace" | "workers";
export type TownRunReadinessSeverity = "block" | "pass" | "watch";

export interface TownRunReadinessCheck {
  readonly actionDetail?: string;
  readonly actionLabel?: string;
  readonly detail: string;
  readonly id: TownRunReadinessCheckId;
  readonly label: string;
  readonly severity: TownRunReadinessSeverity;
}

export interface TownRunReadinessSummary {
  readonly blockedChecks: number;
  readonly label: string;
  readonly passedChecks: number;
  readonly tone: "blocked" | "ready" | "watch";
  readonly totalChecks: number;
  readonly watchChecks: number;
}

export interface TownRunNextAction {
  readonly checkId: TownRunReadinessCheckId;
  readonly detail: string;
  readonly intent: TownRunStatusActionIntent;
  readonly label: string;
  readonly manualActionId?: TownManualActionId;
  readonly priority: number;
  readonly severity: Exclude<TownRunReadinessSeverity, "pass">;
}

export interface TownRunNextActionAvailability extends TownRunNextAction {
  readonly disabledReason?: string;
  readonly isEnabled: boolean;
}

export interface TownRunNextActionAvailabilitySummary {
  readonly blockedActions: number;
  readonly label: string;
  readonly readyActions: number;
  readonly tone: "blocked" | "empty" | "ready";
  readonly totalActions: number;
}

export interface TownRunPresentedNextAction extends TownRunNextActionAvailability {
  readonly isPrimary: boolean;
}

export interface TownRunPrimaryActionHint {
  readonly detail: string;
  readonly label: string;
  readonly tone: "blocked" | "ready" | "standby";
}

export interface TownRunAutomationGate {
  readonly detail: string;
  readonly isOpen: boolean;
  readonly label: string;
  readonly tone: "blocked" | "ready" | "standby";
}

export interface TownRunAutopilotControlState {
  readonly detail: string;
  readonly isDisabled: boolean;
  readonly label: string;
  readonly tone: "blocked" | "off" | "on";
}

export interface TownRunControlPlan {
  readonly automationGate: TownRunAutomationGate;
  readonly nextActionSummary: TownRunNextActionAvailabilitySummary;
  readonly nextActions: readonly TownRunPresentedNextAction[];
  readonly primaryAction?: TownRunNextActionAvailability;
  readonly primaryActionHint: TownRunPrimaryActionHint;
  readonly readinessChecks: readonly TownRunReadinessCheck[];
  readonly readinessSummary: TownRunReadinessSummary;
  readonly status: TownRunStatus;
}

export interface TownBackendCapabilities {
  readonly persistence?: "external" | "memory" | "postgres";
  readonly ruleEngine?: "inline" | "none" | "worker";
  readonly snapshotMaterializer?: "manual" | "none" | "object_set";
}

export interface TownRunStatusInput {
  readonly auditQueueDetail?: string;
  readonly auditQueueOpenItems?: number;
  readonly branchCount: number;
  readonly connection: {
    readonly detail?: string;
    readonly label: string;
    readonly mode: "api" | "draft" | "error";
    readonly runId?: string;
  };
  readonly backendRecommendationCount?: number;
  readonly guardState: "clear" | "hold";
  readonly guardNextAction?: string;
  readonly guardReason?: string;
  readonly facilityBottleneck?: {
    readonly bottleneckCount: number;
    readonly label: string;
    readonly shortageResources: readonly string[];
    readonly state: "clear" | "critical" | "watch";
    readonly totalLoadLoss: number;
  };
  readonly backendCapabilities?: TownBackendCapabilities;
  readonly backendTownReadiness?: SimulationTownSnapshotReadiness;
  readonly isAdvancing: boolean;
  readonly isBootstrapping: boolean;
  readonly layerTopology?: {
    readonly detail: string;
    readonly nextAction?: {
      readonly detail: string;
      readonly label: string;
    };
    readonly openEdges: number;
    readonly tone: "blocked" | "ready" | "standby" | "waiting";
  };
  readonly policyAffordability?: TownPolicyAffordabilitySummary;
  readonly policyLifecycle?: TownPolicyLifecycleSummary;
  readonly recommendationCount: number;
  readonly runHealth?: TownRunHealth;
  readonly workerEvidence?: {
    readonly jobCount: number;
    readonly latestJobStatus?: string;
    readonly resultCount?: number;
    readonly tickIndex?: number;
  };
  readonly residentBehaviorCoverage?: TownResidentBehaviorCoverageSummary;
  readonly residentPolicyEffects?: TownResidentPolicyEffectsBackendSummary;
  readonly residentSelection?: TownResidentSelectionBackendSummary;
  readonly residentServiceOutcome?: TownResidentServiceOutcomeBackendSummary;
  readonly residentStateView?: TownResidentStateViewBackendSummary;
  readonly residentCareEffectiveness?: {
    readonly affectedTargets: number;
    readonly improvedTargets: number;
    readonly label: string;
    readonly serviceNeedDelta: number;
    readonly state: "empty" | "effective" | "mixed" | "worsening";
    readonly stressDelta: number;
    readonly worsenedTargets: number;
  };
  readonly residentCareQueue?: {
    readonly criticalCount: number;
    readonly queueState: "clear" | "watch" | "critical";
    readonly topItems: readonly {
      readonly label: string;
      readonly pressureScore: number;
      readonly reason: string;
    }[];
    readonly watchCount: number;
  };
  readonly source: Pick<TownSimulationSource, "authority" | "committedTicks" | "detail" | "mode" | "runId">;
  readonly traceCoverage?: {
    readonly detail: string;
    readonly label: string;
    readonly tone: "empty" | "ready" | "watch";
  };
  readonly traceMaintenanceCoverage?: {
    readonly detail: string;
    readonly label: string;
    readonly tone: "empty" | "ready" | "watch";
    readonly totalTraceRuns: number;
  };
  readonly traceCompletionBatch?: {
    readonly completableRuns: number;
    readonly detail: string;
    readonly label: string;
    readonly tone: "empty" | "ready" | "watch";
  };
}

export interface TownRunStatusInputBuildInput extends Omit<TownRunStatusInput, "auditQueueDetail" | "auditQueueOpenItems" | "guardNextAction" | "guardReason" | "guardState" | "recommendationCount"> {
  readonly auditQueue: {
    readonly detail?: string;
    readonly openItems?: number;
  };
  readonly recommendationCount: number;
  readonly timelineGuard: {
    readonly reason?: string;
    readonly state: TownRunStatusInput["guardState"];
  };
  readonly timelineSummary: {
    readonly nextAction?: string;
  };
}

export function buildTownRunStatusInput(input: TownRunStatusInputBuildInput): TownRunStatusInput {
  const { auditQueue, timelineGuard, timelineSummary, ...rest } = input;
  return {
    ...rest,
    auditQueueDetail: auditQueue.detail,
    auditQueueOpenItems: auditQueue.openItems,
    guardNextAction: timelineSummary.nextAction,
    guardReason: timelineGuard.reason,
    guardState: timelineGuard.state,
    recommendationCount: input.recommendationCount
  };
}

export function townRunStatus(input: TownRunStatusInput): TownRunStatus {
  if (input.isBootstrapping) {
    return {
      actionIntent: "wait",
      actionLabel: "Wait",
      detail: "Creating a simulation ledger before town actions can be replayed.",
      isActionable: false,
      state: "bootstrapping",
      title: "Bootstrapping run",
      tone: "active"
    };
  }

  if (input.isAdvancing) {
    return {
      actionIntent: "wait",
      actionLabel: "Wait",
      detail: "Advancing the current run and refreshing ledger-backed state.",
      isActionable: false,
      state: "advancing",
      title: "Advancing tick",
      tone: "active"
    };
  }

  const runId = input.connection.runId ?? input.source.runId;
  if (!runId) {
    return {
      actionIntent: "bootstrap",
      actionLabel: "Bootstrap",
      detail: "No run id is attached yet; start a town run to leave the local draft.",
      isActionable: true,
      state: "needs_bootstrap",
      title: "Draft only",
      tone: "draft"
    };
  }

  if (input.connection.mode === "error" || input.source.mode === "error") {
    return {
      actionIntent: "bootstrap",
      actionLabel: "Retry bootstrap",
      detail: input.connection.detail ?? input.source.detail ?? "Simulation API is not reachable.",
      isActionable: true,
      state: "error",
      title: "Fallback active",
      tone: "warn"
    };
  }

  if (input.guardState === "hold") {
    return {
      actionIntent: input.branchCount > 0 ? "review" : "advance",
      actionLabel: input.branchCount > 0 ? "Review SOP" : "Run branch",
      detail: guardHoldDetail(input),
      isActionable: true,
      state: "guarded",
      title: "Guard hold",
      tone: "blocked"
    };
  }

  if (input.connection.mode !== "api") {
    return {
      actionIntent: "wait",
      actionLabel: "Connect",
      detail: input.connection.detail ?? "Waiting for the simulation ledger to become available.",
      isActionable: false,
      state: "draft",
      title: "Connecting",
      tone: "draft"
    };
  }

  const recommendationCount = effectiveRecommendationCount(input);
  return {
    actionIntent: recommendationCount > 0 ? "compare" : "advance",
    actionLabel: recommendationCount > 0 ? "Choose action" : "Next tick",
    detail: recommendationCount > 0
      ? `${recommendationCount} recommendation${recommendationCount === 1 ? "" : "s"} ready for branch comparison.`
      : "Ledger is live; advance the town to generate the next decision point.",
    isActionable: true,
    state: "ready",
    title: "Run ready",
    tone: "ready"
  };
}

export function buildTownRunControlPlan(
  input: TownRunStatusInput,
  options: { readonly nextActionLimit?: number } = {}
): TownRunControlPlan {
  const status = townRunStatus(input);
  const readinessChecks = townRunReadinessChecks(input);
  const readinessSummary = summarizeTownRunReadinessChecks(readinessChecks);
  const nextActionLimit = options.nextActionLimit ?? 3;
  const nextActions = townRunNextActions(readinessChecks, status).slice(0, nextActionLimit);
  const availableNextActions = townRunNextActionAvailability(nextActions, input);
  const primaryAction = primaryTownRunNextAction(availableNextActions);
  return {
    automationGate: townRunAutomationGate(input, primaryAction, status),
    nextActionSummary: summarizeTownRunNextActionAvailability(availableNextActions),
    nextActions: presentTownRunNextActions(availableNextActions),
    primaryAction,
    primaryActionHint: townRunPrimaryActionHint(primaryAction, status),
    readinessChecks,
    readinessSummary,
    status
  };
}

function effectiveRecommendationCount(input: Pick<TownRunStatusInput, "backendRecommendationCount" | "recommendationCount">): number {
  return input.backendRecommendationCount ?? input.recommendationCount;
}

export function townRunReadinessChecks(input: TownRunStatusInput): readonly TownRunReadinessCheck[] {
  const runId = input.connection.runId ?? input.source.runId;
  return [
    {
      ...ledgerReadinessAction(input, runId),
      detail: ledgerReadinessDetail(input, runId),
      id: "ledger",
      label: "Ledger",
      severity: ledgerReadinessSeverity(input, runId)
    },
    {
      detail: connectionReadinessDetail(input),
      id: "connection",
      label: "Connection",
      severity: connectionReadinessSeverity(input)
    },
    ...(input.layerTopology ? [{
      ...(input.layerTopology.nextAction?.detail ? { actionDetail: input.layerTopology.nextAction.detail } : {}),
      ...(input.layerTopology.nextAction?.label ? { actionLabel: input.layerTopology.nextAction.label } : {}),
      detail: layerReadinessDetail(input),
      id: "layers" as const,
      label: "Layers",
      severity: layerReadinessSeverity(input)
    }] : []),
    {
      detail: input.guardState === "hold"
        ? guardHoldDetail(input)
        : "Automation guard is clear.",
      id: "guard",
      label: "Guard",
      severity: input.guardState === "hold" ? "watch" : "pass"
    },
    ...(backendReadinessAvailable(input) ? [{
      ...backendReadinessAction(input),
      detail: backendReadinessDetail(input),
      id: "backend" as const,
      label: "Backend",
      severity: backendReadinessSeverity(input)
    }] : []),
    ...(input.connection.mode === "api" ? [{
      detail: workerEvidenceReadinessDetail(input),
      id: "workers" as const,
      label: "Workers",
      severity: workerEvidenceReadinessSeverity(input)
    }] : []),
    ...(policyReadinessNeedsAttention(input) ? [{
      ...policyReadinessAction(input),
      detail: policyReadinessDetail(input),
      id: "policies" as const,
      label: "Policies",
      severity: policyReadinessSeverity(input)
    }] : []),
    ...(input.facilityBottleneck && input.facilityBottleneck.state !== "clear" ? [{
      actionDetail: facilityBottleneckActionDetail(input),
      actionLabel: "Run bottleneck buffer",
      detail: facilityBottleneckReadinessDetail(input),
      id: "facilities" as const,
      label: "Facilities",
      severity: facilityBottleneckReadinessSeverity(input)
    }] : []),
    ...(input.residentServiceOutcome && input.residentServiceOutcome.state !== "idle" && input.residentServiceOutcome.state !== "served" ? [{
      actionDetail: serviceQueueActionDetail(input),
      actionLabel: "Boost services",
      detail: serviceQueueReadinessDetail(input),
      id: "services" as const,
      label: "Services",
      severity: serviceQueueReadinessSeverity(input)
    }] : []),
    ...(input.residentCareQueue || input.residentCareEffectiveness || residentSelectionNeedsAttention(input.residentSelection) || residentStateViewNeedsAttention(input.residentStateView) || residentBehaviorCoverageNeedsAttention(input.residentBehaviorCoverage) ? [{
      actionDetail: residentCareQueueActionDetail(input),
      actionLabel: residentCareQueueActionLabel(input),
      detail: residentCareQueueReadinessDetail(input),
      id: "residents" as const,
      label: "Residents",
      severity: residentCareQueueReadinessSeverity(input)
    }] : []),
    {
      detail: effectiveRecommendationCount(input) > 0
        ? `${effectiveRecommendationCount(input)} candidate action${effectiveRecommendationCount(input) === 1 ? "" : "s"} available${input.backendRecommendationCount !== undefined ? " from backend health" : ""}.`
        : "No recommendations; advance one tick to generate options.",
      id: "options",
      label: "Options",
      severity: effectiveRecommendationCount(input) > 0 ? "pass" : "watch"
    },
    {
      detail: evidenceReadinessDetail(input),
      id: "evidence",
      label: "Evidence",
      severity: evidenceReadinessSeverity(input)
    },
    ...(input.traceCoverage ? [{
      ...(input.traceCompletionBatch && input.traceCompletionBatch.completableRuns > 0 ? {
        actionDetail: input.traceCompletionBatch.detail,
        actionLabel: "Apply trace batch"
      } : {}),
      detail: input.traceCoverage.detail,
      id: "trace" as const,
      label: "Trace",
      severity: traceCoverageReadinessSeverity(input)
    }] : []),
    ...(input.traceMaintenanceCoverage ? [{
      ...(input.traceCompletionBatch && input.traceCompletionBatch.completableRuns > 0 ? {
        actionDetail: input.traceCompletionBatch.detail,
        actionLabel: "Apply maintenance batch"
      } : {}),
      detail: input.traceMaintenanceCoverage.detail,
      id: "maintenance" as const,
      label: "Maintenance",
      severity: maintenanceCoverageReadinessSeverity(input)
    }] : [])
  ];
}

function ledgerReadinessSeverity(
  input: TownRunStatusInput,
  runId: string | undefined
): TownRunReadinessSeverity {
  if (!runId) return "block";
  if (input.source.authority === "backend_ledger" && input.source.committedTicks === 0) return "watch";
  return input.source.authority === "client_projection" ? "watch" : "pass";
}

function ledgerReadinessAction(
  input: TownRunStatusInput,
  runId: string | undefined
): Partial<Pick<TownRunReadinessCheck, "actionDetail" | "actionLabel">> {
  if (!runId) return {};
  if (input.source.authority === "backend_ledger" && input.source.committedTicks === 0) {
    return {
      actionDetail: "Backend ledger exists but has no committed ticks yet; advance once to establish replayable world state.",
      actionLabel: "Commit first tick"
    };
  }
  return {};
}

function ledgerReadinessDetail(
  input: TownRunStatusInput,
  runId: string | undefined
): string {
  if (!runId) return "No run id is attached yet.";
  if (input.source.authority === "client_projection") {
    return `run ${runId}; local client projection, not backend ledger authority.`;
  }
  const committedTicks = input.source.committedTicks;
  if (committedTicks === 0) {
    return `run ${runId}; backend ledger authority, no committed ticks yet.`;
  }
  if (typeof committedTicks === "number") {
    return `run ${runId}; backend ledger authority, ${committedTicks} committed tick${committedTicks === 1 ? "" : "s"}.`;
  }
  return `run ${runId}`;
}

export function summarizeTownRunReadinessChecks(
  checks: readonly TownRunReadinessCheck[]
): TownRunReadinessSummary {
  const blockedChecks = checks.filter((check) => check.severity === "block").length;
  const passedChecks = checks.filter((check) => check.severity === "pass").length;
  const watchChecks = checks.filter((check) => check.severity === "watch").length;
  return {
    blockedChecks,
    label: `${passedChecks} pass / ${watchChecks} watch / ${blockedChecks} block`,
    passedChecks,
    tone: blockedChecks > 0 ? "blocked" : watchChecks > 0 ? "watch" : "ready",
    totalChecks: checks.length,
    watchChecks
  };
}

export function townRunNextActions(
  checks: readonly TownRunReadinessCheck[],
  status: TownRunStatus
): readonly TownRunNextAction[] {
  const actions = checks
    .filter((check) => check.severity !== "pass")
    .map((check) => nextActionForReadinessCheck(check, status));
  return actions.sort((left, right) => {
    const severityDelta = severityRank(left.severity) - severityRank(right.severity);
    return severityDelta || left.priority - right.priority;
  });
}

export function townRunNextActionAvailability(
  actions: readonly TownRunNextAction[],
  input: TownRunStatusInput
): readonly TownRunNextActionAvailability[] {
  return actions.map((action) => {
    const disabledReason = nextActionDisabledReason(action, input);
    return {
      ...action,
      disabledReason,
      isEnabled: !disabledReason
    };
  });
}

export function summarizeTownRunNextActionAvailability(
  actions: readonly TownRunNextActionAvailability[]
): TownRunNextActionAvailabilitySummary {
  const readyActions = actions.filter((action) => action.isEnabled).length;
  const blockedActions = actions.length - readyActions;
  return {
    blockedActions,
    label: actions.length ? `${readyActions} ready / ${blockedActions} blocked` : "No next actions",
    readyActions,
    tone: actions.length === 0 ? "empty" : blockedActions > 0 ? "blocked" : "ready",
    totalActions: actions.length
  };
}

export function primaryTownRunNextAction(
  actions: readonly TownRunNextActionAvailability[]
): TownRunNextActionAvailability | undefined {
  return actions.find((action) => action.isEnabled) ?? actions[0];
}

export function presentTownRunNextActions(
  actions: readonly TownRunNextActionAvailability[]
): readonly TownRunPresentedNextAction[] {
  const primaryAction = primaryTownRunNextAction(actions);
  return actions.map((action) => ({
    ...action,
    isPrimary: Boolean(primaryAction && action.checkId === primaryAction.checkId)
  }));
}

export function townRunPrimaryActionHint(
  primaryAction: TownRunNextActionAvailability | undefined,
  status: TownRunStatus
): TownRunPrimaryActionHint {
  if (!primaryAction) {
    return {
      detail: status.detail,
      label: status.isActionable ? "Status action" : "Standby",
      tone: status.isActionable ? "ready" : "standby"
    };
  }
  return {
    detail: primaryAction.disabledReason ?? primaryAction.detail,
    label: primaryAction.isEnabled ? "Primary action" : "Primary blocked",
    tone: primaryAction.isEnabled ? "ready" : "blocked"
  };
}

export function townRunAutomationGate(
  input: TownRunStatusInput,
  primaryAction: TownRunNextActionAvailability | undefined,
  status: TownRunStatus
): TownRunAutomationGate {
  if (input.isBootstrapping || input.isAdvancing) {
    return {
      detail: status.detail,
      isOpen: false,
      label: "Automation standby",
      tone: "standby"
    };
  }
  if (input.guardState === "hold") {
    return {
      detail: guardHoldDetail(input),
      isOpen: false,
      label: "Automation held",
      tone: "blocked"
    };
  }
  if (input.runHealth?.state === "blocked") {
    return {
      detail: runHealthReadinessDetail(input.runHealth),
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    };
  }
  const authorityBlock = automationAuthorityBlockDetail(input);
  if (authorityBlock) {
    return {
      detail: authorityBlock,
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    };
  }
  const compareDetail = primaryAction
    ? primaryAction.intent === "compare" && primaryAction.isEnabled
      ? primaryAction.detail
      : undefined
    : status.actionIntent === "compare" && status.isActionable
      ? status.detail
      : undefined;
  if (!compareDetail) {
    return {
      detail: primaryAction?.disabledReason ?? primaryAction?.detail ?? "No recommendation branch is ready for automation.",
      isOpen: false,
      label: "Automation blocked",
      tone: "blocked"
    };
  }
  return {
    detail: compareDetail,
    isOpen: true,
    label: "Automation ready",
    tone: "ready"
  };
}

function automationAuthorityBlockDetail(input: TownRunStatusInput): string | undefined {
  const runId = input.connection.runId ?? input.source.runId;
  if (input.source.authority === "client_projection") {
    return ledgerReadinessDetail(input, runId);
  }
  if (input.source.authority === "backend_ledger" && input.source.committedTicks === 0) {
    return ledgerReadinessAction(input, runId).actionDetail ?? ledgerReadinessDetail(input, runId);
  }
  return undefined;
}

export function townRunAutopilotControlState(input: {
  readonly automationGate: TownRunAutomationGate;
  readonly decisionState: "blocked" | "idle" | "ready" | "waiting";
  readonly isEnabled: boolean;
}): TownRunAutopilotControlState {
  if (input.decisionState === "blocked") {
    return {
      detail: "Autopilot decision is blocked.",
      isDisabled: true,
      label: "Autopilot blocked",
      tone: "blocked"
    };
  }
  if (!input.automationGate.isOpen) {
    return {
      detail: input.automationGate.detail,
      isDisabled: true,
      label: "Autopilot held",
      tone: "blocked"
    };
  }
  return {
    detail: input.automationGate.detail,
    isDisabled: false,
    label: input.isEnabled ? "Autopilot on" : "Autopilot off",
    tone: input.isEnabled ? "on" : "off"
  };
}

function guardHoldDetail(input: TownRunStatusInput): string {
  if (input.guardReason && input.guardNextAction) {
    return `${input.guardReason} ${input.guardNextAction}`;
  }
  return input.guardReason ?? "Automation is paused until the timeline audit has enough positive evidence.";
}

function connectionReadinessSeverity(input: TownRunStatusInput): TownRunReadinessSeverity {
  if (input.connection.mode === "error" || input.source.mode === "error") return "block";
  if (input.isAdvancing || input.isBootstrapping || input.connection.mode !== "api") return "watch";
  return "pass";
}

function connectionReadinessDetail(input: TownRunStatusInput): string {
  if (input.connection.mode === "error" || input.source.mode === "error") {
    return input.connection.detail ?? input.source.detail ?? "Simulation API is not reachable.";
  }
  if (input.isBootstrapping) return "Creating the run ledger.";
  if (input.isAdvancing) return "Advancing the current tick.";
  if (input.connection.mode !== "api") {
    return input.connection.detail ?? "Waiting for Simulation API.";
  }
  return input.connection.detail ?? "Simulation API is live.";
}

function layerReadinessSeverity(input: TownRunStatusInput): TownRunReadinessSeverity {
  if (!input.layerTopology) return "pass";
  if (input.layerTopology.tone === "blocked") return "block";
  if (input.layerTopology.tone === "ready") return "pass";
  return "watch";
}

function layerReadinessDetail(input: TownRunStatusInput): string {
  if (!input.layerTopology) return "Layer contract is not attached to this run control plan.";
  if (input.layerTopology.tone === "ready") {
    return `Layer contract live: ${input.layerTopology.openEdges}/3 edges active.`;
  }
  return input.layerTopology.detail;
}

function workerEvidenceReadinessSeverity(input: TownRunStatusInput): TownRunReadinessSeverity {
  const evidence = input.workerEvidence;
  if (!evidence) return "watch";
  if ((evidence.resultCount ?? 0) > 0) return "pass";
  return evidence.jobCount > 0 ? "watch" : "watch";
}

function workerEvidenceReadinessDetail(input: TownRunStatusInput): string {
  const evidence = input.workerEvidence;
  if (!evidence) return "Worker evidence has not been loaded for this run yet.";
  const tickText = evidence.tickIndex === undefined ? "" : ` for tick ${evidence.tickIndex}`;
  if ((evidence.resultCount ?? 0) > 0) {
    return `${evidence.resultCount} worker result${evidence.resultCount === 1 ? "" : "s"}${tickText}; ${evidence.jobCount} job${evidence.jobCount === 1 ? "" : "s"} tracked${evidence.latestJobStatus ? `, latest ${evidence.latestJobStatus}` : ""}.`;
  }
  if (evidence.jobCount > 0) {
    return `${evidence.jobCount} worker job${evidence.jobCount === 1 ? "" : "s"} tracked${evidence.latestJobStatus ? `, latest ${evidence.latestJobStatus}` : ""}; waiting for committed result evidence${tickText}.`;
  }
  return `No worker jobs or result evidence${tickText}.`;
}

function evidenceReadinessSeverity(input: TownRunStatusInput): TownRunReadinessSeverity {
  if (input.auditQueueOpenItems && input.auditQueueOpenItems > 0) return "block";
  return input.branchCount > 0 ? "pass" : "watch";
}

function evidenceReadinessDetail(input: TownRunStatusInput): string {
  if (input.auditQueueOpenItems && input.auditQueueOpenItems > 0) {
    return input.auditQueueDetail ?? `${input.auditQueueOpenItems} audit queue item${input.auditQueueOpenItems === 1 ? "" : "s"} must be cleared.`;
  }
  return input.branchCount > 0
    ? `${input.branchCount} executed branch${input.branchCount === 1 ? "" : "es"} in the evidence trail.`
    : "No executed branch history yet.";
}

function traceCoverageReadinessSeverity(input: TownRunStatusInput): TownRunReadinessSeverity {
  if (!input.traceCoverage) return "pass";
  if (input.traceCoverage.tone === "ready") return "pass";
  if (input.traceCoverage.tone === "empty" && input.branchCount === 0) return "pass";
  return "watch";
}

function maintenanceCoverageReadinessSeverity(input: TownRunStatusInput): TownRunReadinessSeverity {
  if (!input.traceMaintenanceCoverage) return "pass";
  if (input.traceMaintenanceCoverage.tone === "ready") return "pass";
  if (input.traceMaintenanceCoverage.totalTraceRuns === 0) return "pass";
  return "watch";
}

function residentCareQueueReadinessSeverity(input: TownRunStatusInput): TownRunReadinessSeverity {
  if (residentSelectionNeedsAttention(input.residentSelection)) return "watch";
  if (residentBehaviorCoverageNeedsAttention(input.residentBehaviorCoverage)) return "watch";
  if (input.residentCareEffectiveness?.state === "worsening") return "watch";
  if (residentStateViewNeedsAttention(input.residentStateView)) return "watch";
  if (!input.residentCareQueue) return "pass";
  return input.residentCareQueue.queueState === "clear" ? "pass" : "watch";
}

function residentCareQueueReadinessDetail(input: TownRunStatusInput): string {
  const queue = input.residentCareQueue;
  const selection = input.residentSelection;
  const stateView = input.residentStateView;
  if (residentSelectionNeedsAttention(selection)) {
    return `Backend resident focus ${selection.attentionState}; ${selection.focusedResidentLabel ?? selection.focusedResidentId ?? "resident"} needs ${residentSelectionNeedText(selection)} (${selection.reason}, score ${Math.round(selection.pressureScore * 100)}).`;
  }
  if (residentBehaviorCoverageNeedsAttention(input.residentBehaviorCoverage)) {
    return residentBehaviorCoverageReadinessDetail(input.residentBehaviorCoverage);
  }
  if (input.residentCareEffectiveness?.state === "worsening") {
    return `Care effectiveness is worsening: ${input.residentCareEffectiveness.label}, stress ${formatSigned(input.residentCareEffectiveness.stressDelta)}, need ${formatSigned(input.residentCareEffectiveness.serviceNeedDelta)}.`;
  }
  if (stateView && stateView.unreviewedRiskCount > 0) {
    return `Resident state views ${stateView.attentionState}; ${stateView.riskCount} risk / ${stateView.watchCount} watch, ${stateView.unreviewedRiskCount} unreviewed identity risk.`;
  }
  if (stateView && stateView.attentionState !== "stable") {
    return `Resident state views ${stateView.attentionState}; ${stateView.riskCount} risk / ${stateView.watchCount} watch, ${stateView.linkedIdentityCount}/${stateView.totalResidents} linked.`;
  }
  if (!queue || queue.queueState === "clear") return "Resident care queue is clear.";
  const top = queue.topItems[0];
  return `${queue.criticalCount} critical / ${queue.watchCount} watch resident${queue.criticalCount + queue.watchCount === 1 ? "" : "s"} in the care queue${top ? `; next ${top.label} (${top.reason}, score ${Math.round(top.pressureScore * 100)})` : ""}.`;
}

function residentCareQueueActionLabel(input: TownRunStatusInput): string {
  if (input.residentSelection?.manualActionId === "resident_dossier_review") return "Review resident dossiers";
  if (input.residentSelection?.manualActionId === "resident_relief") return "Run resident relief";
  if (residentBehaviorCoverageManualActionId(input.residentBehaviorCoverage) === "resident_dossier_review") return "Review resident dossiers";
  if (input.residentStateView && input.residentStateView.unreviewedRiskCount > 0) return "Review resident dossiers";
  return "Run resident relief";
}

function residentCareQueueActionDetail(input: TownRunStatusInput): string {
  const queue = input.residentCareQueue;
  const policyCoverage = residentPolicyCoverageActionDetail(input.residentPolicyEffects);
  if (residentSelectionNeedsAttention(input.residentSelection)) {
    return withResidentPolicyCoverage(`${residentCareQueueReadinessDetail(input)} ${residentSelectionActionText(input.residentSelection)} before the next automated branch.`, policyCoverage);
  }
  if (residentBehaviorCoverageNeedsAttention(input.residentBehaviorCoverage)) {
    const actionDetail = residentBehaviorCoverageActionDetail(input.residentBehaviorCoverage);
    return withResidentPolicyCoverage(actionDetail, policyCoverage);
  }
  if (input.residentStateView && input.residentStateView.unreviewedRiskCount > 0) {
    return withResidentPolicyCoverage(`${residentCareQueueReadinessDetail(input)} Review resident dossiers before the next automated branch.`, policyCoverage);
  }
  if (input.residentStateView && input.residentStateView.attentionState !== "stable") {
    return withResidentPolicyCoverage(`${residentCareQueueReadinessDetail(input)} Run resident relief before the next automated branch.`, policyCoverage);
  }
  if (!queue || queue.queueState === "clear") return withResidentPolicyCoverage("Resident care queue is clear.", policyCoverage);
  return withResidentPolicyCoverage(`${residentCareQueueReadinessDetail(input)} Run resident relief before the next automated branch.`, policyCoverage);
}

function residentSelectionNeedsAttention(selection: TownResidentSelectionBackendSummary | undefined): selection is TownResidentSelectionBackendSummary {
  return Boolean(selection && selection.focusedResidentId && (selection.attentionState !== "stable" || selection.reason !== "default"));
}

function residentSelectionActionText(selection: Pick<TownResidentSelectionBackendSummary, "manualActionId">): string {
  return selection.manualActionId === "resident_dossier_review" ? "Review resident dossiers" : "Run resident relief";
}

function residentSelectionNeedText(selection: Pick<TownResidentSelectionBackendSummary, "manualActionId">): string {
  return selection.manualActionId === "resident_dossier_review" ? "dossier review" : "resident relief";
}

function residentStateViewNeedsAttention(stateView: TownResidentStateViewBackendSummary | undefined): boolean {
  return Boolean(stateView && (stateView.attentionState !== "stable" || stateView.unreviewedRiskCount > 0));
}

function residentBehaviorCoverageNeedsAttention(summary: TownResidentBehaviorCoverageSummary | undefined): boolean {
  return Boolean(summary && summary.state === "missed" && summary.missedHighCount > 0);
}

function residentBehaviorCoverageReadinessDetail(summary: TownResidentBehaviorCoverageSummary | undefined): string {
  if (!summary) return "Resident behavior coverage is clear.";
  return `Resident behavior coverage ${summary.state}; ${summary.coveredCount}/${summary.totalIntentCount} intents covered, ${summary.highCoveredCount}/${summary.highIntentCount} high, ${summary.missedHighCount} high missed.`;
}

function residentBehaviorCoverageActionDetail(summary: TownResidentBehaviorCoverageSummary | undefined): string {
  const manualActionId = residentBehaviorCoverageManualActionId(summary);
  const action = manualActionId === "resident_dossier_review" ? "Review resident dossiers" : "Run resident relief";
  return `${residentBehaviorCoverageReadinessDetail(summary)} ${action} before the next automated branch.`;
}

function residentBehaviorCoverageManualActionId(summary: TownResidentBehaviorCoverageSummary | undefined): "resident_dossier_review" | "resident_relief" {
  const missedHigh = summary?.items.filter((item) => item.priority === "high" && !item.covered) ?? [];
  return missedHigh.some((item) => item.type === "review_identity") ? "resident_dossier_review" : "resident_relief";
}

function residentPolicyCoverageActionDetail(summary: TownResidentPolicyEffectsBackendSummary | undefined): string | undefined {
  if (!summary) return undefined;
  if (summary.state === "broad") {
    return `Backend resident policy coverage is broad: ${summary.activeCount} active / relief ${summary.residentReliefCount} / income ${summary.householdIncomeCount} / service ${summary.serviceCount}.`;
  }
  if (summary.state === "active") {
    return `Backend resident policy coverage is active but narrow: ${summary.activeCount} active / relief ${summary.residentReliefCount} / income ${summary.householdIncomeCount} / service ${summary.serviceCount}.`;
  }
  return "Backend resident policy coverage is idle; no resident-facing policy effect is active.";
}

function withResidentPolicyCoverage(detail: string, policyCoverage: string | undefined): string {
  return policyCoverage ? `${detail} ${policyCoverage}` : detail;
}

function backendReadinessAvailable(input: TownRunStatusInput): boolean {
  return Boolean(input.runHealth || input.backendCapabilities || input.backendTownReadiness);
}

function backendReadinessSeverity(input: TownRunStatusInput): TownRunReadinessSeverity {
  const townSeverity = input.backendTownReadiness
    ? townSnapshotReadinessSeverity(input.backendTownReadiness)
    : "pass";
  const healthSeverity = input.runHealth ? runHealthReadinessSeverity(input.runHealth) : "pass";
  const capabilitySeverity = input.backendCapabilities
    ? backendCapabilitiesReadinessSeverity(input.backendCapabilities)
    : "pass";
  if (townSeverity === "block") return "block";
  if (healthSeverity === "block") return "block";
  if (townSeverity === "watch" || healthSeverity === "watch" || capabilitySeverity === "watch") return "watch";
  return "pass";
}

function backendReadinessDetail(input: TownRunStatusInput): string {
  const parts = [
    input.backendTownReadiness ? townSnapshotReadinessDetail(input.backendTownReadiness) : undefined,
    input.runHealth ? runHealthReadinessDetail(input.runHealth) : undefined,
    input.backendCapabilities ? backendCapabilitiesReadinessDetail(input.backendCapabilities) : undefined
  ].filter((part): part is string => Boolean(part));
  return parts.join(" ");
}

function backendReadinessAction(input: TownRunStatusInput): Partial<Pick<TownRunReadinessCheck, "actionDetail" | "actionLabel">> {
  const action = input.backendTownReadiness?.nextActions[0];
  if (action) {
    return {
      actionDetail: action,
      actionLabel: backendTownNextActionLabel(action)
    };
  }
  if (input.runHealth && runHealthReadinessSeverity(input.runHealth) !== "pass") {
    return {
      actionDetail: runHealthReadinessDetail(input.runHealth),
      actionLabel: "Review backend health"
    };
  }
  if (input.backendCapabilities && backendCapabilitiesReadinessSeverity(input.backendCapabilities) !== "pass") {
    return {
      actionDetail: backendCapabilitiesReadinessDetail(input.backendCapabilities),
      actionLabel: "Review backend adapters"
    };
  }
  return {};
}

function backendTownNextActionLabel(action: string): string {
  const normalized = action.toLowerCase();
  if (normalized.includes("bootstrap")) return "Bootstrap town run";
  if (normalized.includes("advance")) return "Advance town run";
  if (normalized.includes("wait")) return "Wait for backend";
  if (normalized.includes("worker")) return "Inspect workers";
  if (normalized.includes("resident")) return "Review residents";
  if (normalized.includes("ontology")) return "Review ontology links";
  return "Follow backend guidance";
}

function backendNextActionIntent(
  detail: string,
  severity: TownRunReadinessSeverity,
  status: TownRunStatus
): TownRunStatusActionIntent {
  const normalized = detail.toLowerCase();
  if (normalized.includes("wait")) return "wait";
  if (normalized.includes("bootstrap")) return "bootstrap";
  if (normalized.includes("advance")) return "advance";
  if (severity === "block") return "review";
  return status.actionIntent === "advance" ? "advance" : "review";
}

function townSnapshotReadinessSeverity(readiness: SimulationTownSnapshotReadiness): TownRunReadinessSeverity {
  if (readiness.status === "blocked") return "block";
  if (readiness.status === "watch") return "watch";
  return "pass";
}

function townSnapshotReadinessDetail(readiness: SimulationTownSnapshotReadiness): string {
  const issueCodes = readiness.issues.map((issue) => issue.code).filter(Boolean);
  const issueDetail = issueCodes.length ? ` issues=${issueCodes.join(",")}.` : "";
  const nextAction = readiness.nextActions[0];
  return `Backend town snapshot ${readiness.status}; ${readiness.issues.length} issue${readiness.issues.length === 1 ? "" : "s"}.${issueDetail}${nextAction ? ` Next: ${nextAction}` : ""}`;
}

function backendCapabilitiesReadinessSeverity(capabilities: TownBackendCapabilities): TownRunReadinessSeverity {
  if (capabilities.snapshotMaterializer !== "object_set") return "watch";
  if (!capabilities.ruleEngine || capabilities.ruleEngine === "none") return "watch";
  return "pass";
}

function backendCapabilitiesReadinessDetail(capabilities: TownBackendCapabilities): string {
  const snapshot = capabilities.snapshotMaterializer ?? "unknown";
  const rules = capabilities.ruleEngine ?? "unknown";
  const persistence = capabilities.persistence ?? "unknown";
  const ready = backendCapabilitiesReadinessSeverity(capabilities) === "pass";
  return ready
    ? `Backend adapters ready: ${snapshot} snapshots, ${rules} rules, ${persistence} persistence.`
    : `Backend adapters need attention: ${snapshot} snapshots, ${rules} rules, ${persistence} persistence.`;
}

function runHealthReadinessSeverity(health: TownRunHealth): TownRunReadinessSeverity {
  if (health.state === "blocked") return "block";
  if (health.state === "watch") return "watch";
  return "pass";
}

function runHealthReadinessDetail(health: TownRunHealth): string {
  return `Backend run health ${health.state}; score ${Math.round(health.score * 100)}%, ${health.blockers} blocker${health.blockers === 1 ? "" : "s"}, ${health.watches} watch${health.watches === 1 ? "" : "es"}.`;
}

function facilityBottleneckReadinessSeverity(input: TownRunStatusInput): TownRunReadinessSeverity {
  if (!input.facilityBottleneck || input.facilityBottleneck.state === "clear") return "pass";
  return "watch";
}

function facilityBottleneckReadinessDetail(input: TownRunStatusInput): string {
  const bottleneck = input.facilityBottleneck;
  if (!bottleneck || bottleneck.state === "clear") return "Facility bottlenecks are clear.";
  const resources = bottleneck.shortageResources.length ? bottleneck.shortageResources.join("/") : "resources";
  return `${bottleneck.label}; ${bottleneck.bottleneckCount} constrained facility${bottleneck.bottleneckCount === 1 ? "" : "ies"}, shortage ${resources}, load loss ${formatSigned(bottleneck.totalLoadLoss)}.`;
}

function facilityBottleneckActionDetail(input: TownRunStatusInput): string {
  return `${facilityBottleneckReadinessDetail(input)} Run bottleneck buffer before the next automated branch.`;
}

function nextActionForReadinessCheck(
  check: TownRunReadinessCheck,
  status: TownRunStatus
): TownRunNextAction {
  if (check.id === "ledger") {
    return {
      checkId: check.id,
      detail: check.actionDetail ?? check.detail,
      intent: check.severity === "block" ? "bootstrap" : "advance",
      label: check.actionLabel ?? "Create run ledger",
      priority: 1,
      severity: nextActionSeverity(check.severity)
    };
  }
  if (check.id === "connection") {
    return {
      checkId: check.id,
      detail: check.detail,
      intent: status.actionIntent === "bootstrap" ? "bootstrap" : "wait",
      label: status.actionIntent === "bootstrap" ? "Retry connection" : "Wait for connection",
      priority: 2,
      severity: nextActionSeverity(check.severity)
    };
  }
  if (check.id === "layers") {
    return {
      checkId: check.id,
      detail: check.actionDetail ?? check.detail,
      intent: check.severity === "block" ? "review" : "wait",
      label: check.actionLabel ?? (check.severity === "block" ? "Review layer contract" : "Wait for layer contract"),
      priority: 3,
      severity: nextActionSeverity(check.severity)
    };
  }
  if (check.id === "backend") {
    const detail = check.actionDetail ?? check.detail;
    return {
      checkId: check.id,
      detail,
      intent: backendNextActionIntent(detail, check.severity, status),
      label: check.actionLabel ?? "Follow backend guidance",
      priority: 3.5,
      severity: nextActionSeverity(check.severity)
    };
  }
  if (check.id === "guard") {
    const manualActionId = recommendedTownManualActionIdForNextAction(check.detail);
    if (manualActionId) {
      return {
        checkId: check.id,
        detail: check.detail,
        intent: "manual_action",
        label: `Run ${manualActionLabel(manualActionId)}`,
        manualActionId,
        priority: 4,
        severity: nextActionSeverity(check.severity)
      };
    }
    return {
      checkId: check.id,
      detail: check.detail,
      intent: "review",
      label: "Review SOP guard",
      priority: 4,
      severity: nextActionSeverity(check.severity)
    };
  }
  if (check.id === "residents") {
    const manualActionId = recommendedTownManualActionIdForNextAction(check.actionDetail ?? check.detail) ?? "resident_relief";
    return {
      checkId: check.id,
      detail: check.actionDetail ?? check.detail,
      intent: "manual_action",
      label: check.actionLabel ?? "Run resident relief",
      manualActionId,
      priority: 4.5,
      severity: nextActionSeverity(check.severity)
    };
  }
  if (check.id === "services") {
    return {
      checkId: check.id,
      detail: check.actionDetail ?? check.detail,
      intent: "manual_action",
      label: check.actionLabel ?? "Boost services",
      manualActionId: "boost_services",
      priority: 4.35,
      severity: nextActionSeverity(check.severity)
    };
  }
  if (check.id === "policies") {
    const manualActionId = check.actionDetail ? recommendedTownManualActionIdForNextAction(check.actionDetail) : undefined;
    if (manualActionId) {
      return {
        checkId: check.id,
        detail: check.actionDetail ?? check.detail,
        intent: "manual_action",
        label: check.actionLabel ?? `Run ${manualActionLabel(manualActionId)}`,
        manualActionId,
        priority: 4.2,
        severity: nextActionSeverity(check.severity)
      };
    }
    return {
      checkId: check.id,
      detail: check.detail,
      intent: "review",
      label: "Review policy evidence",
      priority: 4.2,
      severity: nextActionSeverity(check.severity)
    };
  }
  if (check.id === "facilities") {
    return {
      checkId: check.id,
      detail: check.actionDetail ?? check.detail,
      intent: "manual_action",
      label: check.actionLabel ?? "Run bottleneck buffer",
      manualActionId: "buffer_bottleneck",
      priority: 4.25,
      severity: nextActionSeverity(check.severity)
    };
  }
  if (check.id === "options") {
    return {
      checkId: check.id,
      detail: check.detail,
      intent: "advance",
      label: "Generate options",
      priority: 5,
      severity: nextActionSeverity(check.severity)
    };
  }
  if (check.id === "trace") {
    if (check.actionLabel) {
      return {
        checkId: check.id,
        detail: check.actionDetail ?? check.detail,
        intent: "complete_trace",
        label: check.actionLabel,
        priority: 6,
        severity: nextActionSeverity(check.severity)
      };
    }
    return {
      checkId: check.id,
      detail: check.detail,
      intent: "review",
      label: "Review trace coverage",
      priority: 6,
      severity: nextActionSeverity(check.severity)
    };
  }
  if (check.id === "maintenance") {
    if (check.actionLabel) {
      return {
        checkId: check.id,
        detail: check.actionDetail ?? check.detail,
        intent: "complete_trace",
        label: check.actionLabel,
        priority: 7,
        severity: nextActionSeverity(check.severity)
      };
    }
    return {
      checkId: check.id,
      detail: check.detail,
      intent: "review",
      label: "Review maintenance coverage",
      priority: 7,
      severity: nextActionSeverity(check.severity)
    };
  }
  return {
    checkId: check.id,
    detail: check.detail,
    intent: check.severity === "block" ? "review" : "advance",
    label: check.severity === "block" ? "Review audit queue" : "Build evidence trail",
    priority: 6,
    severity: nextActionSeverity(check.severity)
  };
}

function serviceQueueReadinessSeverity(input: TownRunStatusInput): TownRunReadinessSeverity {
  const outcome = input.residentServiceOutcome;
  if (!outcome || outcome.state === "idle" || outcome.state === "served") return "pass";
  return "watch";
}

function serviceQueueReadinessDetail(input: TownRunStatusInput): string {
  const outcome = input.residentServiceOutcome;
  if (!outcome || outcome.state === "idle" || outcome.state === "served") return "Service queue is clear.";
  return `Service queue ${outcome.state}; ${outcome.servedCount}/${outcome.demandCount} served, ${outcome.waitingCount} waiting, capacity ${outcome.capacity}, utilization ${Math.round(outcome.utilization * 100)}%.`;
}

function serviceQueueActionDetail(input: TownRunStatusInput): string {
  return `${serviceQueueReadinessDetail(input)} Boost service capacity before the next automated branch.`;
}

function policyReadinessNeedsAttention(input: Pick<TownRunStatusInput, "policyAffordability" | "policyLifecycle">): boolean {
  return policyAffordabilityNeedsAttention(input.policyAffordability) || policyLifecycleNeedsAttention(input.policyLifecycle);
}

function policyReadinessSeverity(input: Pick<TownRunStatusInput, "policyAffordability" | "policyLifecycle">): TownRunReadinessSeverity {
  return policyReadinessNeedsAttention(input) ? "watch" : "pass";
}

function policyReadinessDetail(input: Pick<TownRunStatusInput, "policyAffordability" | "policyLifecycle">): string {
  if (policyAffordabilityNeedsAttention(input.policyAffordability)) return policyAffordabilityReadinessDetail(input.policyAffordability);
  return policyLifecycleReadinessDetail(input.policyLifecycle);
}

function policyReadinessAction(input: Pick<TownRunStatusInput, "policyAffordability" | "policyLifecycle">): Partial<Pick<TownRunReadinessCheck, "actionDetail" | "actionLabel">> {
  if (input.policyAffordability?.state === "critical") {
    return {
      actionDetail: policyAffordabilityActionDetail(input.policyAffordability),
      actionLabel: "Buffer inventory"
    };
  }
  if (input.policyLifecycle?.state === "expiring") {
    return {
      actionDetail: policyLifecycleActionDetail(input.policyLifecycle),
      actionLabel: "Cancel policies"
    };
  }
  return {};
}

function policyAffordabilityNeedsAttention(summary: TownPolicyAffordabilitySummary | undefined): boolean {
  return Boolean(summary && summary.state !== "clear");
}

function policyAffordabilityReadinessDetail(summary: TownPolicyAffordabilitySummary | undefined): string {
  if (!summary || summary.state === "clear") return "Policy budget is clear.";
  return `Policy budget ${summary.state}; ${summary.affordableCount}/${summary.recommendationCount} affordable, total cost ${summary.totalCost}, top cost ${summary.topCost}, budget ${summary.budgetCurrent}.`;
}

function policyAffordabilityActionDetail(summary: TownPolicyAffordabilitySummary): string {
  return `${policyAffordabilityReadinessDetail(summary)} Buffer policy budget before choosing a high-cost branch.`;
}

function policyLifecycleNeedsAttention(summary: TownPolicyLifecycleSummary | undefined): boolean {
  return Boolean(summary && (summary.state === "expiring" || summary.missingEvidenceEffectCount > 0));
}

function policyLifecycleReadinessDetail(summary: TownPolicyLifecycleSummary | undefined): string {
  if (!summary || summary.state === "clear") return "Policy lifecycle is clear.";
  const evidence = `evidence ${summary.evidenceBackedEffectCount}/${summary.activeEffectCount}`;
  const priority = summary.priorityScoredEffectCount > 0 ? `, priority ${Math.round((summary.averagePriorityScore ?? 0) * 100)}` : "";
  return `Policy lifecycle ${summary.state}; ${summary.activeEffectCount} active, ${summary.maxRemainingTicks} ticks left, ${evidence}${priority}.`;
}

function policyLifecycleActionDetail(summary: TownPolicyLifecycleSummary): string {
  return `${policyLifecycleReadinessDetail(summary)} Cancel policy effects before the next automated branch.`;
}

function nextActionSeverity(severity: TownRunReadinessSeverity): TownRunNextAction["severity"] {
  return severity === "block" ? "block" : "watch";
}

function severityRank(severity: TownRunNextAction["severity"]): number {
  return severity === "block" ? 0 : 1;
}

function nextActionDisabledReason(action: TownRunNextAction, input: TownRunStatusInput): string | undefined {
  if (input.isBootstrapping) return "Run ledger is being created.";
  if (input.isAdvancing) return "Simulation is already advancing.";
  if (action.checkId === "layers" && action.intent === "wait") return undefined;
  if (action.intent === "wait") return action.detail;
  if (action.intent === "advance" && !(input.connection.runId ?? input.source.runId)) {
    return "Create a run ledger before advancing.";
  }
  if (action.intent === "advance" && input.connection.mode !== "api") {
    return "Wait for the Simulation API before advancing.";
  }
  return undefined;
}

function manualActionLabel(actionId: TownManualActionId): string {
  if (actionId === "cancel_policy_effects") return "policy cancellation";
  if (actionId === "resident_relief") return "resident relief";
  if (actionId === "household_income_support") return "household income support";
  if (actionId === "buffer_bottleneck") return "bottleneck buffer";
  if (actionId === "buffer_inventory") return "inventory buffer";
  return "service boost";
}

function formatSigned(value: number): string {
  if (Math.abs(value) < 0.001) return "0";
  return value > 0 ? `+${value}` : String(value);
}
