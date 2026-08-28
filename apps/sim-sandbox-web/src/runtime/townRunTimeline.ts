import { summarizeTownDecisionTraceSignals } from "./townDecisionTraceSummary";
import { townResidentCareOutcomeSignal } from "./townResidentCareOutcome";
import { townResidentImpactSignal } from "./townResidentImpactSignal";
import type { TownBranchHistoryEntry, TownDecisionSignal, TownExecutionCommandTrace } from "./townSimulationTypes";

export type TownReplaySpeed = "fast" | "normal" | "slow";
export type TownTimelineAuditFilter = TownTimelineAuditEvent["severity"] | "all" | "evidence" | "quality";

export interface TownRunTimelineSummary {
  readonly autopilotRuns: number;
  readonly autopilotCommandTracedRuns: number;
  readonly authorityLabel: string;
  readonly backendLedgerRuns: number;
  readonly clientProjectionRuns: number;
  readonly commandCoverageLabel: string;
  readonly commandTracedRuns: number;
  readonly improvedRuns: number;
  readonly impactedResidentSamples: number;
  readonly netResourceDelta: number;
  readonly netResidentServiceNeedDelta: number;
  readonly netResidentStressDelta: number;
  readonly nextAction: string;
  readonly latestTick?: number;
  readonly netStressDelta: number;
  readonly planCommandTraces: number;
  readonly repairedCommandTraces: number;
  readonly reviewedRepairedCommandTraces: number;
  readonly runs: number;
  readonly status: "empty" | "improving" | "mixed" | "worsening";
  readonly statusReason: string;
  readonly summary: string;
  readonly traceSourceLabel: string;
  readonly untracedAutopilotRuns: number;
  readonly unreviewedRepairedCommandTraces: number;
}

export interface TownRunReplayFrame {
  readonly actor: "autopilot" | "manual" | "planner" | "operator";
  readonly commandSummary?: string;
  readonly cumulativeResourceDelta: number;
  readonly cumulativeResourceLabel: string;
  readonly cumulativeStressDelta: number;
  readonly cumulativeStressLabel: string;
  readonly decisionSummary?: string;
  readonly historyId: string;
  readonly isSelected: boolean;
  readonly label: string;
  readonly resourceDelta: number;
  readonly resourceLabel: string;
  readonly stressDelta: number;
  readonly stressLabel: string;
  readonly tick: number;
  readonly traceCoverageLabel?: string;
  readonly traceCoverageTone?: "empty" | "ready" | "watch";
  readonly verdict: TownBranchHistoryEntry["verdict"];
}

export interface TownTimelineAuditEvent {
  readonly detail: string;
  readonly focusHistoryId?: string;
  readonly id: string;
  readonly kind: "evidence" | "guard" | "quality" | "run" | "timeline";
  readonly meta: string;
  readonly severity: "good" | "info" | "warn";
  readonly tick?: number;
  readonly title: string;
}

export interface TownTimelineAuditSummary {
  readonly evidenceWarnEvents: number;
  readonly goodEvents: number;
  readonly infoEvents: number;
  readonly qualityWarnEvents: number;
  readonly risk: TownTimelineAuditEvent["severity"];
  readonly summary: string;
  readonly title: string;
  readonly totalEvents: number;
  readonly warnEvents: number;
}

export interface TownTimelineAuditQueueSummary {
  readonly detail: string;
  readonly label: string;
  readonly openItems: number;
  readonly tone: "good" | "info" | "warn";
}

export interface TownTimelineAuditQueueFocus {
  readonly filter: Extract<TownTimelineAuditFilter, "evidence" | "quality">;
  readonly historyId: string;
  readonly label: string;
}

export interface TownTimelineAuditQueueActionResult {
  readonly filter: TownTimelineAuditFilter;
  readonly historyId: string;
  readonly isQueueClear: boolean;
  readonly label: string;
}

export interface TownTimelineAuditQueueActionSummary {
  readonly detail: string;
  readonly label: string;
  readonly tone: "good" | "info";
}

export interface TownTimelineAuditQueueDrainStep {
  readonly actionId: Extract<TownTimelineAuditProgressAction["id"], "repair" | "review">;
  readonly filter: Extract<TownTimelineAuditFilter, "evidence" | "quality">;
  readonly historyId: string;
  readonly label: string;
}

export interface TownTimelineAuditQueueDrainPlan {
  readonly currentBatch: readonly TownTimelineAuditQueueDrainStep[];
  readonly currentBatchDetail: string;
  readonly detail: string;
  readonly firstStep?: TownTimelineAuditQueueDrainStep;
  readonly label: string;
  readonly openItems: number;
  readonly steps: readonly TownTimelineAuditQueueDrainStep[];
  readonly tone: "good" | "info" | "warn";
}

export interface TownTimelineAuditQueueDrainAction {
  readonly detail: string;
  readonly isEnabled: boolean;
  readonly label: string;
  readonly tone: "disabled" | "ready";
}

export interface TownTimelineAuditQueueDrainBatchReadiness {
  readonly detail: string;
  readonly isBatchReady: boolean;
  readonly label: string;
  readonly tone: "idle" | "ready";
}

export interface TownTimelineAuditQueueDrainBatchScope {
  readonly batchItems: number;
  readonly coverageLabel: string;
  readonly detail: string;
  readonly label: string;
  readonly phase: "empty" | TownTimelineAuditQueueDrainStep["actionId"];
  readonly totalItems: number;
  readonly tone: "good" | "info" | "warn";
}

export interface TownTimelineAuditQueueDrainThroughputSummary {
  readonly batchWindow: number;
  readonly detail: string;
  readonly label: string;
  readonly remainingSteps: number;
  readonly tone: "good" | "info" | "warn";
}

export interface TownTimelineAuditQueueDrainPhaseTransitionSummary {
  readonly detail: string;
  readonly label: string;
  readonly nextPhase: "clear" | "idle" | TownTimelineAuditQueueDrainStep["actionId"];
  readonly nextStepId?: string;
  readonly tone: "good" | "info" | "warn";
}

export interface TownTimelineAuditQueueDrainSchedulerGate {
  readonly detail: string;
  readonly label: string;
  readonly state: "idle" | "open" | "review";
  readonly tone: "good" | "info" | "warn";
}

export interface TownTimelineAuditQueueDrainButtonAffordance {
  readonly detail: string;
  readonly isEnabled: boolean;
  readonly label: string;
  readonly title: string;
  readonly tone: "disabled" | "ready" | "review";
}

export interface TownTimelineAuditQueueDrainNextOutcome {
  readonly detail: string;
  readonly filter?: TownTimelineAuditFilter;
  readonly historyId?: string;
  readonly label: string;
  readonly tone: "good" | "info" | "warn";
}

export interface TownTimelineAuditQueueDrainControllerSnapshot {
  readonly action: TownTimelineAuditQueueDrainAction;
  readonly batchReadiness: TownTimelineAuditQueueDrainBatchReadiness;
  readonly batchScope: TownTimelineAuditQueueDrainBatchScope;
  readonly button: TownTimelineAuditQueueDrainButtonAffordance;
  readonly nextOutcome: TownTimelineAuditQueueDrainNextOutcome;
  readonly phaseTransition: TownTimelineAuditQueueDrainPhaseTransitionSummary;
  readonly plan: TownTimelineAuditQueueDrainPlan;
  readonly schedulerGate: TownTimelineAuditQueueDrainSchedulerGate;
  readonly signal: TownDecisionSignal;
  readonly throughput: TownTimelineAuditQueueDrainThroughputSummary;
}

export interface TownTimelineAuditGuidance {
  readonly detail: string;
  readonly recommendedFilter: TownTimelineAuditFilter;
  readonly severity: TownTimelineAuditEvent["severity"];
  readonly title: string;
}

export interface TownTimelineAuditFocusSummary {
  readonly actionLabel: string;
  readonly detail: string;
  readonly eventId?: string;
  readonly focusHistoryId?: string;
  readonly title: string;
}

export interface TownTimelineAuditFocusStatus {
  readonly detail: string;
  readonly state: "active" | "none" | "pending";
  readonly title: string;
}

export interface TownTimelineAuditOutcome {
  readonly detail: string;
  readonly severity: TownTimelineAuditEvent["severity"];
  readonly title: string;
}

export interface TownTimelineAuditOutcomeStep {
  readonly id: string;
  readonly label: string;
}

export interface TownTimelineAuditOutcomeStepState extends TownTimelineAuditOutcomeStep {
  readonly state: "current" | "done" | "next";
}

