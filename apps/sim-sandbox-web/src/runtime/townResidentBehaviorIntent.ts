import type { TownDecisionSignal, TownResidentBehaviorIntentBackendSummary } from "./townSimulationTypes";
import type { TownResidentStateView } from "./townResidentStateView";

export type TownResidentBehaviorIntentType =
  | "commute"
  | "recover"
  | "review_identity"
  | "seek_care"
  | "stabilize_household"
  | "work";

export interface TownResidentBehaviorIntent {
  readonly confidence: number;
  readonly detail: string;
  readonly id: string;
  readonly priority: "low" | "medium" | "high";
  readonly residentId: string;
  readonly residentLabel: string;
  readonly targetObjectIds: readonly string[];
  readonly type: TownResidentBehaviorIntentType;
}

export interface TownResidentBehaviorIntentSummary {
  readonly attentionState: "stable" | "watch" | "risk";
  readonly highPriorityCount: number;
  readonly intents: readonly TownResidentBehaviorIntent[];
  readonly reviewIdentityCount: number;
  readonly seekCareCount: number;
  readonly stabilizeHouseholdCount: number;
  readonly totalResidents: number;
  readonly workOrCommuteCount: number;
}

export function buildTownResidentBehaviorIntents(
  views: readonly TownResidentStateView[],
  backendSummary?: TownResidentBehaviorIntentBackendSummary,
  limit = 8
): TownResidentBehaviorIntentSummary {
  const intents = views
    .map((view) => behaviorIntentForResident(view))
    .sort(compareBehaviorIntents)
    .slice(0, limit);
  const highPriorityCount = intents.filter((intent) => intent.priority === "high").length;
  const reviewIdentityCount = intents.filter((intent) => intent.type === "review_identity").length;
  const seekCareCount = intents.filter((intent) => intent.type === "seek_care").length;
  const stabilizeHouseholdCount = intents.filter((intent) => intent.type === "stabilize_household").length;
  const workOrCommuteCount = intents.filter((intent) => intent.type === "work" || intent.type === "commute").length;

  return {
    attentionState: backendSummary?.attentionState ?? (highPriorityCount > 0 ? "risk" : intents.some((intent) => intent.priority === "medium") ? "watch" : "stable"),
    highPriorityCount: backendSummary?.highPriorityCount ?? highPriorityCount,
    intents,
    reviewIdentityCount: backendSummary?.reviewIdentityCount ?? reviewIdentityCount,
    seekCareCount: backendSummary?.seekCareCount ?? seekCareCount,
    stabilizeHouseholdCount: backendSummary?.stabilizeHouseholdCount ?? stabilizeHouseholdCount,
    totalResidents: backendSummary?.totalResidents ?? views.length,
    workOrCommuteCount: backendSummary?.workOrCommuteCount ?? workOrCommuteCount
  };
}

export function townResidentBehaviorIntentSignal(summary: TownResidentBehaviorIntentSummary): TownDecisionSignal {
  return {
    label: "Resident behavior intents",
    tone: summary.attentionState === "risk" ? "warn" : summary.attentionState === "watch" ? "neutral" : "good",
    value: `${summary.attentionState}:${summary.highPriorityCount} high / ${summary.reviewIdentityCount} identity / ${summary.seekCareCount} care / ${summary.workOrCommuteCount} routine`
  };
}

export function residentReliefPriorityIdsFromBehaviorIntents(
  intents: readonly TownResidentBehaviorIntent[],
  limit = 3
): readonly string[] {
  return priorityResidentIdsFromIntents(
    intents.filter((intent) => intent.type === "seek_care" || intent.type === "stabilize_household"),
    limit
  );
}

export function residentDossierPriorityIdsFromBehaviorIntents(
  intents: readonly TownResidentBehaviorIntent[],
  limit = 3
): readonly string[] {
  return priorityResidentIdsFromIntents(
    intents.filter((intent) => intent.type === "review_identity"),
    limit
  );
}

