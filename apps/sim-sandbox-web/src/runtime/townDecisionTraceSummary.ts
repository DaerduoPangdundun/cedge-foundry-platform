import type { TownDecisionSignal } from "./townSimulationTypes";
import type { TownBranchHistoryEntry } from "./townSimulationTypes";

export type TownDecisionTraceSummaryTone = "ready" | "watch" | "empty";

export interface TownDecisionTraceSummary {
  readonly detail: string;
  readonly label: string;
  readonly missingLabels: readonly string[];
  readonly presentLabels: readonly string[];
  readonly tone: TownDecisionTraceSummaryTone;
}

export interface TownDecisionTraceCoverageSummary {
  readonly detail: string;
  readonly emptyRuns: number;
  readonly explainedRuns: number;
  readonly label: string;
  readonly partialRuns: number;
  readonly tone: TownDecisionTraceSummaryTone;
  readonly totalRuns: number;
}

export interface TownDecisionTraceMaintenanceCoverageSummary {
  readonly coveredRuns: number;
  readonly detail: string;
  readonly label: string;
  readonly tone: TownDecisionTraceSummaryTone;
  readonly totalTraceRuns: number;
}

export interface TownDecisionTraceCoverageFocus {
  readonly actionDetail: string;
  readonly actionLabel: string;
  readonly detail: string;
  readonly historyId: string;
  readonly label: string;
  readonly missingLabels: readonly string[];
  readonly tone: Extract<TownDecisionTraceSummaryTone, "empty" | "watch">;
}

export interface TownDecisionTraceMaintenanceCoverageFocus {
  readonly actionDetail: string;
  readonly actionLabel: string;
  readonly detail: string;
  readonly historyId: string;
  readonly label: string;
  readonly tone: Extract<TownDecisionTraceSummaryTone, "empty" | "watch">;
}

export type TownDecisionTraceCompletionFocus =
  | (TownDecisionTraceCoverageFocus & { readonly source: "trace" })
  | (TownDecisionTraceMaintenanceCoverageFocus & { readonly source: "maintenance" });

export interface TownDecisionTraceAction {
  readonly detail: string;
  readonly label: string;
  readonly missingLabels: readonly string[];
  readonly tone: Extract<TownDecisionTraceSummaryTone, "empty" | "watch">;
}

export interface TownDecisionTraceCompletionStep {
  readonly detail: string;
  readonly label: string;
  readonly signalLabel: string;
  readonly source: "maintenance" | "resident_impact" | "roadmap" | "run_outcome" | "scheduler" | "trace_quality";
}

export interface TownDecisionTraceCompletionOptions {
  readonly includeMaintenance?: boolean;
  readonly includeResidentImpact?: boolean;
}

export interface TownDecisionTraceCompletionPreview {
  readonly availableSteps: readonly TownDecisionTraceCompletionStep[];
  readonly detail: string;
  readonly label: string;
  readonly missingSteps: readonly TownDecisionTraceCompletionStep[];
  readonly tone: TownDecisionTraceSummaryTone;
}

export interface TownDecisionTraceCompletionActionResult {
  readonly completedLabels: readonly string[];
  readonly detail: string;
  readonly label: string;
  readonly remainingLabels: readonly string[];
  readonly tone: TownDecisionTraceSummaryTone;
}

export interface TownDecisionTraceCompletionBatchPlan {
  readonly blockedRuns: number;
  readonly completableHistoryIds: readonly string[];
  readonly completableSignalLabels: readonly string[];
  readonly completableRuns: number;
  readonly detail: string;
  readonly label: string;
  readonly tone: TownDecisionTraceSummaryTone;
  readonly totalOpenRuns: number;
}

const CORE_DECISION_SIGNAL_LABELS = ["Roadmap", "Run outcome", "Scheduler", "Trace quality"] as const;