export interface TownTimelineAuditOutcomeProgress {
  readonly currentLabel: string;
  readonly currentStepId?: string;
  readonly doneLabel: string;
  readonly doneSteps: number;
  readonly label: string;
  readonly ratio: number;
  readonly totalSteps: number;
}

export interface TownTimelineAuditProgressAction {
  readonly id: "advance" | "compare" | "complete_trace" | "repair" | "replay" | "review";
  readonly label: string;
}

export interface TownTimelineAuditProgressActionAvailability extends TownTimelineAuditProgressAction {
  readonly disabledReason?: string;
  readonly effect: string;
  readonly isEnabled: boolean;
  readonly tone: "blocked" | "ready";
}

export interface TownTimelineAuditProgressActionSummary {
  readonly blockedActions: number;
  readonly label: string;
  readonly primaryActionDetail: string;
  readonly primaryActionLabel: string;
  readonly readyActions: number;
  readonly tone: "blocked" | "empty" | "ready";
  readonly totalActions: number;
}

export interface TownTimelineRepairStatus {
  readonly detail: string;
  readonly isSelectedRepaired: boolean;
  readonly remainingGaps: number;
  readonly title: string;
  readonly tone: "good" | "info" | "warn";
}

export interface TownTimelineAutomationGuard {
  readonly reason: string;
  readonly state: "clear" | "hold";
}

export interface TownTimelineGuardHoldSummary {
  readonly nextAction: string;
  readonly reason: string;
  readonly signal: TownDecisionSignal;
  readonly title: string;
}

export function summarizeTownRunTimeline(history: readonly TownBranchHistoryEntry[]): TownRunTimelineSummary {
  if (!history.length) {
    return {
      autopilotRuns: 0,
      autopilotCommandTracedRuns: 0,
      authorityLabel: "0 backend ledger / 0 client projection",
      backendLedgerRuns: 0,
      clientProjectionRuns: 0,
      commandCoverageLabel: "0 / 0 command traces",
      commandTracedRuns: 0,
      impactedResidentSamples: 0,
      improvedRuns: 0,
      netResourceDelta: 0,
      netResidentServiceNeedDelta: 0,
      netResidentStressDelta: 0,
      nextAction: "Execute one preview-backed branch to start the replay evidence trail.",
      netStressDelta: 0,
      planCommandTraces: 0,
      repairedCommandTraces: 0,
      reviewedRepairedCommandTraces: 0,
      runs: 0,
      status: "empty",
      statusReason: "Run at least one branch to classify the timeline.",
      summary: "No executed branches yet.",
      traceSourceLabel: "0 plan / 0 repair",
      untracedAutopilotRuns: 0,
      unreviewedRepairedCommandTraces: 0
    };
  }

  const netStressDelta = round(history.reduce((sum, entry) => sum + entry.stressDelta, 0));
  const netResourceDelta = round(history.reduce((sum, entry) => sum + entry.resourceDelta, 0));
  const netResidentStressDelta = round(history.reduce((sum, entry) => sum + entryResidentStressDelta(entry), 0));
  const netResidentServiceNeedDelta = round(history.reduce((sum, entry) => sum + entryResidentServiceNeedDelta(entry), 0));
  const impactedResidentSamples = impactedResidentCount(history);
  const improvedRuns = history.filter((entry) => entry.verdict === "improved").length;
  const autopilotRuns = history.filter((entry) => entry.decisionTrace?.actor === "autopilot").length;
  const backendLedgerRuns = history.filter((entry) => entry.commitAuthority === "backend_ledger").length;
  const clientProjectionRuns = history.filter((entry) => entry.commitAuthority === "client_projection").length;
  const commandTracedRuns = history.filter((entry) => entry.decisionTrace?.command).length;
  const autopilotCommandTracedRuns = history.filter((entry) => entry.decisionTrace?.actor === "autopilot" && entry.decisionTrace.command).length;
  const planCommandTraces = history.filter((entry) => entry.decisionTrace?.command?.source === "execution_plan").length;
  const repairedCommandTraces = history.filter((entry) => entry.decisionTrace?.command?.source === "history_repair").length;
  const reviewedRepairedCommandTraces = history.filter((entry) => entry.decisionTrace?.command?.source === "history_repair" && entry.decisionTrace.command.provenanceReviewed).length;
  const unreviewedRepairedCommandTraces = repairedCommandTraces - reviewedRepairedCommandTraces;
  const untracedAutopilotRuns = autopilotRuns - autopilotCommandTracedRuns;
  const latestTick = Math.max(...history.map((entry) => entry.tickTo));
  const status = timelineStatus(netStressDelta, netResidentStressDelta, netResidentServiceNeedDelta, netResourceDelta, improvedRuns, history.length);
  const statusReason = timelineStatusReason(status, netStressDelta, netResidentStressDelta, netResidentServiceNeedDelta, netResourceDelta, improvedRuns, history.length);
  const nextAction = timelineNextAction(status, netStressDelta, netResidentStressDelta, netResidentServiceNeedDelta, netResourceDelta, improvedRuns, history.length, untracedAutopilotRuns);

  return {
    autopilotRuns,
    autopilotCommandTracedRuns,
    authorityLabel: `${backendLedgerRuns} backend ledger / ${clientProjectionRuns} client projection`,
    backendLedgerRuns,
    clientProjectionRuns,
    commandCoverageLabel: `${commandTracedRuns} / ${history.length} command trace${history.length === 1 ? "" : "s"}`,
    commandTracedRuns,
    impactedResidentSamples,
    improvedRuns,
    latestTick,
    netResourceDelta,
    netResidentServiceNeedDelta,
    netResidentStressDelta,
    nextAction,
    netStressDelta,
    planCommandTraces,
    repairedCommandTraces,
    reviewedRepairedCommandTraces,
    runs: history.length,
    status,
    statusReason,
    summary: `${history.length} run${history.length === 1 ? "" : "s"} through tick ${latestTick}, net stress ${formatSigned(netStressDelta)}, residents ${formatSigned(netResidentStressDelta)}, resources ${formatSigned(netResourceDelta)}.`,
    traceSourceLabel: `${planCommandTraces} plan / ${repairedCommandTraces} repair`,
    untracedAutopilotRuns,
    unreviewedRepairedCommandTraces
  };
}

export function townTimelineAutomationGuard(summary: TownRunTimelineSummary): TownTimelineAutomationGuard {
  if (summary.untracedAutopilotRuns > 0) {
    return {
      reason: "Autopilot command trace coverage is incomplete; hold automation until execution evidence is repaired.",
      state: "hold"
    };
  }
  if (summary.status === "worsening") {
    return {
      reason: "Timeline is worsening; pause automated execution.",
      state: "hold"
    };
  }
  if (summary.status === "mixed" && summary.netResourceDelta < -0.05) {
    return {
      reason: "Resource cost is unstable; hold autopilot until a cheaper branch is tested.",
      state: "hold"
    };
  }
  return {
    reason: "Timeline guard is clear.",
    state: "clear"
  };
}

export function townTimelineGuardSignal(guard: TownTimelineAutomationGuard): TownDecisionSignal {
  return {
    label: "Guard",
    tone: guard.state === "hold" ? "warn" : "good",
    value: guard.state
  };
}

export function townTimelineAuthoritySignal(summary: TownRunTimelineSummary): TownDecisionSignal {
  if (summary.runs === 0) {
    return {
      label: "Authority",
      tone: "neutral",
      value: "empty"
    };
  }
  if (summary.backendLedgerRuns === summary.runs) {
    return {
      label: "Authority",
      tone: "good",
      value: "backend-ledger"
    };
  }
  if (summary.clientProjectionRuns === summary.runs) {
    return {
      label: "Authority",
      tone: "warn",
      value: "client-projection"
    };
  }
  return {
    label: "Authority",
    tone: "warn",
    value: "mixed-authority"
  };
}

export function townTimelineTraceQualitySignal(summary: TownRunTimelineSummary): TownDecisionSignal {
  if (summary.commandTracedRuns === 0) {
    return {
      label: "Trace quality",
      tone: summary.runs > 0 ? "warn" : "neutral",
      value: "none"
    };
  }
  if (summary.unreviewedRepairedCommandTraces > summary.planCommandTraces) {
    return {
      label: "Trace quality",
      tone: "warn",
      value: "repair-heavy"
    };
  }
  if (summary.repairedCommandTraces > 0) {
    return {
      label: "Trace quality",
      tone: "neutral",
      value: "mixed-source"
    };
  }
  return {
    label: "Trace quality",
    tone: "good",
    value: "plan-backed"
  };
}

