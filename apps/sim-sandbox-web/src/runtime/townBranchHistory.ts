import type {
  TownActionImpact,
  TownBranchHistoryEntry,
  TownDecisionSignal,
  TownDecisionTrace,
  TownRecommendation,
  TownRecommendationPreview
} from "./townSimulationTypes";
import { summarizeTownDecisionTraceSignals, townDecisionTraceCompletionPlan, type TownDecisionTraceCompletionOptions } from "./townDecisionTraceSummary";
import { townResidentCareOutcomeSignal } from "./townResidentCareOutcome";
import { townResidentImpactSignal } from "./townResidentImpactSignal";

const MAX_BRANCH_HISTORY = 5;

export function prependTownBranchHistory(
  history: readonly TownBranchHistoryEntry[],
  input: {
    readonly impact: TownActionImpact;
    readonly decisionTrace?: TownDecisionTrace;
    readonly preview?: TownRecommendationPreview;
    readonly recommendation?: TownRecommendation;
    readonly actionEvidenceEventId?: string;
    readonly actionEvidenceSource?: TownRecommendation["evidenceSource"];
    readonly actionParameters?: Record<string, unknown>;
    readonly actionTypeId?: string;
    readonly commitAuthority?: TownBranchHistoryEntry["commitAuthority"];
    readonly targetObjectIds?: readonly string[];
  }
): readonly TownBranchHistoryEntry[] {
  const entry: TownBranchHistoryEntry = {
    actionEvidenceEventId: input.recommendation?.evidenceEventId ?? input.actionEvidenceEventId,
    actionEvidenceSource: input.recommendation?.evidenceSource ?? input.actionEvidenceSource,
    actionId: input.recommendation?.id,
    actionParameters: input.recommendation?.parameters ?? input.actionParameters,
    actionTitle: input.impact.actionTitle,
    actionTypeId: input.recommendation?.actionTypeId ?? input.actionTypeId,
    commitAuthority: input.commitAuthority,
    decisionTrace: input.decisionTrace,
    id: `${input.impact.id}-${history.length}`,
    previewScore: input.preview?.score,
    previewSource: input.preview?.source,
    previewStressDelta: input.preview?.stressDelta,
    householdBudgetPressureDelta: input.impact.householdBudgetPressureDelta,
    householdCareNeedDelta: input.impact.householdCareNeedDelta,
    householdImpactTraces: input.impact.householdImpactTraces,
    householdIncomeStabilityDelta: input.impact.householdIncomeStabilityDelta,
    householdResourceNeedDelta: input.impact.householdResourceNeedDelta,
    householdStressDelta: input.impact.householdStressDelta,
    residentCareEffectiveness: input.impact.residentCareEffectiveness,
    residentLifecycleEvents: input.impact.residentLifecycleEvents,
    residentImpactTraces: input.impact.residentImpactTraces,
    residentServiceNeedDelta: input.impact.residentServiceNeedDelta,
    residentStressDelta: input.impact.residentStressDelta,
    resourceDelta: input.impact.resourceDelta,
    stressDelta: input.impact.stressDelta,
    strainedHouseholdDelta: input.impact.strainedHouseholdDelta,
    strainedResidentDelta: input.impact.strainedResidentDelta,
    strainedDistrictDelta: input.impact.strainedDistrictDelta,
    strategy: input.recommendation?.strategy,
    targetObjectIds: input.recommendation?.targetObjectIds ?? input.targetObjectIds ?? [],
    tickFrom: input.impact.tickFrom,
    tickTo: input.impact.tickTo,
    verdict: input.impact.verdict
  };
  return [entry, ...history].slice(0, MAX_BRANCH_HISTORY);
}