export function summarizeTownDecisionTraceSignals(signals: readonly TownDecisionSignal[]): TownDecisionTraceSummary {
  if (!signals.length) {
    return {
      detail: "No decision signals are attached to this run path.",
      label: "Trace empty",
      missingLabels: [...CORE_DECISION_SIGNAL_LABELS],
      presentLabels: [],
      tone: "empty"
    };
  }

  const presentLabels = uniqueLabels(signals);
  const missingLabels = CORE_DECISION_SIGNAL_LABELS.filter((label) => !presentLabels.includes(label));
  if (missingLabels.length) {
    return {
      detail: `${presentLabels.length} signal${presentLabels.length === 1 ? "" : "s"} present; missing ${missingLabels.join(", ")}.`,
      label: "Trace partial",
      missingLabels,
      presentLabels,
      tone: "watch"
    };
  }

  return {
    detail: `${presentLabels.length} signals present with roadmap, outcome, scheduler, and trace quality covered.`,
    label: "Trace explained",
    missingLabels: [],
    presentLabels,
    tone: "ready"
  };
}

export function summarizeTownDecisionTraceCoverage(history: readonly TownBranchHistoryEntry[]): TownDecisionTraceCoverageSummary {
  if (!history.length) {
    return {
      detail: "No executed runs are available for trace coverage.",
      emptyRuns: 0,
      explainedRuns: 0,
      label: "Trace coverage empty",
      partialRuns: 0,
      tone: "empty",
      totalRuns: 0
    };
  }

  const summaries = history.map((entry) => summarizeTownDecisionTraceSignals(entry.decisionTrace?.signals ?? []));
  const explainedRuns = summaries.filter((summary) => summary.tone === "ready").length;
  const partialRuns = summaries.filter((summary) => summary.tone === "watch").length;
  const emptyRuns = summaries.filter((summary) => summary.tone === "empty").length;
  const tone: TownDecisionTraceSummaryTone = emptyRuns > 0 || partialRuns > 0 ? "watch" : "ready";
  return {
    detail: `${explainedRuns} explained / ${partialRuns} partial / ${emptyRuns} empty across ${history.length} run${history.length === 1 ? "" : "s"}.`,
    emptyRuns,
    explainedRuns,
    label: tone === "ready" ? "Trace coverage explained" : "Trace coverage mixed",
    partialRuns,
    tone,
    totalRuns: history.length
  };
}

export function summarizeTownDecisionTraceMaintenanceCoverage(history: readonly TownBranchHistoryEntry[]): TownDecisionTraceMaintenanceCoverageSummary {
  const tracedRuns = history.filter((entry) => entry.decisionTrace);
  if (!tracedRuns.length) {
    return {
      coveredRuns: 0,
      detail: "No decision traces are available for maintenance coverage.",
      label: "Maintenance coverage empty",
      tone: "empty",
      totalTraceRuns: 0
    };
  }
  const coveredRuns = tracedRuns.filter((entry) => entry.decisionTrace?.signals.some((signal) => signal.label === "Maintenance")).length;
  const tone: TownDecisionTraceSummaryTone = coveredRuns === tracedRuns.length ? "ready" : coveredRuns > 0 ? "watch" : "empty";
  return {
    coveredRuns,
    detail: `${coveredRuns} / ${tracedRuns.length} traced run${tracedRuns.length === 1 ? "" : "s"} include maintenance state.`,
    label: tone === "ready" ? "Maintenance coverage complete" : tone === "watch" ? "Maintenance coverage partial" : "Maintenance coverage missing",
    tone,
    totalTraceRuns: tracedRuns.length
  };
}

export function nextTownDecisionTraceCoverageFocus(history: readonly TownBranchHistoryEntry[]): TownDecisionTraceCoverageFocus | undefined {
  const candidates = [...history]
    .map((entry) => ({
      entry,
      summary: summarizeTownDecisionTraceSignals(entry.decisionTrace?.signals ?? [])
    }))
    .filter((candidate) => candidate.summary.tone !== "ready")
    .sort((left, right) => {
      const toneDelta = traceFocusRank(left.summary.tone) - traceFocusRank(right.summary.tone);
      return toneDelta || right.entry.tickTo - left.entry.tickTo;
    });
  const focus = candidates[0];
  if (!focus) return undefined;
  const action = townDecisionTraceAction(focus.summary);
  if (!action) return undefined;
  return {
    actionDetail: action.detail,
    actionLabel: action.label,
    detail: focus.summary.detail,
    historyId: focus.entry.id,
    label: focus.summary.label,
    missingLabels: action.missingLabels,
    tone: action.tone
  };
}