export function summarizeTownTimelineAuditQueue(summary: TownRunTimelineSummary): TownTimelineAuditQueueSummary {
  const openItems = summary.untracedAutopilotRuns + summary.unreviewedRepairedCommandTraces;
  if (openItems > 0) {
    return {
      detail: `${summary.untracedAutopilotRuns} evidence repair / ${summary.unreviewedRepairedCommandTraces} provenance review`,
      label: `${openItems} audit item${openItems === 1 ? "" : "s"} open`,
      openItems,
      tone: "warn"
    };
  }
  if (summary.runs > 0) {
    return {
      detail: "Evidence repair and provenance review queues are clear.",
      label: "Audit queue clear",
      openItems: 0,
      tone: "good"
    };
  }
  return {
    detail: "Run one branch to start the audit queue.",
    label: "Audit queue empty",
    openItems: 0,
    tone: "info"
  };
}

export function townTimelineAuditQueueSignal(queue: TownTimelineAuditQueueSummary): TownDecisionSignal {
  return {
    label: "Audit queue",
    tone: queue.tone === "info" ? "neutral" : queue.tone,
    value: queue.openItems > 0 ? `${queue.openItems} open` : queue.tone === "good" ? "clear" : "empty"
  };
}

export function townTimelineGuardHoldLabel(guard: TownTimelineAutomationGuard): string | undefined {
  return guard.state === "hold" ? guard.reason : undefined;
}

export function townTimelineGuardHoldSummary(
  guard: TownTimelineAutomationGuard,
  summary: TownRunTimelineSummary
): TownTimelineGuardHoldSummary | undefined {
  if (guard.state !== "hold") return undefined;
  return {
    nextAction: summary.nextAction,
    reason: guard.reason,
    signal: townTimelineGuardSignal(guard),
    title: "Automation held"
  };
}

export function buildTownTimelineAuditEvents(
  history: readonly TownBranchHistoryEntry[],
  summary: TownRunTimelineSummary,
  guard: TownTimelineAutomationGuard
): readonly TownTimelineAuditEvent[] {
  const events: TownTimelineAuditEvent[] = [];
  if (summary.runs > 0) {
    events.push({
      detail: summary.statusReason,
      id: `timeline-${summary.latestTick ?? "empty"}`,
      kind: "timeline",
      meta: summary.summary,
      severity: timelineAuditSeverity(summary.status),
      tick: summary.latestTick,
      title: `Timeline ${summary.status}`
    });
  }
  const authoritySignal = townTimelineAuthoritySignal(summary);
  if (summary.clientProjectionRuns > 0) {
    events.push({
      detail: "One or more executed branches came from client projection; confirm backend ledger authority before raising automation speed.",
      id: `authority-${summary.latestTick ?? "empty"}`,
      kind: "guard",
      meta: `${authoritySignal.label}: ${authoritySignal.value} / ${summary.authorityLabel}`,
      severity: "warn",
      tick: summary.latestTick,
      title: "Commit authority review"
    });
  }

  const holdSummary = townTimelineGuardHoldSummary(guard, summary);
  if (holdSummary) {
    events.push({
      detail: `${holdSummary.reason} ${holdSummary.nextAction}`,
      id: `guard-${summary.latestTick ?? "empty"}`,
      kind: "guard",
      meta: `${holdSummary.signal.label}: ${holdSummary.signal.value}`,
      severity: "warn",
      tick: summary.latestTick,
      title: holdSummary.title
    });
  }
  for (const entry of untracedAutopilotEntries(history)) {
    events.push({
      detail: `${entry.actionTitle} is missing command trace evidence.`,
      focusHistoryId: entry.id,
      id: `evidence-${entry.id}`,
      kind: "evidence",
      meta: `${summary.autopilotCommandTracedRuns} / ${summary.autopilotRuns} autopilot command traces`,
      severity: "warn",
      tick: entry.tickTo,
      title: "Command trace gap"
    });
  }
  const traceQualitySignal = townTimelineTraceQualitySignal(summary);
  if (traceQualitySignal.value === "repair-heavy") {
    const latestRepairedEntry = unreviewedRepairedCommandTraceEntries(history)[0];
    events.push({
      detail: "Most command traces were reconstructed from history repair; review provenance before increasing automation speed.",
      focusHistoryId: latestRepairedEntry?.id,
      id: `quality-${summary.latestTick ?? "empty"}`,
      kind: "quality",
      meta: summary.traceSourceLabel,
      severity: "warn",
      tick: summary.latestTick,
      title: "Trace quality review"
    });
  }
  for (const entry of decisionTraceQualityGapEntries(history)) {
    events.push({
      detail: decisionTraceQualityGapDetail(entry),
      focusHistoryId: entry.id,
      id: `quality-trace-${entry.id}`,
      kind: "quality",
      meta: decisionTraceQualityGapMeta(entry),
      severity: "warn",
      tick: entry.tickTo,
      title: decisionTraceQualityGapTitle(entry)
    });
  }

  return [
    ...events,
    ...[...history]
      .sort((left, right) => right.tickTo - left.tickTo)
      .slice(0, 4)
      .map((entry) => ({
        detail: runAuditDetail(entry),
        focusHistoryId: entry.id,
        id: `run-${entry.id}`,
        kind: "run" as const,
        meta: `Tick ${entry.tickFrom} -> ${entry.tickTo} / stress ${formatSigned(entry.stressDelta)} / resources ${formatSigned(entry.resourceDelta)}`,
        severity: verdictAuditSeverity(entry.verdict),
        tick: entry.tickTo,
        title: entry.actionTitle
      }))
  ];
}

function untracedAutopilotEntries(history: readonly TownBranchHistoryEntry[]): readonly TownBranchHistoryEntry[] {
  return [...history]
    .filter((entry) => entry.decisionTrace?.actor === "autopilot" && !entry.decisionTrace.command)
    .sort((left, right) => right.tickTo - left.tickTo);
}

function unreviewedRepairedCommandTraceEntries(history: readonly TownBranchHistoryEntry[]): readonly TownBranchHistoryEntry[] {
  return [...history]
    .filter((entry) => entry.decisionTrace?.command?.source === "history_repair" && !entry.decisionTrace.command.provenanceReviewed)
    .sort((left, right) => right.tickTo - left.tickTo);
}

function decisionTraceQualityGapEntries(history: readonly TownBranchHistoryEntry[]): readonly TownBranchHistoryEntry[] {
  return [...history]
    .filter((entry) => {
      const signals = entry.decisionTrace?.signals;
      if (!signals?.length) return false;
      const summary = summarizeTownDecisionTraceSignals(signals);
      return summary.tone !== "ready" || !signals.some((signal) => signal.label === "Maintenance");
    })
    .sort((left, right) => right.tickTo - left.tickTo);
}

function decisionTraceQualityGapDetail(entry: TownBranchHistoryEntry): string {
  const signals = entry.decisionTrace?.signals ?? [];
  const summary = summarizeTownDecisionTraceSignals(signals);
  if (summary.tone === "ready") {
    return `${entry.actionTitle} explains the core decision trace but is missing maintenance state.`;
  }
  return `${entry.actionTitle} decision trace is missing ${summary.missingLabels.join(", ")}.`;
}

function decisionTraceQualityGapMeta(entry: TownBranchHistoryEntry): string {
  const signals = entry.decisionTrace?.signals ?? [];
  const summary = summarizeTownDecisionTraceSignals(signals);
  return summary.tone === "ready" ? "Maintenance missing" : summary.detail;
}

function decisionTraceQualityGapTitle(entry: TownBranchHistoryEntry): string {
  const signals = entry.decisionTrace?.signals ?? [];
  return summarizeTownDecisionTraceSignals(signals).tone === "ready" ? "Maintenance trace gap" : "Decision trace gap";
}

function runAuditDetail(entry: TownBranchHistoryEntry): string {
  if (!entry.decisionTrace) return `Executed branch ended ${entry.verdict}.`;
  const command = entry.decisionTrace.command;
  if (!command) return `${entry.decisionTrace.actor}: ${entry.decisionTrace.reason}`;
  const commandState = command.isExecutable ? "executed" : "blocked";
  return `${entry.decisionTrace.actor}: ${entry.decisionTrace.reason} / command ${commandState} (${commandSourceLabel(command)}): ${command.label}`;
}