export function repairTownBranchCommandTrace(
  history: readonly TownBranchHistoryEntry[],
  historyId: string
): readonly TownBranchHistoryEntry[] {
  let didRepair = false;
  const repaired = history.map((entry) => {
    if (entry.id !== historyId || entry.decisionTrace?.actor !== "autopilot" || entry.decisionTrace.command) {
      return entry;
    }
    didRepair = true;
    return {
      ...entry,
      decisionTrace: {
        ...entry.decisionTrace,
        command: {
          actionId: entry.actionId,
          detail: `Recovered from executed run ${entry.tickFrom}->${entry.tickTo}; source command evidence was reconstructed from branch history.`,
          isExecutable: true,
          label: entry.actionTitle,
          provenanceReviewed: false,
          source: "history_repair" as const
        }
      }
    };
  });
  return didRepair ? repaired : history;
}

export function reviewTownBranchCommandProvenance(
  history: readonly TownBranchHistoryEntry[],
  historyId: string
): readonly TownBranchHistoryEntry[] {
  let didReview = false;
  const reviewed = history.map((entry) => {
    const decisionTrace = entry.decisionTrace;
    const command = decisionTrace?.command;
    if (!decisionTrace || entry.id !== historyId || command?.source !== "history_repair" || command.provenanceReviewed) {
      return entry;
    }
    didReview = true;
    return {
      ...entry,
      decisionTrace: {
        ...decisionTrace,
        command: {
          ...command,
          provenanceReviewed: true
        }
      }
    };
  });
  return didReview ? reviewed : history;
}

export function completeTownBranchDecisionTraceSignals(
  history: readonly TownBranchHistoryEntry[],
  historyId: string,
  availableSignals: readonly TownDecisionSignal[],
  options: TownDecisionTraceCompletionOptions = {}
): readonly TownBranchHistoryEntry[] {
  return completeTownBranchDecisionTraceSignalEntries(history, (entry) => entry.id === historyId, availableSignals, options);
}

export function completeTownBranchDecisionTraceSignalBatch(
  history: readonly TownBranchHistoryEntry[],
  historyIds: readonly string[],
  availableSignals: readonly TownDecisionSignal[],
  options: TownDecisionTraceCompletionOptions = {}
): readonly TownBranchHistoryEntry[] {
  const targetIds = new Set(historyIds);
  if (!targetIds.size) return history;
  return completeTownBranchDecisionTraceSignalEntries(history, (entry) => targetIds.has(entry.id), availableSignals, options);
}

function completeTownBranchDecisionTraceSignalEntries(
  history: readonly TownBranchHistoryEntry[],
  shouldComplete: (entry: TownBranchHistoryEntry) => boolean,
  availableSignals: readonly TownDecisionSignal[],
  options: TownDecisionTraceCompletionOptions
): readonly TownBranchHistoryEntry[] {
  let didComplete = false;
  const completed = history.map((entry) => {
    const decisionTrace = entry.decisionTrace;
    if (!decisionTrace || !shouldComplete(entry)) return entry;
    const completionSteps = townDecisionTraceCompletionPlan(summarizeTownDecisionTraceSignals(decisionTrace.signals), options);
    if (!completionSteps.length) return entry;
    const existingLabels = new Set(decisionTrace.signals.map((signal) => signal.label));
    const availableByLabel = new Map(availableSignals.map((signal) => [signal.label, signal]));
    const derivedSignals = completionSteps
      .filter((step) => !existingLabels.has(step.signalLabel))
      .map((step) => signalForCompletionStep(entry, step.signalLabel, availableByLabel))
      .filter((signal): signal is TownDecisionSignal => Boolean(signal));
    if (!derivedSignals.length) return entry;
    didComplete = true;
    return {
      ...entry,
      decisionTrace: {
        ...decisionTrace,
        signals: [...decisionTrace.signals, ...derivedSignals]
      }
    };
  });
  return didComplete ? completed : history;
}

function signalForCompletionStep(
  entry: TownBranchHistoryEntry,
  signalLabel: string,
  availableByLabel: ReadonlyMap<string, TownDecisionSignal>
): TownDecisionSignal | undefined {
  if (signalLabel === "Resident impact") return townResidentImpactSignal(entry) ?? availableByLabel.get(signalLabel);
  if (signalLabel === "Care outcome") return townResidentCareOutcomeSignal(entry) ?? availableByLabel.get(signalLabel);
  return availableByLabel.get(signalLabel);
}