export function nextTownDecisionTraceMaintenanceCoverageFocus(
  history: readonly TownBranchHistoryEntry[]
): TownDecisionTraceMaintenanceCoverageFocus | undefined {
  const focus = [...history]
    .filter((entry) => entry.decisionTrace && !entry.decisionTrace.signals.some((signal) => signal.label === "Maintenance"))
    .sort((left, right) => right.tickTo - left.tickTo)[0];
  if (!focus) return undefined;
  const traceSignals = focus.decisionTrace?.signals.length ?? 0;
  return {
    actionDetail: "Review or replay this run so the maintenance controller state can be attached to its decision trace.",
    actionLabel: "Review maintenance state",
    detail: `${traceSignals} decision signal${traceSignals === 1 ? "" : "s"} present; missing Maintenance.`,
    historyId: focus.id,
    label: "Maintenance coverage missing",
    tone: "watch"
  };
}

export function nextTownDecisionTraceCompletionFocus(
  history: readonly TownBranchHistoryEntry[]
): TownDecisionTraceCompletionFocus | undefined {
  const traceFocus = nextTownDecisionTraceCoverageFocus(history);
  if (traceFocus) {
    return {
      ...traceFocus,
      source: "trace"
    };
  }
  const maintenanceFocus = nextTownDecisionTraceMaintenanceCoverageFocus(history);
  return maintenanceFocus
    ? {
      ...maintenanceFocus,
      source: "maintenance"
    }
    : undefined;
}

export function townDecisionTraceAction(summary: TownDecisionTraceSummary): TownDecisionTraceAction | undefined {
  if (summary.tone === "ready") return undefined;
  return {
    detail: traceFocusActionDetail(summary),
    label: summary.tone === "empty" ? "Attach trace signals" : "Complete trace signals",
    missingLabels: summary.missingLabels,
    tone: summary.tone
  };
}

export function townDecisionTraceCompletionPlan(
  summary: TownDecisionTraceSummary,
  options: TownDecisionTraceCompletionOptions = {}
): readonly TownDecisionTraceCompletionStep[] {
  const steps = summary.tone === "ready" ? [] : summary.missingLabels.map((label) => traceCompletionStep(label));
  return [
    ...steps,
    ...optionalCompletionSteps(summary, options)
  ];
}

export function summarizeTownDecisionTraceCompletionPreview(
  steps: readonly TownDecisionTraceCompletionStep[],
  availableSignals: readonly TownDecisionSignal[]
): TownDecisionTraceCompletionPreview {
  if (!steps.length) {
    return {
      availableSteps: [],
      detail: "No missing trace signals.",
      label: "Trace completion clear",
      missingSteps: [],
      tone: "ready"
    };
  }
  const availableLabels = new Set(availableSignals.map((signal) => signal.label));
  const availableSteps = steps.filter((step) => availableLabels.has(step.signalLabel));
  const missingSteps = steps.filter((step) => !availableLabels.has(step.signalLabel));
  if (!availableSteps.length) {
    return {
      availableSteps,
      detail: `0 / ${steps.length} trace signals can be derived from the current context.`,
      label: "Trace completion blocked",
      missingSteps,
      tone: "empty"
    };
  }
  if (missingSteps.length) {
    return {
      availableSteps,
      detail: `${availableSteps.length} / ${steps.length} trace signals can be derived; still missing ${missingSteps.map((step) => step.signalLabel).join(", ")}.`,
      label: "Trace completion partial",
      missingSteps,
      tone: "watch"
    };
  }
  return {
    availableSteps,
    detail: `${availableSteps.length} / ${steps.length} missing trace signals can be derived from the current context.`,
    label: "Trace completion ready",
    missingSteps,
    tone: "ready"
  };
}