export function summarizeTownTimelineAuditEvents(events: readonly TownTimelineAuditEvent[]): TownTimelineAuditSummary {
  const warnEvents = events.filter((event) => event.severity === "warn").length;
  const evidenceWarnEvents = events.filter((event) => event.kind === "evidence" && event.severity === "warn").length;
  const qualityWarnEvents = events.filter((event) => event.kind === "quality" && event.severity === "warn").length;
  const goodEvents = events.filter((event) => event.severity === "good").length;
  const infoEvents = events.length - warnEvents - goodEvents;
  const risk = warnEvents > 0 ? "warn" : goodEvents > 0 ? "good" : "info";
  return {
    evidenceWarnEvents,
    goodEvents,
    infoEvents,
    qualityWarnEvents,
    risk,
    summary: auditSummaryText(events.length, warnEvents, infoEvents, goodEvents, evidenceWarnEvents),
    title: auditSummaryTitle(events.length, warnEvents, evidenceWarnEvents),
    totalEvents: events.length,
    warnEvents
  };
}

export function filterTownTimelineAuditEvents(
  events: readonly TownTimelineAuditEvent[],
  filter: TownTimelineAuditFilter
): readonly TownTimelineAuditEvent[] {
  if (filter === "all") return events;
  if (filter === "evidence") return events.filter((event) => event.kind === "evidence");
  if (filter === "quality") return events.filter((event) => event.kind === "quality");
  return events.filter((event) => event.severity === filter);
}

export function townTimelineAuditGuidance(
  summary: TownTimelineAuditSummary,
  filter: TownTimelineAuditFilter,
  visibleEvents: readonly TownTimelineAuditEvent[]
): TownTimelineAuditGuidance {
  if (summary.totalEvents === 0) {
    return {
      detail: "Execute a branch to generate the first timeline audit events.",
      recommendedFilter: "all",
      severity: "info",
      title: "Start audit trail"
    };
  }
  if (!visibleEvents.length) {
    return {
      detail: `No ${filter} events are visible; switch to All to recover the full trail.`,
      recommendedFilter: "all",
      severity: "info",
      title: "Filter is empty"
    };
  }
  if (visibleEvents.some((event) => event.kind === "evidence" && event.severity === "warn")) {
    return {
      detail: "Command trace evidence is missing; focus the evidence gap before resuming automation.",
      recommendedFilter: "evidence",
      severity: "warn",
      title: "Repair evidence first"
    };
  }
  if (visibleEvents.some((event) => event.kind === "quality" && event.severity === "warn")) {
    const qualityEvent = visibleEvents.find((event) => event.kind === "quality" && event.severity === "warn");
    return {
      detail: qualityGuidanceDetail(qualityEvent),
      recommendedFilter: "quality",
      severity: "warn",
      title: qualityGuidanceTitle(qualityEvent)
    };
  }
  if (summary.warnEvents > 0 && filter !== "warn") {
    return {
      detail: "Warning events exist; review them before advancing automation.",
      recommendedFilter: "warn",
      severity: "warn",
      title: "Review warnings first"
    };
  }
  if (filter === "warn") {
    return {
      detail: "Inspect each warning, then jump into the related run before resuming autopilot.",
      recommendedFilter: "warn",
      severity: "warn",
      title: "Warning review active"
    };
  }
  return {
    detail: "Audit view is stable; continue replaying runs or compare the next branch.",
    recommendedFilter: "all",
    severity: summary.risk,
    title: "Audit ready"
  };
}

export function nextTownTimelineAuditFocus(
  allEvents: readonly TownTimelineAuditEvent[],
  visibleEvents: readonly TownTimelineAuditEvent[],
  guidance: TownTimelineAuditGuidance
): TownTimelineAuditEvent | undefined {
  return focusableAuditEvent(filterTownTimelineAuditEvents(allEvents, guidance.recommendedFilter))
    ?? focusableAuditEvent(visibleEvents)
    ?? focusableAuditEvent(allEvents);
}

export function summarizeTownTimelineAuditFocus(event: TownTimelineAuditEvent | undefined): TownTimelineAuditFocusSummary {
  if (!event?.focusHistoryId) {
    return {
      actionLabel: "Focus",
      detail: "No focusable run is available in this audit window.",
      title: "No focus target"
    };
  }
  return {
    actionLabel: auditFocusActionLabel(event),
    detail: `${event.kind} / ${event.meta}`,
    eventId: event.id,
    focusHistoryId: event.focusHistoryId,
    title: `Next focus: ${event.title}`
  };
}

function auditFocusActionLabel(event: TownTimelineAuditEvent): string {
  if (event.kind === "evidence") return "Focus evidence";
  if (event.kind === "quality") return "Focus quality";
  return event.severity === "warn" ? "Focus risk" : "Focus run";
}

export function townTimelineAuditFocusStatus(
  focus: TownTimelineAuditFocusSummary,
  selectedHistoryId: string | undefined
): TownTimelineAuditFocusStatus {
  if (!focus.focusHistoryId) {
    return {
      detail: "There is no run target to inspect yet.",
      state: "none",
      title: "No focus target"
    };
  }
  if (selectedHistoryId === focus.focusHistoryId) {
    return {
      detail: "The recommended audit target is selected.",
      state: "active",
      title: "Focus selected"
    };
  }
  return {
    detail: "Use Focus to jump into the recommended run.",
    state: "pending",
    title: "Focus pending"
  };
}

export function townTimelineAuditOutcome(
  focus: TownTimelineAuditEvent | undefined,
  status: TownTimelineAuditFocusStatus
): TownTimelineAuditOutcome {
  if (status.state === "none") {
    return {
      detail: "Create or select a run before closing the audit loop.",
      severity: "info",
      title: "No audit action"
    };
  }
  if (status.state === "pending") {
    return {
      detail: "Focus the recommended run before deciding whether to advance, replay, or hold.",
      severity: "info",
      title: "Focus first"
    };
  }
  if (focus?.kind === "evidence") {
    return {
      detail: "Keep automation held, replay the selected run, then repair the missing command trace evidence.",
      severity: "warn",
      title: "Repair evidence"
    };
  }
  if (focus?.kind === "quality") {
    if (focus.title === "Maintenance trace gap") {
      return {
        detail: "Focus the selected run, inspect its trace, then apply the derivable Maintenance signal before increasing automation speed.",
        severity: "warn",
        title: "Complete maintenance trace"
      };
    }
    if (focus.title === "Decision trace gap") {
      return {
        detail: "Focus the selected run, inspect its missing decision signals, then apply derived trace signals before resuming automation.",
        severity: "warn",
        title: "Complete decision trace"
      };
    }
    return {
      detail: "Review the repaired command trace provenance before increasing automation speed.",
      severity: "warn",
      title: "Review provenance"
    };
  }
  if (focus?.severity === "warn") {
    return {
      detail: "Keep automation held, replay the selected run, then compare a conservative branch.",
      severity: "warn",
      title: "Resolve warning"
    };
  }
  return {
    detail: "Replay or compare the selected run, then continue with the next branch.",
    severity: focus?.severity ?? "info",
    title: "Continue review"
  };
}

export function townTimelineAuditOutcomeSteps(outcome: TownTimelineAuditOutcome): readonly TownTimelineAuditOutcomeStep[] {
  if (outcome.title === "Repair evidence") {
    return [
      { id: "hold", label: "Keep automation held" },
      { id: "replay", label: "Replay selected run" },
      { id: "repair", label: "Repair command trace" }
    ];
  }
  if (outcome.title === "Resolve warning") {
    return [
      { id: "hold", label: "Keep automation held" },
      { id: "replay", label: "Replay selected run" },
      { id: "compare", label: "Compare conservative branch" }
    ];
  }
  if (outcome.title === "Review provenance") {
    return [
      { id: "focus", label: "Focus repaired run" },
      { id: "review", label: "Review command provenance" },
      { id: "compare", label: "Compare plan-backed branch" }
    ];
  }
  if (outcome.title === "Complete maintenance trace") {
    return [
      { id: "focus", label: "Focus maintenance gap" },
      { id: "inspect", label: "Inspect trace detail" },
      { id: "complete", label: "Apply Maintenance signal" }
    ];
  }
  if (outcome.title === "Complete decision trace") {
    return [
      { id: "focus", label: "Focus trace gap" },
      { id: "inspect", label: "Inspect missing signals" },
      { id: "complete", label: "Apply derived signals" }
    ];
  }
  if (outcome.title === "Focus first") {
    return [
      { id: "focus", label: "Focus recommended run" },
      { id: "inspect", label: "Inspect detail" },
      { id: "decide", label: "Choose hold or advance" }
    ];
  }
  if (outcome.title === "Continue review") {
    return [
      { id: "replay", label: "Replay selected run" },
      { id: "compare", label: "Compare next branch" },
      { id: "advance", label: "Advance when stable" }
    ];
  }
  return [
    { id: "run", label: "Run one branch" },
    { id: "audit", label: "Generate audit trail" }
  ];
}