function behaviorIntentForResident(view: TownResidentStateView): TownResidentBehaviorIntent {
  if (view.behaviorIntent && view.behaviorPriority) {
    return {
      confidence: round(view.behaviorConfidence ?? 0.72),
      detail: `${view.behaviorCoverage ?? "open"} via Simulation API / ${view.identityReadiness} identity / stress ${percent(view.stress)} / need ${percent(view.serviceNeed)}`,
      id: `${view.id}:${view.behaviorIntent}`,
      priority: view.behaviorPriority,
      residentId: view.id,
      residentLabel: view.label,
      targetObjectIds: residentTargets(view),
      type: view.behaviorIntent
    };
  }

  if (view.unreviewedRiskCount > 0 || view.identityReadiness !== "linked") {
    return {
      confidence: round(0.72 + Math.min(0.18, view.unreviewedRiskCount * 0.06)),
      detail: `${view.identityReadiness} identity / ${view.unreviewedRiskCount} unreviewed risk`,
      id: `${view.id}:review_identity`,
      priority: view.unreviewedRiskCount > 0 ? "high" : "medium",
      residentId: view.id,
      residentLabel: view.label,
      targetObjectIds: residentTargets(view),
      type: "review_identity"
    };
  }

  if (view.serviceNeed > 0.72 || view.stress > 0.72 || view.status === "critical") {
    return {
      confidence: round(0.68 + Math.min(0.2, view.pressureScore * 0.12)),
      detail: `stress ${percent(view.stress)} / need ${percent(view.serviceNeed)} / pressure ${percent(view.pressureScore)}`,
      id: `${view.id}:seek_care`,
      priority: view.status === "critical" || view.pressureScore > 0.72 ? "high" : "medium",
      residentId: view.id,
      residentLabel: view.label,
      targetObjectIds: residentTargets(view),
      type: "seek_care"
    };
  }

  if ((view.householdBudgetPressure ?? 0) > 0.58 || (view.householdCareNeed ?? 0) > 0.58) {
    return {
      confidence: 0.66,
      detail: `household care ${percent(view.householdCareNeed ?? 0)} / budget ${percent(view.householdBudgetPressure ?? 0)}`,
      id: `${view.id}:stabilize_household`,
      priority: "medium",
      residentId: view.id,
      residentLabel: view.label,
      targetObjectIds: residentTargets(view),
      type: "stabilize_household"
    };
  }

  if (view.routinePhase === "commute") {
    return routineIntent(view, "commute", "medium");
  }

  if (view.routinePhase === "work") {
    return routineIntent(view, "work", "low");
  }

  return routineIntent(view, "recover", view.stress > 0.58 ? "medium" : "low");
}

function routineIntent(
  view: TownResidentStateView,
  type: "commute" | "recover" | "work",
  priority: TownResidentBehaviorIntent["priority"]
): TownResidentBehaviorIntent {
  return {
    confidence: type === "recover" ? 0.58 : 0.62,
    detail: `${view.routinePhase} routine / ${view.kind} / ${view.traitSignature}`,
    id: `${view.id}:${type}`,
    priority,
    residentId: view.id,
    residentLabel: view.label,
    targetObjectIds: residentTargets(view),
    type
  };
}

function residentTargets(view: TownResidentStateView): readonly string[] {
  return [...new Set([
    view.id,
    view.householdId,
    view.currentDistrictId,
    view.homeDistrictId,
    view.workDistrictId
  ].filter((targetId): targetId is string => Boolean(targetId)))];
}

function compareBehaviorIntents(left: TownResidentBehaviorIntent, right: TownResidentBehaviorIntent): number {
  return priorityRank(right.priority) - priorityRank(left.priority)
    || typeRank(right.type) - typeRank(left.type)
    || right.confidence - left.confidence
    || left.residentLabel.localeCompare(right.residentLabel);
}

function priorityResidentIdsFromIntents(
  intents: readonly TownResidentBehaviorIntent[],
  limit: number
): readonly string[] {
  return intents
    .slice()
    .sort(compareBehaviorIntents)
    .map((intent) => intent.residentId)
    .filter((residentId, index, residentIds) => residentIds.indexOf(residentId) === index)
    .slice(0, limit);
}

function priorityRank(priority: TownResidentBehaviorIntent["priority"]): number {
  if (priority === "high") return 3;
  if (priority === "medium") return 2;
  return 1;
}

function typeRank(type: TownResidentBehaviorIntentType): number {
  if (type === "review_identity") return 6;
  if (type === "seek_care") return 5;
  if (type === "stabilize_household") return 4;
  if (type === "commute") return 3;
  if (type === "work") return 2;
  return 1;
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