export function summarizeTownDecisionTraceCompletionActionResult(
  preview: TownDecisionTraceCompletionPreview
): TownDecisionTraceCompletionActionResult {
  const completedLabels = preview.availableSteps.map((step) => step.signalLabel);
  const remainingLabels = preview.missingSteps.map((step) => step.signalLabel);
  if (!completedLabels.length) {
    return {
      completedLabels,
      detail: "No derived trace signals were available to apply.",
      label: "Trace completion unchanged",
      remainingLabels,
      tone: "empty"
    };
  }
  if (remainingLabels.length) {
    return {
      completedLabels,
      detail: `Applied ${completedLabels.join(", ")}; still missing ${remainingLabels.join(", ")}.`,
      label: "Trace completion applied partly",
      remainingLabels,
      tone: "watch"
    };
  }
  return {
    completedLabels,
    detail: `Applied ${completedLabels.join(", ")} and closed this trace gap.`,
    label: "Trace completion applied",
    remainingLabels,
    tone: "ready"
  };
}

export function summarizeTownDecisionTraceCompletionBatchPlan(
  history: readonly TownBranchHistoryEntry[],
  availableSignals: readonly TownDecisionSignal[],
  options: TownDecisionTraceCompletionOptions = {}
): TownDecisionTraceCompletionBatchPlan {
  const openRuns = history
    .map((entry) => ({
      entry,
      summary: summarizeTownDecisionTraceSignals(entry.decisionTrace?.signals ?? [])
    }))
    .map((candidate) => ({
      ...candidate,
      completionSteps: townDecisionTraceCompletionPlan(candidate.summary, options)
    }))
    .filter((candidate) => candidate.completionSteps.length > 0);
  if (!openRuns.length) {
    return {
      blockedRuns: 0,
      completableHistoryIds: [],
      completableSignalLabels: [],
      completableRuns: 0,
      detail: "All decision traces are already explained.",
      label: "Trace batch clear",
      tone: "ready",
      totalOpenRuns: 0
    };
  }
  const completionPreviews = openRuns.map((candidate) => ({
    entry: candidate.entry,
    preview: summarizeTownDecisionTraceCompletionPreview(candidate.completionSteps, availableSignals)
  }));
  const completableRuns = completionPreviews.filter((candidate) => candidate.entry.decisionTrace && candidate.preview.availableSteps.length > 0);
  const completableHistoryIds = completableRuns.map((candidate) => candidate.entry.id);
  const completableSignalLabels = uniqueStepLabels(completableRuns.flatMap((candidate) => candidate.preview.availableSteps));
  const blockedRuns = openRuns.length - completableHistoryIds.length;
  if (!completableHistoryIds.length) {
    return {
      blockedRuns,
      completableHistoryIds,
      completableSignalLabels,
      completableRuns: 0,
      detail: `${openRuns.length} open trace run${openRuns.length === 1 ? "" : "s"} need signals that cannot be derived yet.`,
      label: "Trace batch blocked",
      tone: "empty",
      totalOpenRuns: openRuns.length
    };
  }
  return {
    blockedRuns,
    completableHistoryIds,
    completableSignalLabels,
    completableRuns: completableHistoryIds.length,
    detail: `${completableHistoryIds.length} / ${openRuns.length} open trace run${openRuns.length === 1 ? "" : "s"} can be completed from current context${blockedRuns ? `; ${blockedRuns} remain blocked` : ""}.`,
    label: blockedRuns ? "Trace batch partial" : "Trace batch ready",
    tone: blockedRuns ? "watch" : "ready",
    totalOpenRuns: openRuns.length
  };
}