export function townTimelineAuditOutcomeStepStates(
  outcome: TownTimelineAuditOutcome,
  focusStatus: TownTimelineAuditFocusStatus
): readonly TownTimelineAuditOutcomeStepState[] {
  const steps = townTimelineAuditOutcomeSteps(outcome);
  const currentStepId = currentAuditOutcomeStepId(outcome, focusStatus);
  const currentIndex = steps.findIndex((step) => step.id === currentStepId);
  return steps.map((step, index) => ({
    ...step,
    state: currentIndex < 0 ? "next" : index < currentIndex ? "done" : index === currentIndex ? "current" : "next"
  }));
}

export function townTimelineAuditOutcomeProgress(
  steps: readonly TownTimelineAuditOutcomeStepState[]
): TownTimelineAuditOutcomeProgress {
  const currentStep = steps.find((step) => step.state === "current") ?? steps[0];
  const doneSteps = steps.filter((step) => step.state === "done").length;
  const currentIndex = currentStep ? steps.findIndex((step) => step.id === currentStep.id) : -1;
  const progressIndex = currentIndex < 0 ? 0 : currentIndex + 1;
  return {
    currentLabel: currentStep?.label ?? "No current step",
    currentStepId: currentStep?.id,
    doneLabel: `${doneSteps} done / ${steps.length} steps`,
    doneSteps,
    label: `${progressIndex} / ${steps.length}`,
    ratio: steps.length ? round(progressIndex / steps.length) : 0,
    totalSteps: steps.length
  };
}

function qualityGuidanceDetail(event: TownTimelineAuditEvent | undefined): string {
  if (event?.title === "Maintenance trace gap") {
    return "Maintenance trace state is missing; focus the run and apply the derivable maintenance signal.";
  }
  if (event?.title === "Decision trace gap") {
    return "Decision trace signals are incomplete; focus the run and apply derivable trace signals.";
  }
  return "Command trace provenance is repair-heavy; review quality before increasing automation speed.";
}

function qualityGuidanceTitle(event: TownTimelineAuditEvent | undefined): string {
  if (event?.title === "Maintenance trace gap") return "Complete maintenance trace";
  if (event?.title === "Decision trace gap") return "Complete decision trace";
  return "Review trace quality";
}

export function townTimelineAuditProgressActions(
  progress: TownTimelineAuditOutcomeProgress
): readonly TownTimelineAuditProgressAction[] {
  if (progress.currentStepId === "replay") return [{ id: "replay", label: "Replay" }];
  if (progress.currentStepId === "compare") return [{ id: "compare", label: "Compare" }];
  if (progress.currentStepId === "complete") return [{ id: "complete_trace", label: "Complete trace" }];
  if (progress.currentStepId === "repair") return [{ id: "repair", label: "Repair" }];
  if (progress.currentStepId === "review") return [{ id: "review", label: "Review" }];
  if (progress.currentStepId === "advance") return [{ id: "advance", label: "Advance" }];
  return [];
}

export function townTimelineAuditProgressActionAvailability(
  actions: readonly TownTimelineAuditProgressAction[],
  input: {
    readonly branchCount: number;
    readonly canAdvance: boolean;
    readonly completableTraceRuns?: number;
    readonly hasSelectedCommandTraceGap?: boolean;
    readonly isReplayPlaying: boolean;
    readonly replayFrameCount: number;
    readonly untracedAutopilotRuns?: number;
  }
): readonly TownTimelineAuditProgressActionAvailability[] {
  return actions.map((action) => {
    const disabledReason = timelineAuditProgressActionDisabledReason(action, input);
    return {
      ...action,
      disabledReason,
      effect: timelineAuditProgressActionEffect(action, input),
      isEnabled: !disabledReason,
      tone: disabledReason ? "blocked" : "ready"
    };
  });
}

export function summarizeTownTimelineRepairStatus(
  summary: TownRunTimelineSummary,
  selectedHistory?: TownBranchHistoryEntry
): TownTimelineRepairStatus {
  const hasSelectedCommand = selectedHistory?.decisionTrace?.actor === "autopilot" && Boolean(selectedHistory.decisionTrace.command);
  const hasSelectedGap = selectedHistory?.decisionTrace?.actor === "autopilot" && !selectedHistory.decisionTrace.command;
  if (summary.untracedAutopilotRuns > 0) {
    if (hasSelectedGap) {
      return {
        detail: "Selected automated run is still missing command trace evidence.",
        isSelectedRepaired: false,
        remainingGaps: summary.untracedAutopilotRuns,
        title: "Evidence repair selected",
        tone: "warn"
      };
    }
    if (hasSelectedCommand) {
      const gapVerb = summary.untracedAutopilotRuns === 1 ? "needs" : "need";
      return {
        detail: `${summary.untracedAutopilotRuns} command trace gap${summary.untracedAutopilotRuns === 1 ? "" : "s"} still ${gapVerb} repair.`,
        isSelectedRepaired: true,
        remainingGaps: summary.untracedAutopilotRuns,
        title: "Selected trace recovered",
        tone: "warn"
      };
    }
    return {
      detail: `${summary.untracedAutopilotRuns} automated run${summary.untracedAutopilotRuns === 1 ? "" : "s"} still need command trace repair.`,
      isSelectedRepaired: false,
      remainingGaps: summary.untracedAutopilotRuns,
      title: "Repair queue active",
      tone: "warn"
    };
  }
  if (hasSelectedCommand) {
    return {
      detail: "Selected automated run has command trace evidence; the audit can evaluate the next action.",
      isSelectedRepaired: true,
      remainingGaps: 0,
      title: "Selected trace verified",
      tone: "good"
    };
  }
  if (summary.runs > 0) {
    return {
      detail: "All automated command traces are covered in the current audit window.",
      isSelectedRepaired: false,
      remainingGaps: 0,
      title: "Evidence clear",
      tone: "good"
    };
  }
  return {
    detail: "Run one branch before evidence repair can be evaluated.",
    isSelectedRepaired: false,
    remainingGaps: 0,
    title: "No repair state",
    tone: "info"
  };
}

export function nextTownCommandTraceRepairTarget(
  history: readonly TownBranchHistoryEntry[],
  repairedHistoryId: string | undefined
): string | undefined {
  return [...history]
    .filter((entry) => entry.id !== repairedHistoryId)
    .filter((entry) => entry.decisionTrace?.actor === "autopilot" && !entry.decisionTrace.command)
    .sort((left, right) => right.tickTo - left.tickTo)[0]?.id;
}

export function nextTownCommandProvenanceReviewTarget(
  history: readonly TownBranchHistoryEntry[],
  reviewedHistoryId: string | undefined
): string | undefined {
  return unreviewedRepairedCommandTraceEntries(history)
    .filter((entry) => entry.id !== reviewedHistoryId)[0]?.id;
}

export function nextTownTimelineAuditQueueFocus(
  history: readonly TownBranchHistoryEntry[]
): TownTimelineAuditQueueFocus | undefined {
  const repairTargetId = nextTownCommandTraceRepairTarget(history, undefined);
  if (repairTargetId) {
    return {
      filter: "evidence",
      historyId: repairTargetId,
      label: "Repair evidence"
    };
  }

  const reviewTargetId = nextTownCommandProvenanceReviewTarget(history, undefined);
  if (reviewTargetId) {
    return {
      filter: "quality",
      historyId: reviewTargetId,
      label: "Review provenance"
    };
  }

  return undefined;
}

export function buildTownTimelineAuditQueueDrainPlan(
  history: readonly TownBranchHistoryEntry[]
): TownTimelineAuditQueueDrainPlan {
  const repairSteps = untracedAutopilotEntries(history).map((entry): TownTimelineAuditQueueDrainStep => ({
    actionId: "repair",
    filter: "evidence",
    historyId: entry.id,
    label: "Repair evidence"
  }));
  const reviewSteps = unreviewedRepairedCommandTraceEntries(history).map((entry): TownTimelineAuditQueueDrainStep => ({
    actionId: "review",
    filter: "quality",
    historyId: entry.id,
    label: "Review provenance"
  }));
  const steps = [...repairSteps, ...reviewSteps];
  const firstStep = steps[0];

  if (!steps.length) {
    return {
      currentBatch: [],
      currentBatchDetail: history.length ? "No drain batch is open." : "No drain batch until a branch runs.",
      detail: history.length ? "No audit queue drain steps are open." : "Run one branch to start a drain plan.",
      label: history.length ? "Drain plan clear" : "Drain plan empty",
      openItems: 0,
      steps,
      tone: history.length ? "good" : "info"
    };
  }

  const currentBatch = firstStep
    ? steps.filter((step) => step.actionId === firstStep.actionId)
    : [];
  return {
    currentBatch,
    currentBatchDetail: `${currentBatch.length} ${firstStep?.label ?? "drain"} step${currentBatch.length === 1 ? "" : "s"} can be handled before the next queue phase.`,
    detail: `${repairSteps.length} evidence repair / ${reviewSteps.length} provenance review; first ${firstStep?.label ?? "step"} ${firstStep?.historyId ?? "none"}.`,
    firstStep,
    label: `${steps.length} drain step${steps.length === 1 ? "" : "s"}`,
    openItems: steps.length,
    steps,
    tone: "warn"
  };
}

export function townTimelineAuditQueueDrainAction(
  plan: TownTimelineAuditQueueDrainPlan
): TownTimelineAuditQueueDrainAction {
  if (!plan.firstStep) {
    return {
      detail: plan.detail,
      isEnabled: false,
      label: "Drain next",
      tone: "disabled"
    };
  }
  return {
    detail: `${plan.firstStep.label} ${plan.firstStep.historyId}; ${plan.currentBatchDetail}`,
    isEnabled: true,
    label: "Drain next",
    tone: "ready"
  };
}

export function townTimelineAuditQueueDrainBatchReadiness(
  plan: TownTimelineAuditQueueDrainPlan
): TownTimelineAuditQueueDrainBatchReadiness {
  const firstStep = plan.firstStep;
  if (!firstStep || plan.currentBatch.length === 0) {
    return {
      detail: plan.currentBatchDetail,
      isBatchReady: false,
      label: "Batch idle",
      tone: "idle"
    };
  }
  return {
    detail: `${plan.currentBatch.length} ${firstStep.label} step${plan.currentBatch.length === 1 ? "" : "s"} staged; execute with Drain next one step at a time.`,
    isBatchReady: true,
    label: "Batch ready",
    tone: "ready"
  };
}

export function townTimelineAuditQueueDrainBatchScope(
  plan: TownTimelineAuditQueueDrainPlan
): TownTimelineAuditQueueDrainBatchScope {
  const firstStep = plan.firstStep;
  if (!firstStep || !plan.currentBatch.length) {
    return {
      batchItems: 0,
      coverageLabel: "0/0",
      detail: plan.currentBatchDetail,
      label: "Batch scope",
      phase: "empty",
      totalItems: plan.openItems,
      tone: plan.tone === "good" ? "good" : "info"
    };
  }
  return {
    batchItems: plan.currentBatch.length,
    coverageLabel: `${plan.currentBatch.length}/${plan.openItems}`,
    detail: `${firstStep.label} phase covers ${plan.currentBatch.length} of ${plan.openItems} open drain steps.`,
    label: "Batch scope",
    phase: firstStep.actionId,
    totalItems: plan.openItems,
    tone: plan.currentBatch.length === plan.openItems ? "good" : "warn"
  };
}

export function townTimelineAuditQueueDrainThroughputSummary(
  plan: TownTimelineAuditQueueDrainPlan
): TownTimelineAuditQueueDrainThroughputSummary {
  if (!plan.openItems) {
    return {
      batchWindow: 0,
      detail: plan.steps.length ? "Drain plan is complete." : plan.detail,
      label: "Drain throughput",
      remainingSteps: 0,
      tone: plan.tone === "good" ? "good" : "info"
    };
  }
  const hasNextPhase = plan.currentBatch.length < plan.openItems;
  return {
    batchWindow: plan.currentBatch.length,
    detail: `${plan.openItems} single-step drain action${plan.openItems === 1 ? "" : "s"} remain; current batch window ${plan.currentBatch.length}${hasNextPhase ? " before phase switch" : " covers all remaining steps"}.`,
    label: "Drain throughput",
    remainingSteps: plan.openItems,
    tone: hasNextPhase ? "warn" : "good"
  };
}

export function townTimelineAuditQueueDrainPhaseTransitionSummary(
  plan: TownTimelineAuditQueueDrainPlan
): TownTimelineAuditQueueDrainPhaseTransitionSummary {
  if (!plan.firstStep || !plan.currentBatch.length) {
    return {
      detail: plan.currentBatchDetail,
      label: "Phase transition",
      nextPhase: plan.openItems ? "idle" : "clear",
      tone: plan.tone === "good" ? "good" : "info"
    };
  }
  const nextPhaseStep = plan.steps[plan.currentBatch.length];
  if (!nextPhaseStep) {
    return {
      detail: "Current batch clears the drain plan.",
      label: "Phase transition",
      nextPhase: "clear",
      tone: "good"
    };
  }
  return {
    detail: `After current batch: ${nextPhaseStep.label} phase starts with ${nextPhaseStep.historyId}.`,
    label: "Phase transition",
    nextPhase: nextPhaseStep.actionId,
    nextStepId: nextPhaseStep.historyId,
    tone: "warn"
  };
}

export function townTimelineAuditQueueDrainSchedulerGate(input: {
  readonly action: TownTimelineAuditQueueDrainAction;
  readonly batch: TownTimelineAuditQueueDrainBatchReadiness;
  readonly transition: TownTimelineAuditQueueDrainPhaseTransitionSummary;
}): TownTimelineAuditQueueDrainSchedulerGate {
  if (!input.action.isEnabled || !input.batch.isBatchReady) {
    return {
      detail: input.action.detail,
      label: "Scheduler idle",
      state: "idle",
      tone: "info"
    };
  }
  if (input.transition.nextPhase !== "clear" && input.transition.nextPhase !== "idle") {
    return {
      detail: `${input.transition.detail} Continue one step, then review the phase switch.`,
      label: "Scheduler review",
      state: "review",
      tone: "warn"
    };
  }
  return {
    detail: "Current drain step can proceed within the active batch.",
    label: "Scheduler open",
    state: "open",
    tone: "good"
  };
}

export function townTimelineAuditQueueDrainButtonAffordance(input: {
  readonly action: TownTimelineAuditQueueDrainAction;
  readonly schedulerGate: TownTimelineAuditQueueDrainSchedulerGate;
}): TownTimelineAuditQueueDrainButtonAffordance {
  const tone = !input.action.isEnabled
    ? "disabled"
    : input.schedulerGate.state === "review"
      ? "review"
      : "ready";
  return {
    detail: `${input.action.detail} / ${input.schedulerGate.label}: ${input.schedulerGate.detail}`,
    isEnabled: input.action.isEnabled,
    label: input.action.label,
    title: input.schedulerGate.detail,
    tone
  };
}

export function townTimelineAuditQueueDrainNextOutcome(
  plan: TownTimelineAuditQueueDrainPlan,
  history: readonly TownBranchHistoryEntry[]
): TownTimelineAuditQueueDrainNextOutcome {
  const firstStep = plan.firstStep;
  if (!firstStep) {
    return {
      detail: plan.detail,
      label: "Drain outcome",
      tone: plan.tone === "good" ? "good" : "info"
    };
  }
  const result = townTimelineAuditQueueActionResult(firstStep.actionId, history, firstStep.historyId);
  if (result.isQueueClear) {
    return {
      detail: "Next drain step clears the audit queue.",
      filter: result.filter,
      historyId: result.historyId,
      label: "Drain outcome",
      tone: "good"
    };
  }
  return {
    detail: `Next drain step leads to ${result.label}: focus ${result.historyId} in ${result.filter}.`,
    filter: result.filter,
    historyId: result.historyId,
    label: "Drain outcome",
    tone: result.filter === "quality" ? "warn" : "info"
  };
}

export function townTimelineAuditQueueDrainControllerSignal(
  snapshot: Pick<TownTimelineAuditQueueDrainControllerSnapshot, "plan" | "schedulerGate">
): TownDecisionSignal {
  return {
    label: "Drain controller",
    tone: snapshot.schedulerGate.tone === "info" ? "neutral" : snapshot.schedulerGate.tone,
    value: snapshot.plan.openItems > 0
      ? `${snapshot.schedulerGate.state}:${snapshot.plan.openItems}`
      : snapshot.schedulerGate.state
  };
}