export function summarizeTownDecisionTraceCompletionBatchActionResult(
  plan: TownDecisionTraceCompletionBatchPlan
): TownDecisionTraceCompletionActionResult {
  if (!plan.completableRuns) {
    return {
      completedLabels: [],
      detail: "No open trace runs had derivable signals.",
      label: "Trace batch unchanged",
      remainingLabels: [],
      tone: "empty"
    };
  }
  if (plan.blockedRuns) {
    return {
      completedLabels: plan.completableSignalLabels,
      detail: `Applied ${formatSignalLabels(plan.completableSignalLabels)} to ${plan.completableRuns} run${plan.completableRuns === 1 ? "" : "s"}; ${plan.blockedRuns} remain blocked.`,
      label: "Trace batch applied partly",
      remainingLabels: [],
      tone: "watch"
    };
  }
  return {
    completedLabels: plan.completableSignalLabels,
    detail: `Applied ${formatSignalLabels(plan.completableSignalLabels)} to all ${plan.completableRuns} open trace run${plan.completableRuns === 1 ? "" : "s"}.`,
    label: "Trace batch applied",
    remainingLabels: [],
    tone: "ready"
  };
}

function uniqueStepLabels(steps: readonly TownDecisionTraceCompletionStep[]): readonly string[] {
  return [...new Set(steps.map((step) => step.signalLabel))];
}

function formatSignalLabels(labels: readonly string[]): string {
  return labels.length ? labels.join(", ") : "derived signals";
}

function uniqueLabels(signals: readonly TownDecisionSignal[]): readonly string[] {
  return [...new Set(signals.map((signal) => signal.label))];
}

function traceFocusRank(tone: TownDecisionTraceSummaryTone): number {
  if (tone === "watch") return 0;
  if (tone === "empty") return 1;
  return 2;
}

function traceFocusActionDetail(summary: TownDecisionTraceSummary): string {
  if (summary.tone === "empty") {
    return "Attach roadmap, outcome, scheduler, and trace quality signals to this run.";
  }
  return `Add missing trace signal${summary.missingLabels.length === 1 ? "" : "s"}: ${summary.missingLabels.join(", ")}.`;
}

function optionalCompletionSteps(
  summary: TownDecisionTraceSummary,
  options: TownDecisionTraceCompletionOptions
): readonly TownDecisionTraceCompletionStep[] {
  const steps: TownDecisionTraceCompletionStep[] = [];
  if (options.includeMaintenance && !summary.presentLabels.includes("Maintenance")) {
    steps.push(traceCompletionStep("Maintenance"));
  }
  if (options.includeResidentImpact && !summary.presentLabels.includes("Resident impact")) {
    steps.push(traceCompletionStep("Resident impact"));
  }
  if (options.includeResidentImpact && !summary.presentLabels.includes("Care outcome")) {
    steps.push(traceCompletionStep("Care outcome"));
  }
  return steps;
}

function traceCompletionStep(label: string): TownDecisionTraceCompletionStep {
  if (label === "Roadmap") {
    return {
      detail: "Attach the run roadmap stage summary for this branch.",
      label: "Add Roadmap",
      signalLabel: label,
      source: "roadmap"
    };
  }
  if (label === "Run outcome") {
    return {
      detail: "Attach the run outcome phase that justified the next step.",
      label: "Add Run outcome",
      signalLabel: label,
      source: "run_outcome"
    };
  }
  if (label === "Scheduler") {
    return {
      detail: "Attach the scheduler intent that selected or held the action.",
      label: "Add Scheduler",
      signalLabel: label,
      source: "scheduler"
    };
  }
  if (label === "Maintenance") {
    return {
      detail: "Attach the maintenance controller state that was active for this run.",
      label: "Add Maintenance",
      signalLabel: label,
      source: "maintenance"
    };
  }
  if (label === "Resident impact") {
    return {
      detail: "Attach the resident impact signal that explains who changed in this run.",
      label: "Add Resident impact",
      signalLabel: label,
      source: "resident_impact"
    };
  }
  if (label === "Care outcome") {
    return {
      detail: "Attach the care outcome signal that explains whether targeted residents improved.",
      label: "Add Care outcome",
      signalLabel: label,
      source: "resident_impact"
    };
  }
  return {
    detail: "Attach the trace quality signal for command provenance coverage.",
    label: "Add Trace quality",
    signalLabel: label,
    source: "trace_quality"
  };
}