export function buildTownTimelineAuditQueueDrainControllerSnapshot(
  history: readonly TownBranchHistoryEntry[]
): TownTimelineAuditQueueDrainControllerSnapshot {
  const plan = buildTownTimelineAuditQueueDrainPlan(history);
  const action = townTimelineAuditQueueDrainAction(plan);
  const batchReadiness = townTimelineAuditQueueDrainBatchReadiness(plan);
  const batchScope = townTimelineAuditQueueDrainBatchScope(plan);
  const throughput = townTimelineAuditQueueDrainThroughputSummary(plan);
  const phaseTransition = townTimelineAuditQueueDrainPhaseTransitionSummary(plan);
  const schedulerGate = townTimelineAuditQueueDrainSchedulerGate({
    action,
    batch: batchReadiness,
    transition: phaseTransition
  });
  const button = townTimelineAuditQueueDrainButtonAffordance({
    action,
    schedulerGate
  });
  const nextOutcome = townTimelineAuditQueueDrainNextOutcome(plan, history);
  const signal = townTimelineAuditQueueDrainControllerSignal({
    plan,
    schedulerGate
  });
  return {
    action,
    batchReadiness,
    batchScope,
    button,
    nextOutcome,
    phaseTransition,
    plan,
    schedulerGate,
    signal,
    throughput
  };
}

export function townTimelineAuditQueueActionResult(
  actionId: Extract<TownTimelineAuditProgressAction["id"], "repair" | "review">,
  history: readonly TownBranchHistoryEntry[],
  completedHistoryId: string
): TownTimelineAuditQueueActionResult {
  if (actionId === "repair") {
    const nextRepairTargetId = nextTownCommandTraceRepairTarget(history, completedHistoryId);
    if (nextRepairTargetId) {
      return {
        filter: "evidence",
        historyId: nextRepairTargetId,
        isQueueClear: false,
        label: "Next evidence repair"
      };
    }
    return {
      filter: "quality",
      historyId: completedHistoryId,
      isQueueClear: false,
      label: "Review repaired provenance"
    };
  }

  const nextReviewTargetId = nextTownCommandProvenanceReviewTarget(history, completedHistoryId);
  if (nextReviewTargetId) {
    return {
      filter: "quality",
      historyId: nextReviewTargetId,
      isQueueClear: false,
      label: "Next provenance review"
    };
  }
  return {
    filter: "all",
    historyId: completedHistoryId,
    isQueueClear: true,
    label: "Audit queue clear"
  };
}

export function summarizeTownTimelineAuditQueueActionResult(
  result: TownTimelineAuditQueueActionResult | undefined
): TownTimelineAuditQueueActionSummary {
  if (!result) {
    return {
      detail: "No audit queue action has been applied in this session.",
      label: "Queue action",
      tone: "info"
    };
  }
  if (result.isQueueClear) {
    return {
      detail: "Queue is clear; automation can re-check readiness.",
      label: result.label,
      tone: "good"
    };
  }
  return {
    detail: `${result.label}: focus ${result.historyId} in ${result.filter}.`,
    label: "Queue next",
    tone: "info"
  };
}

export function summarizeTownTimelineAuditProgressActions(
  actions: readonly TownTimelineAuditProgressActionAvailability[]
): TownTimelineAuditProgressActionSummary {
  const readyActions = actions.filter((action) => action.isEnabled).length;
  const blockedActions = actions.length - readyActions;
  return {
    blockedActions,
    label: actions.length ? `${readyActions} ready / ${blockedActions} blocked` : "No SOP actions",
    primaryActionDetail: primaryProgressActionDetail(actions),
    primaryActionLabel: primaryProgressActionLabel(actions),
    readyActions,
    tone: actions.length === 0 ? "empty" : blockedActions > 0 ? "blocked" : "ready",
    totalActions: actions.length
  };
}

function primaryProgressActionLabel(actions: readonly TownTimelineAuditProgressActionAvailability[]): string {
  const primary = actions[0];
  if (!primary) return "No action";
  return `${primary.label} ${primary.isEnabled ? "ready" : "blocked"}`;
}

function primaryProgressActionDetail(actions: readonly TownTimelineAuditProgressActionAvailability[]): string {
  const primary = actions[0];
  if (!primary) return "No SOP action is available.";
  return primary.disabledReason ?? primary.effect;
}

export function buildTownRunReplayFrames(
  history: readonly TownBranchHistoryEntry[],
  selectedHistoryId?: string
): readonly TownRunReplayFrame[] {
  let cumulativeResourceDelta = 0;
  let cumulativeStressDelta = 0;
  return [...history]
    .sort((left, right) => left.tickTo - right.tickTo)
    .map((entry) => {
      cumulativeResourceDelta = round(cumulativeResourceDelta + entry.resourceDelta);
      cumulativeStressDelta = round(cumulativeStressDelta + entry.stressDelta);
      return {
        actor: entry.decisionTrace?.actor ?? "operator",
        commandSummary: replayCommandSummary(entry),
        cumulativeResourceDelta,
        cumulativeResourceLabel: formatSigned(cumulativeResourceDelta),
        cumulativeStressDelta,
        cumulativeStressLabel: formatSigned(cumulativeStressDelta),
        decisionSummary: replayDecisionSummary(entry),
        historyId: entry.id,
        isSelected: entry.id === selectedHistoryId,
        label: entry.actionTitle,
        resourceDelta: entry.resourceDelta,
        resourceLabel: formatSigned(entry.resourceDelta),
        stressDelta: entry.stressDelta,
        stressLabel: formatSigned(entry.stressDelta),
        tick: entry.tickTo,
        traceCoverageLabel: replayTraceCoverageLabel(entry),
        traceCoverageTone: replayTraceCoverageTone(entry),
        verdict: entry.verdict
      };
    });
}

function replayCommandSummary(entry: TownBranchHistoryEntry): string | undefined {
  const command = entry.decisionTrace?.command;
  if (!command) return undefined;
  const commandState = command.isExecutable ? "executed" : "blocked";
  return `command ${commandState} (${commandSourceLabel(command)}): ${command.label}`;
}

function replayDecisionSummary(entry: TownBranchHistoryEntry): string | undefined {
  const residentSignal = townResidentImpactSignal(entry);
  const careOutcomeSignal = townResidentCareOutcomeSignal(entry);
  const signals = [
    ...entry.decisionTrace?.signals ?? [],
    ...(residentSignal ? [residentSignal] : []),
    ...(careOutcomeSignal ? [careOutcomeSignal] : [])
  ];
  const summaries = ["Roadmap", "Run outcome", "Scheduler", "Maintenance", "Resident layer", "Resident impact", "Care outcome"]
    .map((label) => signals.find((signal) => signal.label === label))
    .filter((signal): signal is NonNullable<typeof signal> => Boolean(signal))
    .map((signal) => `${signal.label}: ${signal.value}`);
  return summaries.length ? summaries.join(" / ") : undefined;
}

function replayTraceCoverageLabel(entry: TownBranchHistoryEntry): string | undefined {
  const signals = entry.decisionTrace?.signals;
  if (!signals) return undefined;
  const summary = summarizeTownDecisionTraceSignals(signals);
  if (summary.tone === "ready" && !signals.some((signal) => signal.label === "Maintenance")) {
    return "Trace explained / Maintenance missing";
  }
  return summary.label;
}

function replayTraceCoverageTone(entry: TownBranchHistoryEntry): TownRunReplayFrame["traceCoverageTone"] {
  const signals = entry.decisionTrace?.signals;
  if (!signals) return undefined;
  const summary = summarizeTownDecisionTraceSignals(signals);
  if (summary.tone === "ready" && !signals.some((signal) => signal.label === "Maintenance")) return "watch";
  return summary.tone;
}

function commandSourceLabel(command: TownExecutionCommandTrace): string {
  if (command.source === "execution_plan") return "plan";
  return command.provenanceReviewed ? "repair reviewed" : "repair pending";
}

export function replayStepHistoryId(
  frames: readonly TownRunReplayFrame[],
  selectedHistoryId: string | undefined,
  direction: -1 | 1
): string | undefined {
  if (!frames.length) return undefined;
  const selectedIndex = frames.findIndex((frame) => frame.historyId === selectedHistoryId);
  if (selectedIndex < 0) return frames[0]?.historyId;
  const nextIndex = Math.min(Math.max(selectedIndex + direction, 0), frames.length - 1);
  return frames[nextIndex]?.historyId;
}

export function replayIntervalMsForSpeed(speed: TownReplaySpeed): number {
  if (speed === "slow") return 1400;
  if (speed === "fast") return 450;
  return 900;
}

function timelineAuditSeverity(status: TownRunTimelineSummary["status"]): TownTimelineAuditEvent["severity"] {
  if (status === "improving") return "good";
  if (status === "worsening") return "warn";
  return "info";
}

function verdictAuditSeverity(verdict: TownBranchHistoryEntry["verdict"]): TownTimelineAuditEvent["severity"] {
  if (verdict === "improved") return "good";
  if (verdict === "worse") return "warn";
  return "info";
}

function focusableAuditEvent(events: readonly TownTimelineAuditEvent[]): TownTimelineAuditEvent | undefined {
  return events.find((event) => event.focusHistoryId);
}

function currentAuditOutcomeStepId(outcome: TownTimelineAuditOutcome, focusStatus: TownTimelineAuditFocusStatus): string | undefined {
  if (outcome.title === "No audit action") return "run";
  if (focusStatus.state === "pending") return "focus";
  if (outcome.title === "Repair evidence") return "repair";
  if (outcome.title === "Review provenance") return "review";
  if (outcome.title === "Resolve warning") return "replay";
  if (outcome.title === "Continue review") return "replay";
  return undefined;
}

function timelineAuditProgressActionDisabledReason(
  action: TownTimelineAuditProgressAction,
  input: {
    readonly branchCount: number;
    readonly canAdvance: boolean;
    readonly completableTraceRuns?: number;
    readonly hasSelectedCommandTraceGap?: boolean;
    readonly isReplayPlaying: boolean;
    readonly replayFrameCount: number;
    readonly untracedAutopilotRuns?: number;
  }
): string | undefined {
  if (action.id === "replay") {
    if (input.replayFrameCount < 2) return "Need at least two replay frames.";
    if (input.isReplayPlaying) return "Replay is already running.";
    return undefined;
  }
  if (action.id === "compare") {
    return input.branchCount > 0 ? undefined : "No branch comparison rows are available.";
  }
  if (action.id === "repair") {
    return input.hasSelectedCommandTraceGap ? undefined : "Select the command trace gap run first.";
  }
  if (action.id === "review") {
    return undefined;
  }
  if (action.id === "complete_trace") {
    return input.completableTraceRuns && input.completableTraceRuns > 0
      ? undefined
      : "No derivable trace signals are available.";
  }
  if (input.untracedAutopilotRuns && input.untracedAutopilotRuns > 0) {
    return "Repair missing autopilot command traces before advancing.";
  }
  return input.canAdvance ? undefined : "Simulation cannot advance right now.";
}

function timelineAuditProgressActionEffect(
  action: TownTimelineAuditProgressAction,
  input: {
    readonly untracedAutopilotRuns?: number;
  }
): string {
  if (action.id === "replay") return "Open stress replay for the selected run.";
  if (action.id === "compare") return "Open branch comparison for the next decision.";
  if (action.id === "repair") {
    const count = input.untracedAutopilotRuns ?? 0;
    return count > 0
      ? `Open selected run detail to repair ${count} missing command trace${count === 1 ? "" : "s"}.`
      : "Open selected run detail to repair missing command evidence.";
  }
  if (action.id === "review") return "Open selected run detail to review repaired command provenance.";
  if (action.id === "complete_trace") return "Apply derivable trace signals to the current audit gap.";
  return "Advance the simulation by one tick.";
}

function auditSummaryTitle(totalEvents: number, warnEvents: number, evidenceWarnEvents: number): string {
  if (!totalEvents) return "No audit events";
  if (evidenceWarnEvents > 0) return "Evidence repair required";
  if (warnEvents > 0) return "Audit needs review";
  return "Audit clear";
}

function auditSummaryText(totalEvents: number, warnEvents: number, infoEvents: number, goodEvents: number, evidenceWarnEvents: number): string {
  if (!totalEvents) return "Run one branch to start the audit trail.";
  const evidenceText = evidenceWarnEvents > 0 ? ` / ${evidenceWarnEvents} evidence gap${evidenceWarnEvents === 1 ? "" : "s"}` : "";
  return `${totalEvents} events / ${warnEvents} warn / ${infoEvents} info / ${goodEvents} good${evidenceText}.`;
}

function timelineStatus(
  netStressDelta: number,
  netResidentStressDelta: number,
  netResidentServiceNeedDelta: number,
  netResourceDelta: number,
  improvedRuns: number,
  runs: number
): TownRunTimelineSummary["status"] {
  if ((netResidentStressDelta > 0.05 || netResidentServiceNeedDelta > 0.05) && improvedRuns < runs) return "worsening";
  if (netStressDelta < -0.05 && netResidentStressDelta <= 0.05 && netResidentServiceNeedDelta <= 0.05 && improvedRuns >= Math.ceil(runs / 2)) {
    return netResourceDelta < -0.05 ? "mixed" : "improving";
  }
  if (netStressDelta > 0.05 && improvedRuns < Math.ceil(runs / 2)) return "worsening";
  return "mixed";
}

function entryResidentStressDelta(entry: TownBranchHistoryEntry): number {
  return entry.residentCareEffectiveness?.stressDelta ?? entry.residentStressDelta ?? 0;
}

function entryResidentServiceNeedDelta(entry: TownBranchHistoryEntry): number {
  return entry.residentCareEffectiveness?.serviceNeedDelta ?? entry.residentServiceNeedDelta ?? 0;
}

function impactedResidentCount(history: readonly TownBranchHistoryEntry[]): number {
  const tracedResidentIds = new Set<string>();
  let backendOnlyAffectedTargets = 0;
  for (const entry of history) {
    const traceIds = entry.residentImpactTraces?.map((trace) => trace.id) ?? [];
    if (traceIds.length) {
      for (const id of traceIds) tracedResidentIds.add(id);
    } else {
      backendOnlyAffectedTargets += entry.residentCareEffectiveness?.affectedTargets ?? 0;
    }
  }
  return tracedResidentIds.size + backendOnlyAffectedTargets;
}

function timelineStatusReason(
  status: TownRunTimelineSummary["status"],
  netStressDelta: number,
  netResidentStressDelta: number,
  netResidentServiceNeedDelta: number,
  netResourceDelta: number,
  improvedRuns: number,
  runs: number
): string {
  if (status === "improving") {
    return "Town and resident pressure are falling across most executed branches.";
  }
  if (status === "worsening") {
    if (netResidentStressDelta > 0.05 || netResidentServiceNeedDelta > 0.05) {
      return "Resident pressure or service need is rising across the timeline.";
    }
    return "Stress is rising and too few executed branches improved the town.";
  }
  if (netStressDelta < -0.05 && improvedRuns >= Math.ceil(runs / 2) && netResourceDelta < -0.05) {
    return "Stress relief is visible, but resource cost keeps the timeline mixed.";
  }
  return "Timeline evidence is balanced across stress, resources, and branch outcomes.";
}

function timelineNextAction(
  status: TownRunTimelineSummary["status"],
  netStressDelta: number,
  netResidentStressDelta: number,
  netResidentServiceNeedDelta: number,
  netResourceDelta: number,
  improvedRuns: number,
  runs: number,
  untracedAutopilotRuns: number
): string {
  if (untracedAutopilotRuns > 0) {
    return "Replay or repair the missing autopilot command trace before resuming automation.";
  }
  if (status === "improving") {
    return "Keep comparing dry-runs against executed branches before raising automation speed.";
  }
  if (status === "worsening") {
    if (netResidentStressDelta > 0.05 || netResidentServiceNeedDelta > 0.05) {
      return "Pause autopilot and test a resident-focused relief branch before the next automated action.";
    }
    return "Pause autopilot and test a conservative branch before the next automated action.";
  }
  if (netStressDelta < -0.05 && improvedRuns >= Math.ceil(runs / 2) && netResourceDelta < -0.05) {
    return "Prefer buffer or conservative actions until resource cost stabilizes.";
  }
  return "Run another preview-backed branch to separate noise from a real trend.";
}

function formatSigned(value: number): string {
  if (Math.abs(value) < 0.001) return "0";
  return value > 0 ? `+${value}` : String(value);
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
